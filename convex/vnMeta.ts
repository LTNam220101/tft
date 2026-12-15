import { ConvexError, v } from 'convex/values'
import { internal } from './_generated/api'
import { internalAction, internalMutation, internalQuery, query } from './_generated/server'
import { findActiveSet } from './activeSet'
import { requireCmsRole } from './cmsAccess'
import { createCatalogIndex } from './riotPlayer'
import { buildMetaSnapshots } from './vnMetaAggregate'
import { META_DAY_MS, META_WEEK_MS, metaCohort, metaMatch, metaSnapshot, metaVisibility, metaWindow, sampleCohort } from './vnMetaModel'
import { VN_META_INTERVAL_MS, VnRiotRateLimit, createVnRiotClient, discoverVnCandidates, fetchVnDetails } from './vnMetaRiot'
import type { Infer } from 'convex/values'
import type { Doc, Id } from './_generated/dataModel'
import type { MutationCtx } from './_generated/server'
import type { MatchCatalog } from './riotPlayer'
import type { MetaSnapshot, SampleCohort } from './vnMetaModel'

type Visibility = Infer<typeof metaVisibility>
type Mode = 'off' | Visibility
export type VnMetaSnapshotResult = { access: 'denied' } | { access: 'ok'; snapshot: MetaSnapshot | null } | null

const MIN_RETRY_MS = 120_000
const LEASE_MS = 10 * 60_000
const PRUNE_MATCHES = 96
const PRUNE_REJECTED = 192
const PRUNE_SNAPSHOTS = 32
const windowDuration = { '24h': META_DAY_MS, '7d': META_WEEK_MS }

function configuredMode(): Mode {
    const mode = process.env.TFT_VN_META_MODE
    return mode === 'private' || mode === 'public' ? mode : 'off'
}

function riotKey(mode: Visibility) {
    const profileKey = process.env.RIOT_API_KEY
    const privateKey = process.env.TFT_VN_META_PRIVATE_RIOT_API_KEY
    if (mode === 'private') return privateKey ?? profileKey
    // Never publish using a credential configured for private collection.
    const approved = process.env.TFT_VN_META_PUBLIC_RIOT_API_KEY
    return approved !== privateKey && approved !== profileKey ? approved : undefined
}

function servingMode(): Mode {
    const mode = configuredMode()
    return mode === 'public' && !riotKey(mode) ? 'off' : mode
}

export const status = query({
    args: {},
    handler: (): Mode => servingMode(),
})

export const get = query({
    args: { window: metaWindow, cohort: metaCohort },
    handler: async (ctx, { window, cohort }): Promise<VnMetaSnapshotResult> => {
        const visibility = servingMode()
        if (visibility === 'off') return { access: 'denied' }
        if (visibility === 'private') {
            try {
                await requireCmsRole(ctx)
            } catch (error) {
                if (error instanceof ConvexError && error.data === 'CMS access denied.') return { access: 'denied' }
                throw error
            }
        }
        const active = await findActiveSet(ctx.db)
        if (!active) return null
        const row = await ctx.db.query('vnMetaSnapshots').withIndex('by_visibility_set_window_cohort', q =>
            q.eq('visibility', visibility).eq('setKey', active.setKey).eq('window', window).eq('cohort', cohort)).unique()
        if (!row || row.expiresAt <= Date.now()) return null
        const { setKey, generatedAt, oldestGameAt, newestGameAt, matches, boards, comps, units, traits, items } = row
        return {
            access: 'ok',
            snapshot: { setKey, window, cohort, generatedAt, oldestGameAt, newestGameAt, matches, boards, comps, units, traits, items },
        }
    },
})

async function pruneExpired({ db }: MutationCtx, now: number) {
    const [matches, rejected, snapshots] = await Promise.all([
        db.query('vnMetaMatches').withIndex('by_game_time', q => q.lt('gameDateTime', now - META_WEEK_MS)).take(PRUNE_MATCHES),
        db.query('vnMetaRejected').withIndex('by_expiration', q => q.lte('expiresAt', now)).take(PRUNE_REJECTED),
        db.query('vnMetaSnapshots').withIndex('by_expiration', q => q.lte('expiresAt', now)).take(PRUNE_SNAPSHOTS),
    ])
    await Promise.all([
        ...matches.map(row => db.delete('vnMetaMatches', row._id)),
        ...rejected.map(row => db.delete('vnMetaRejected', row._id)),
        ...snapshots.map(row => db.delete('vnMetaSnapshots', row._id)),
    ])
}

type Claim = { status: 'claimed'; startedAt: number; visibility: Visibility; setKey: string } |
    { status: 'busy' | 'cooldown' | 'already-collected' | 'disabled' | 'missing-key' | 'no-active-set' }

export const beginCollection = internalMutation({
    args: {},
    handler: async (ctx): Promise<Claim> => {
        const { db } = ctx
        const now = Date.now()
        const current = await db.query('vnMetaCollection').unique()
        if (current && current.leaseUntil > now) return { status: 'busy' }
        await pruneExpired(ctx, now)

        const visibility = configuredMode()
        if (visibility === 'off') return { status: 'disabled' }
        if (!riotKey(visibility)) return { status: 'missing-key' }
        if (current && current.nextAttemptAt > now) return { status: 'cooldown' }
        if (current?.publishedSlot === Math.floor(now / VN_META_INTERVAL_MS)) return { status: 'already-collected' }
        const active = await findActiveSet(db)
        if (!active) return { status: 'no-active-set' }

        const lease = { startedAt: now, leaseUntil: now + LEASE_MS, nextAttemptAt: now + LEASE_MS }
        if (current) await db.patch('vnMetaCollection', current._id, lease)
        else await db.insert('vnMetaCollection', lease)
        return { status: 'claimed', startedAt: now, visibility, setKey: active.setKey }
    },
})

export const getCollectionCatalog = internalQuery({
    args: { setKey: v.string() },
    handler: async ({ db }, { setKey }): Promise<{ catalog: MatchCatalog; uniqueTraits: Array<string> }> => {
        const [traits, items] = await Promise.all([
            db.query('traits').withIndex('by_setKey_and_key', q => q.eq('setKey', setKey)).collect(),
            db.query('items').withIndex('by_setKey_and_key', q => q.eq('setKey', setKey)).collect(),
        ])
        return {
            catalog: { setKey, champions: [], traits: [], items: items.map(({ key, nameId, isComponent }) => ({ key, nameId, isComponent })) },
            uniqueTraits: traits.flatMap(({ key, unique }) => key && unique ? [key.toLowerCase()] : []),
        }
    },
})

export const loadMatchSlice = internalQuery({
    args: { setKey: v.string(), visibility: metaVisibility, from: v.number(), to: v.number(), cutoff: v.number() },
    handler: ({ db }, { setKey, visibility, from, to, cutoff }): Promise<Array<Doc<'vnMetaMatches'>>> =>
        db.query('vnMetaMatches').withIndex('by_visibility_set_collected', q =>
            q.eq('visibility', visibility).eq('setKey', setKey).gte('collectedAt', from).lt('collectedAt', to))
            .filter(q => q.gte(q.field('gameDateTime'), cutoff)).collect(),
})

export const loadRejectedIds = internalQuery({
    args: { setKey: v.string(), visibility: metaVisibility, ids: v.array(v.string()) },
    handler: async ({ db }, { setKey, visibility, ids }): Promise<Array<string>> => {
        const rows = await Promise.all(ids.map(id => db.query('vnMetaRejected').withIndex('by_visibility_set_id', q =>
            q.eq('visibility', visibility).eq('setKey', setKey).eq('id', id)).unique()))
        return rows.flatMap(row => row ? [row.id] : [])
    },
})

export const finishCollection = internalMutation({
    args: {
        startedAt: v.number(),
        retryAfterMs: v.optional(v.number()),
        publication: v.optional(v.object({
            setKey: v.string(),
            visibility: metaVisibility,
            matches: v.array(metaMatch),
            rejectedIds: v.array(v.string()),
            updatedCohorts: v.array(v.object({ id: v.id('vnMetaMatches'), cohorts: v.array(sampleCohort) })),
            snapshots: v.array(metaSnapshot),
        })),
    },
    handler: async ({ db }, { startedAt, retryAfterMs = 0, publication }): Promise<boolean> => {
        const current = await db.query('vnMetaCollection').unique()
        if (!current || current.startedAt !== startedAt) return false
        const now = Date.now()
        const retry = { leaseUntil: 0, nextAttemptAt: now + Math.max(MIN_RETRY_MS, retryAfterMs) }
        if (!publication || servingMode() !== publication.visibility ||
            (await findActiveSet(db))?.setKey !== publication.setKey) {
            await db.patch('vnMetaCollection', current._id, retry)
            return false
        }
        const { setKey, visibility, matches, rejectedIds, updatedCohorts, snapshots } = publication
        await Promise.all([
            ...matches.map(match => db.insert('vnMetaMatches', { ...match, visibility, collectedAt: startedAt })),
            ...rejectedIds.map(id => db.insert('vnMetaRejected', { visibility, setKey, id, expiresAt: startedAt + META_WEEK_MS })),
            ...updatedCohorts.map(({ id, cohorts }) => db.patch('vnMetaMatches', id, { cohorts })),
            ...snapshots.map(async snapshot => {
                const { window, cohort } = snapshot
                const stored = await db.query('vnMetaSnapshots').withIndex('by_visibility_set_window_cohort', q =>
                    q.eq('visibility', visibility).eq('setKey', setKey).eq('window', window).eq('cohort', cohort)).unique()
                const row = { ...snapshot, visibility, expiresAt: startedAt + windowDuration[window] }
                if (stored) await db.replace('vnMetaSnapshots', stored._id, row)
                else await db.insert('vnMetaSnapshots', row)
            }),
            db.patch('vnMetaCollection', current._id, { ...retry, publishedSlot: Math.floor(startedAt / VN_META_INTERVAL_MS) }),
        ])
        return true
    },
})

type CollectionResult = Exclude<Claim, { status: 'claimed' }> |
    { status: 'rate-limited' | 'not-published'; requests: number } |
    { status: 'collected'; setKey: string; requests: number; seeds: number; candidates: number; newMatches: number; retainedMatches: number }

export const collect = internalAction({
    args: {},
    handler: async (ctx): Promise<CollectionResult> => {
        const claim = await ctx.runMutation(internal.vnMeta.beginCollection, {})
        if (claim.status !== 'claimed') return claim
        const { startedAt, visibility, setKey } = claim
        const apiKey = riotKey(visibility)
        if (!apiKey) {
            await ctx.runMutation(internal.vnMeta.finishCollection, { startedAt })
            return { status: 'missing-key' }
        }
        const riot = createVnRiotClient(apiKey)
        const cutoff = startedAt - META_WEEK_MS

        try {
            const { candidates, seedCount } = await discoverVnCandidates(riot.get, Math.floor(startedAt / VN_META_INTERVAL_MS), cutoff, startedAt)
            const scope = { setKey, visibility }
            const [{ catalog, uniqueTraits }, rejected, ...slices] = await Promise.all([
                ctx.runQuery(internal.vnMeta.getCollectionCatalog, { setKey }),
                ctx.runQuery(internal.vnMeta.loadRejectedIds, { ...scope, ids: [...candidates.keys()] }),
                // Bound each query by collection day (at most 12 published jobs/day), independent of game day.
                ...Array.from({ length: 7 }, (_, day) => {
                    const from = cutoff + day * META_DAY_MS
                    return ctx.runQuery(internal.vnMeta.loadMatchSlice, { ...scope, from, to: from + META_DAY_MS, cutoff })
                }),
            ])
            const existing = new Map<string, Doc<'vnMetaMatches'>>()
            for (const slice of slices) for (const match of slice) existing.set(match.id, match)
            const { getItem } = createCatalogIndex(catalog)
            const { matches, rejectedIds } = await fetchVnDetails(riot.get, candidates, existing, new Set(rejected), {
                setKey,
                oldestGameAt: cutoff,
                newestGameAt: startedAt,
                resolveItemKey: id => getItem(id)?.key?.toLowerCase() ?? id,
            })

            const updatedCohorts: Array<{ id: Id<'vnMetaMatches'>; cohorts: Array<SampleCohort> }> = []
            for (const [id, cohorts] of candidates) {
                const match = existing.get(id)
                if (!match) continue
                const added = [...cohorts].filter(cohort => !match.cohorts.includes(cohort))
                if (!added.length) continue
                match.cohorts.push(...added)
                updatedCohorts.push({ id: match._id, cohorts: match.cohorts })
            }
            const snapshots = buildMetaSnapshots([...existing.values(), ...matches], setKey, startedAt, new Set(uniqueTraits))
            const published = await ctx.runMutation(internal.vnMeta.finishCollection, {
                startedAt,
                publication: { ...scope, matches, rejectedIds, updatedCohorts, snapshots },
            })
            const requests = riot.requestCount()
            if (!published) return { status: 'not-published', requests }
            return { status: 'collected', setKey, requests, seeds: seedCount, candidates: candidates.size, newMatches: matches.length, retainedMatches: existing.size + matches.length }
        } catch (error) {
            const retryAfterMs = error instanceof VnRiotRateLimit ? error.retryAfterMs : undefined
            await ctx.runMutation(internal.vnMeta.finishCollection, { startedAt, retryAfterMs })
            if (retryAfterMs === undefined) throw error
            console.warn('VN TFT meta collection paused after a Riot rate limit. Existing snapshots were not replaced.')
            return { status: 'rate-limited', requests: riot.requestCount() }
        }
    },
})
