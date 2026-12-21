import { ConvexError, v } from 'convex/values'
import { internal } from './_generated/api'
import { action, internalAction, internalMutation, internalQuery, mutation, query } from './_generated/server'
import { requireCmsRole } from './cmsAccess'
import { MIN_RANK_SAMPLE_GAP_MS, RANK_DAY_MS, RANK_RETENTION_DAYS, rankPoint, trackedIdentity } from './rankHistoryModel'
import { RiotResponseError, createRankHistoryRiot, riotRateLimitDelay } from './riotPlayer'
import type { Infer } from 'convex/values'
import type { Doc, Id } from './_generated/dataModel'
import type { MutationCtx, QueryCtx } from './_generated/server'
import type { RankPoint } from './rankHistoryModel'

const MAX_PLAYERS = 12
const PRUNE_LIMIT = 96
const LEASE_MS = 3 * 60_000
const HISTORY_MS = RANK_RETENTION_DAYS * RANK_DAY_MS

function rankHistoryKey() {
    return process.env.TFT_RANK_HISTORY_RIOT_API_KEY?.trim() ||
        process.env.TFT_VN_META_PRIVATE_RIOT_API_KEY?.trim() || process.env.RIOT_API_KEY?.trim() || undefined
}

async function hasAccess(ctx: QueryCtx): Promise<boolean> {
    try {
        await requireCmsRole(ctx)
        return true
    } catch (error) {
        if (error instanceof ConvexError && error.data === 'CMS access denied.') return false
        throw error
    }
}

type Denied = { access: 'denied' }
type TrackedPlayer = { id: Id<'tftRankTrackedPlayers'>; name: string; tag: string; platform: string; active: boolean; lastCheckedAt: number | null }

export const list = query({
    args: {},
    handler: async (ctx): Promise<Denied | { access: 'ok'; players: Array<TrackedPlayer> }> => {
        if (!await hasAccess(ctx)) return { access: 'denied' }
        const rows = await ctx.db.query('tftRankTrackedPlayers').take(MAX_PLAYERS)
        const players = rows.map(({ _id: id, name, tag, platform, active, lastCheckedAt }) => ({ id, name, tag, platform, active, lastCheckedAt }))
        return { access: 'ok', players }
    },
})

export const get = query({
    args: { id: v.id('tftRankTrackedPlayers'), days: v.union(v.literal(7), v.literal(30)) },
    handler: async (ctx, { id, days }): Promise<Denied | { access: 'ok'; points: Array<RankPoint> }> => {
        if (!await hasAccess(ctx)) return { access: 'denied' }
        const cutoff = Date.now() - days * RANK_DAY_MS
        const rows = await ctx.db.query('tftRankSnapshots').withIndex('by_player_time', q =>
            q.eq('playerId', id).gte('observedAt', cutoff)).collect()
        return { access: 'ok', points: rows.map(({ observedAt, rank }) => ({ observedAt, rank })) }
    },
})

export const setTracking = mutation({
    args: { id: v.id('tftRankTrackedPlayers'), active: v.boolean() },
    handler: async (ctx, { id, active }) => {
        await requireCmsRole(ctx)
        const row = await ctx.db.get('tftRankTrackedPlayers', id)
        if (!row) throw new ConvexError('That player is not tracked.')
        if (row.active !== active) await ctx.db.patch('tftRankTrackedPlayers', id, { active, version: row.version + 1 })
    },
})

type Collection = Doc<'tftRankCollection'>
type Lease = { status: 'claimed'; generation: number }
type Unavailable = { status: 'busy' | 'cooldown' }

// The private action and the cron share a lease and cooldown, so there is only one
// rank collection making Riot calls at a time, including after a 429.
async function claim(db: MutationCtx['db'], current: Collection | null, now: number): Promise<Lease | Unavailable> {
    if (current && current.leaseUntil > now) return { status: 'busy' }
    if (current && current.retryAt > now) return { status: 'cooldown' }
    const generation = (current?.generation ?? 0) + 1
    const lease = { generation, leaseUntil: now + LEASE_MS, retryAt: 0 }
    if (current) await db.patch('tftRankCollection', current._id, lease)
    else await db.insert('tftRankCollection', lease)
    return { status: 'claimed', generation }
}

export const beginTracking = internalMutation({
    args: {},
    handler: async (ctx): Promise<Lease | Unavailable> => {
        await requireCmsRole(ctx)
        return claim(ctx.db, await ctx.db.query('tftRankCollection').unique(), Date.now())
    },
})

type Existing = { id: Id<'tftRankTrackedPlayers'>; version: number; recent: boolean }

export const inspectTracking = internalQuery({
    args: { platform: v.string(), puuid: v.string() },
    handler: async ({ db }, { platform, puuid }): Promise<Existing | null> => {
        const player = await db.query('tftRankTrackedPlayers').withIndex('by_platform_puuid', q =>
            q.eq('platform', platform).eq('puuid', puuid)).unique()
        if (player) return { id: player._id, version: player.version, recent: Date.now() - player.lastCheckedAt < MIN_RANK_SAMPLE_GAP_MS }
        const rows = await db.query('tftRankTrackedPlayers').take(MAX_PLAYERS)
        if (rows.length === MAX_PLAYERS) {
            throw new ConvexError(`Rank history can track up to ${MAX_PLAYERS} players, including paused players.`)
        }
        return null
    },
})

const trackCompletion = v.union(v.object({
    id: v.id('tftRankTrackedPlayers'),
    version: v.number(),
    point: v.optional(rankPoint),
}), v.object({ point: rankPoint }))

export const completeTracking = internalMutation({
    args: { generation: v.number(), identity: trackedIdentity, tracking: trackCompletion },
    handler: async ({ db }, { generation, identity, tracking }): Promise<Id<'tftRankTrackedPlayers'>> => {
        const lease = await db.query('tftRankCollection').unique()
        if (!lease || lease.generation !== generation || !lease.leaseUntil) throw new ConvexError('Rank tracking took too long. Please try again.')
        let id: Id<'tftRankTrackedPlayers'>
        const point = tracking.point
        if ('id' in tracking) {
            id = tracking.id
            const player = await db.get('tftRankTrackedPlayers', id)
            // Preserve an explicit pause/resume that happened after Track started sampling this player.
            if (player?.version === tracking.version &&
                (point || !player.active || player.name !== identity.name || player.tag !== identity.tag)) {
                await db.patch('tftRankTrackedPlayers', id, {
                    name: identity.name,
                    tag: identity.tag,
                    active: true,
                    version: player.active ? player.version : player.version + 1,
                    lastCheckedAt: point?.observedAt ?? player.lastCheckedAt,
                })
                if (point) await db.insert('tftRankSnapshots', { playerId: id, ...point })
            }
        } else {
            id = await db.insert('tftRankTrackedPlayers', { ...identity, active: true, version: 0, lastCheckedAt: tracking.point.observedAt })
            await db.insert('tftRankSnapshots', { playerId: id, ...tracking.point })
        }
        await db.patch('tftRankCollection', lease._id, { leaseUntil: 0 })
        return id
    },
})

export const track = action({
    args: { gameName: v.string(), tagLine: v.string(), platform: v.string() },
    handler: async (ctx, args): Promise<Id<'tftRankTrackedPlayers'>> => {
        const lease = await ctx.runMutation(internal.rankHistory.beginTracking, {})
        if (lease.status !== 'claimed') {
            throw new ConvexError(lease.status === 'busy'
                ? 'Rank collection is busy. Please try again shortly.'
                : 'Riot rate limit reached. Please try again later.')
        }
        const { generation } = lease
        try {
            const gameName = args.gameName.trim()
            const tagLine = args.tagLine.trim()
            const platform = args.platform.trim().toLowerCase()
            if (!gameName || !tagLine) throw new ConvexError('Enter both parts of the Riot ID.')
            if (gameName.length > 64 || tagLine.length > 16) throw new ConvexError('Enter a valid Riot ID.')
            const apiKey = rankHistoryKey()
            if (!apiKey) throw new ConvexError('The Riot API key for TFT rank history is not configured.')
            const riot = createRankHistoryRiot(apiKey)
            const identity = await riot.resolve(gameName, tagLine, platform)
            const existing = await ctx.runQuery(internal.rankHistory.inspectTracking, { platform, puuid: identity.puuid })
            // Do not overwrite observations or create a burst of samples when re-tracking an equivalent Riot ID.
            let tracking: Infer<typeof trackCompletion>
            if (existing?.recent) {
                tracking = { id: existing.id, version: existing.version }
            } else {
                const point = { rank: await riot.rank(platform, identity.puuid), observedAt: Date.now() }
                tracking = existing ? { id: existing.id, version: existing.version, point } : { point }
            }
            return await ctx.runMutation(internal.rankHistory.completeTracking, { generation, identity, tracking })
        } catch (error) {
            const retryAfterMs = riotRateLimitDelay(error, Date.now())
            await ctx.runMutation(internal.rankHistory.completeCollection, { generation, retryAfterMs, samples: [] })
            throw error
        }
    },
})

type PlayerToSample = Pick<Doc<'tftRankTrackedPlayers'>, '_id' | 'platform' | 'puuid' | 'version'>
type SamplingClaim = Lease & { players: Array<PlayerToSample> }
type SkipSampling = Unavailable | { status: 'missing-key' | 'no-players' }

export const beginSampling = internalMutation({
    args: { configured: v.boolean() },
    handler: async ({ db }, { configured }): Promise<SamplingClaim | SkipSampling> => {
        const now = Date.now()
        // Prune by time, independently of whether a player is paused or Riot can be reached.
        const expired = await db.query('tftRankSnapshots').withIndex('by_time', q => q.lt('observedAt', now - HISTORY_MS)).take(PRUNE_LIMIT)
        await Promise.all(expired.map(row => db.delete('tftRankSnapshots', row._id)))
        if (!configured) return { status: 'missing-key' }
        const rows = await db.query('tftRankTrackedPlayers').take(MAX_PLAYERS)
        const players = rows.filter(row => row.active && now - row.lastCheckedAt >= MIN_RANK_SAMPLE_GAP_MS)
            .sort((left, right) => left.lastCheckedAt - right.lastCheckedAt)
            .map(({ _id, platform, puuid, version }) => ({ _id, platform, puuid, version }))
        if (!players.length) return { status: 'no-players' }
        const lease = await claim(db, await db.query('tftRankCollection').unique(), now)
        return lease.status === 'claimed' ? { ...lease, players } : lease
    },
})

const sample = v.object({ id: v.id('tftRankTrackedPlayers'), version: v.number(), point: rankPoint })
type Sample = Infer<typeof sample>

export const completeCollection = internalMutation({
    args: { generation: v.number(), retryAfterMs: v.optional(v.number()), samples: v.array(sample) },
    handler: async ({ db }, { generation, retryAfterMs, samples }): Promise<number> => {
        const lease = await db.query('tftRankCollection').unique()
        if (!lease || lease.generation !== generation || !lease.leaseUntil) return 0
        let written = 0
        for (const { id, version, point } of samples) {
            const player = await db.get('tftRankTrackedPlayers', id)
            if (!player?.active || player.version !== version) continue
            await db.insert('tftRankSnapshots', { playerId: id, ...point })
            await db.patch('tftRankTrackedPlayers', id, { lastCheckedAt: point.observedAt })
            written++
        }
        await db.patch('tftRankCollection', lease._id, { leaseUntil: 0, retryAt: retryAfterMs === undefined ? 0 : Date.now() + retryAfterMs })
        return written
    },
})

type SampleResult = SkipSampling | { status: 'collected' | 'rate-limited' | 'invalid-key'; written: number; failures: number }

export const collect = internalAction({
    args: {},
    handler: async (ctx): Promise<SampleResult> => {
        const apiKey = rankHistoryKey()
        const lease = await ctx.runMutation(internal.rankHistory.beginSampling, { configured: apiKey !== undefined })
        if (lease.status !== 'claimed') return lease
        const riot = createRankHistoryRiot(apiKey!)
        const samples: Array<Sample> = []
        let status: 'collected' | 'rate-limited' | 'invalid-key' = 'collected'
        let retryAfterMs: number | undefined
        let failures = 0
        let written: number
        try {
            for (const { _id: id, platform, puuid, version } of lease.players) {
                try {
                    const rank = await riot.rank(platform, puuid)
                    samples.push({ id, version, point: { observedAt: Date.now(), rank } })
                } catch (error) {
                    failures++
                    retryAfterMs = riotRateLimitDelay(error, Date.now())
                    if (retryAfterMs !== undefined) {
                        status = 'rate-limited'
                        break
                    }
                    if (error instanceof RiotResponseError && (error.status === 401 || error.status === 403)) {
                        status = 'invalid-key'
                        break
                    }
                    if (!(error instanceof ConvexError)) throw error
                    // This account has no confirmed observation for this hour. Do not fill in rank or timestamp.
                }
            }
        } finally {
            written = await ctx.runMutation(internal.rankHistory.completeCollection, { generation: lease.generation, retryAfterMs, samples })
        }
        return { status, written, failures }
    },
})
