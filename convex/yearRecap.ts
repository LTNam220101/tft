import { ConvexError, v } from 'convex/values'
import { paginationOptsValidator } from 'convex/server'
import { internal } from './_generated/api'
import { internalAction, internalMutation, internalQuery, mutation, query } from './_generated/server'
import { requireCmsRole } from './cmsAccess'
import { RiotResponseError, createYearRecapRiot, isTftPlatform, riotRateLimitDelay } from './riotPlayer'
import { createRecapAccumulator } from './yearRecapAggregate'
import { RECAP_BATCH_DELAY, RECAP_BATCH_SIZE, RECAP_END, RECAP_PAGE_SIZE, RECAP_START, recapIdentityArgs, recapMatch, recapMatchDetails, recapSnapshot, recapWork } from './yearRecapModel'
import type { PaginationResult } from 'convex/server'
import type { Doc, Id } from './_generated/dataModel'
import type { ActionCtx, MutationCtx, QueryCtx } from './_generated/server'
import type { PublicRecapResult, RecapMatch, RecapMatchDetails, RecapProgress, RecapSnapshot, RecapWork } from './yearRecapModel'

const REFRESH_MS = 24 * 60 * 60_000
const LEASE_MS = 90_000
const PUBLIC_REQUEST_GAP_MS = 30_000
const PUBLIC_RETRY_GAP_MS = 10 * 60_000
// Leave extra Riot capacity for live Player Stats while re-reading old match details.
const BACKFILL_BATCH_SIZE = 6
const BACKFILL_QUEUE_PAGE_SIZE = 25

type Input = { platform: string; name: string; tag: string }
type RecapIdentity = Input & { nameKey: string; tagKey: string }

function identity({ platform, name, tag }: Input): RecapIdentity | null {
    name = name.trim()
    tag = tag.trim()
    if (!isTftPlatform(platform) || !name || !tag || name.length + tag.length > 79 || /[#/\\]/.test(name + tag)) return null
    return { platform, name, tag, nameKey: name.toLowerCase(), tagKey: tag.toLowerCase() }
}

function lookup(db: QueryCtx['db'], key: RecapIdentity) {
    return db.query('tftYearRecaps').withIndex('by_identity', q =>
        q.eq('platform', key.platform).eq('nameKey', key.nameKey).eq('tagKey', key.tagKey)).unique()
}

export const get = query({
    args: recapIdentityArgs,
    handler: async ({ db }, args): Promise<PublicRecapResult> => {
        const key = identity(args)
        const row = key && await lookup(db, key)
        if (!row) return null
        // Keep the previous snapshot public during refresh; never expose internal job data.
        if (row.snapshot) return {
            status: 'published',
            recap: { platform: row.platform, name: row.name, tag: row.tag, ...row.snapshot },
        }
        if (row.status === 'running') {
            const oldest = await db.query('tftYearRecapMatches')
                .withIndex('by_recap_time', q => q.eq('recapId', row._id)).first()
            return {
                status: 'generating',
                checked: row.work.checked,
                startedAt: row.work.startedAt ?? row._creationTime,
                oldestMatchAt: oldest?.at ?? null,
            }
        }
        return row.status === 'failed' ? { status: 'failed' } : null
    },
})

export const job = query({
    args: { id: v.id('tftYearRecaps') },
    handler: async (ctx, { id }): Promise<RecapProgress | null> => {
        await requireCmsRole(ctx, true)
        const row = await ctx.db.get('tftYearRecaps', id)
        if (!row) return null
        const { platform, name, tag, status, work, message, snapshot } = row
        return { platform, name, tag, status, checked: work.checked, skipped: work.skipped, message: message ?? null, hasSnapshot: snapshot !== undefined }
    },
})

async function begin(ctx: MutationCtx, args: Input, visitor = false): Promise<Id<'tftYearRecaps'>> {
    const key = identity(args)
    if (!key) throw new ConvexError('Enter a valid Riot ID and select its TFT server.')
    const current = await lookup(ctx.db, key)
    const now = Date.now()
    const endTime = Math.min(Math.floor(now / 1000), RECAP_END)
    if (current?.status === 'running' || (visitor && current?.snapshot)) return current._id
    if (visitor && current?.status === 'failed' && current.nextAt + PUBLIC_RETRY_GAP_MS > now) {
        const minutes = Math.ceil((current.nextAt + PUBLIC_RETRY_GAP_MS - now) / 60_000)
        throw new ConvexError(`This recap can be retried in about ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`)
    }
    const closingYear = endTime === RECAP_END && current?.work.endTime !== RECAP_END
    const rebuild = current?.status === 'ready' && current.snapshot !== undefined && current.snapshot.bySet === undefined
    if (current?.status === 'ready' && current.snapshot && !closingYear && !rebuild &&
        now - current.snapshot.generatedAt < REFRESH_MS) return current._id
    let work: RecapWork
    if (rebuild) {
        // An older published recap already has every readable match in the cache.
        work = { ...current.work, startedAt: now, attempts: 0 }
    } else {
        if (!process.env.RIOT_API_KEY?.trim()) {
            throw new ConvexError(visitor ? 'Recap generation is temporarily unavailable.' : 'The Riot API key is not configured in Convex.')
        }
        if (await ctx.db.query('tftYearRecaps').withIndex('by_status', q => q.eq('status', 'running')).first()) {
            throw new ConvexError('Another recap is being generated. Try again when it finishes.')
        }
        if (visitor && await ctx.db.query('tftYearRecaps')
            .withIndex('by_public_request_time', q => q.gt('publicRequestedAt', now - PUBLIC_REQUEST_GAP_MS)).first()) {
            throw new ConvexError('Recap generation is cooling down. Try again in a few seconds.')
        }
        work = current?.status === 'failed' && !current.work.backfill ? { ...current.work, attempts: 0 } : {
            startedAt: now, endTime, offset: 0, pending: [], more: endTime > RECAP_START, checked: 0, skipped: 0, attempts: 0,
        }
    }
    const version = (current?.version ?? 0) + 1
    const state = { status: 'running' as const, work, version, nextAt: now, ...(visitor && { publicRequestedAt: now }) }
    const id = current?._id ?? await ctx.db.insert('tftYearRecaps', { ...key, ...state })
    if (current) await ctx.db.patch('tftYearRecaps', id, { ...state, message: undefined })
    await ctx.scheduler.runAfter(0, internal.yearRecap.collect, { id, version })
    return id
}

// Explicit public opt-in only. Repeated requests reuse a running or published recap.
export const request = mutation({
    args: recapIdentityArgs,
    handler: async (ctx, args): Promise<void> => {
        await begin(ctx, args, true)
    },
})

export const start = mutation({
    args: recapIdentityArgs,
    handler: async (ctx, args): Promise<Id<'tftYearRecaps'>> => {
        await requireCmsRole(ctx, true)
        return begin(ctx, args)
    },
})

// An operator can publish from a private Convex development deployment without setting up Clerk.
export const startFromCli = internalMutation({ args: recapIdentityArgs, handler: begin })

function sameBackfill(row: Doc<'tftYearRecaps'>, snapshot: RecapSnapshot) {
    return row.work.backfill?.expectedGames === snapshot.summary.games && row.work.endTime * 1000 === snapshot.through
}

function backfillTarget(row: Doc<'tftYearRecaps'>) {
    const snapshot = row.snapshot
    if (!snapshot || snapshot.summary.games === 0 || snapshot.summary.carry?.gamesWithBoards === snapshot.summary.games) return null
    return row.status !== 'failed' && sameBackfill(row, snapshot) ? null : snapshot
}

function firstCachedMatch(db: QueryCtx['db'], id: Id<'tftYearRecaps'>, through: number) {
    return db.query('tftYearRecapMatches')
        .withIndex('by_recap_time', q => q.eq('recapId', id).lt('at', through)).first()
}

function queuedBackfills(db: QueryCtx['db']) {
    return db.query('tftYearRecaps').withIndex('by_backfill_queue', q => q.gt('backfillQueuedAt', 0))
}

async function scheduleBackfill(ctx: MutationCtx, row: Doc<'tftYearRecaps'>, snapshot: RecapSnapshot) {
    const now = Date.now()
    const work: RecapWork = sameBackfill(row, snapshot) ? { ...row.work, attempts: 0 } : {
        startedAt: now, endTime: snapshot.through / 1000, offset: 0, pending: [], more: true, checked: 0, skipped: 0, attempts: 0,
        backfill: { cursor: null, expectedGames: snapshot.summary.games },
    }
    const version = row.version + 1
    await ctx.db.patch('tftYearRecaps', row._id, {
        status: 'running', work, version, nextAt: now, message: undefined, backfillQueuedAt: undefined,
    })
    await ctx.scheduler.runAfter(0, internal.yearRecap.collect, { id: row._id, version })
}

export const startBackfill = internalMutation({
    args: { ...recapIdentityArgs, expectedGames: v.number() },
    handler: async (ctx, args): Promise<Id<'tftYearRecaps'>> => {
        const key = identity(args)
        const row = key && await lookup(ctx.db, key)
        const snapshot = row?.snapshot
        if (!row || !snapshot || snapshot.summary.games !== args.expectedGames || args.expectedGames <= 0) {
            throw new ConvexError('The published recap does not match the expected number of games.')
        }
        if (sameBackfill(row, snapshot) && row.status !== 'failed') return row._id
        if (await ctx.db.query('tftYearRecaps').withIndex('by_status', q => q.eq('status', 'running')).first()) {
            throw new ConvexError('Another recap is being generated. Try again when it finishes.')
        }
        if (!process.env.RIOT_API_KEY?.trim()) throw new ConvexError('The Riot API key is not configured in Convex.')
        if (!await firstCachedMatch(ctx.db, row._id, snapshot.through)) throw new ConvexError('There are no cached matches to backfill.')
        await scheduleBackfill(ctx, row, snapshot)
        return row._id
    },
})

type EnqueueResult = { queued: number; withoutCache: number; hasMore: boolean }

export const enqueueBackfills = internalMutation({
    args: { cursor: v.optional(v.string()), cutoff: v.optional(v.number()) },
    handler: async (ctx, { cursor, cutoff = Date.now() }): Promise<EnqueueResult> => {
        if (!process.env.RIOT_API_KEY?.trim()) throw new ConvexError('The Riot API key is not configured in Convex.')
        const page = await ctx.db.query('tftYearRecaps')
            .withIndex('by_creation_time', q => q.lte('_creationTime', cutoff))
            .paginate({ cursor: cursor ?? null, numItems: BACKFILL_QUEUE_PAGE_SIZE })
        let queued = 0, withoutCache = 0
        for (const row of page.page) {
            const snapshot = backfillTarget(row)
            if (!snapshot || snapshot.generatedAt > cutoff || row.backfillQueuedAt !== undefined) continue
            if (!await firstCachedMatch(ctx.db, row._id, snapshot.through)) {
                withoutCache++
                continue
            }
            await ctx.db.patch('tftYearRecaps', row._id, { backfillQueuedAt: cutoff })
            queued++
        }
        if (!page.isDone) {
            await ctx.scheduler.runAfter(0, internal.yearRecap.enqueueBackfills, { cursor: page.continueCursor, cutoff })
        }
        await ctx.scheduler.runAfter(0, internal.yearRecap.dispatchBackfill, {})
        return { queued, withoutCache, hasMore: !page.isDone }
    },
})

export const dispatchBackfill = internalMutation({
    args: {},
    handler: async (ctx): Promise<void> => {
        if (!process.env.RIOT_API_KEY?.trim()) return
        if (await ctx.db.query('tftYearRecaps').withIndex('by_status', q => q.eq('status', 'running')).first()) return
        const queue = await queuedBackfills(ctx.db).take(BACKFILL_QUEUE_PAGE_SIZE)
        for (const row of queue) {
            // A regular refresh may have published full details while this row was waiting.
            const snapshot = backfillTarget(row)
            if (snapshot && await firstCachedMatch(ctx.db, row._id, snapshot.through)) {
                await scheduleBackfill(ctx, row, snapshot)
                return
            }
            await ctx.db.patch('tftYearRecaps', row._id, { backfillQueuedAt: undefined })
        }
        if (queue.length === BACKFILL_QUEUE_PAGE_SIZE) await ctx.scheduler.runAfter(0, internal.yearRecap.dispatchBackfill, {})
    },
})

type BackfillProgress = {
    status: Doc<'tftYearRecaps'>['status']
    checked: number
    unavailable: number
    total: number
    message: string | null
}

export const backfillInventory = internalQuery({
    args: { paginationOpts: paginationOptsValidator },
    handler: async ({ db }, { paginationOpts }) => {
        const result = await db.query('tftYearRecaps').paginate(paginationOpts)
        return {
            ...result,
            page: result.page.flatMap(row => row.snapshot ? [{
                platform: row.platform, name: row.name, tag: row.tag, status: row.status,
                games: row.snapshot.summary.games, eligible: backfillTarget(row) !== null,
                queued: row.backfillQueuedAt !== undefined,
                backfill: row.work.backfill ? {
                    checked: row.work.checked, unavailable: row.work.skipped, total: row.work.backfill.expectedGames,
                    message: row.message ?? null,
                } : null,
            }] : []),
        }
    },
})

export const backfillStatus = internalQuery({
    args: recapIdentityArgs,
    handler: async ({ db }, args): Promise<BackfillProgress | null> => {
        const key = identity(args)
        const row = key && await lookup(db, key)
        if (!row || !row.work.backfill) return null
        return {
            status: row.status, checked: row.work.checked, unavailable: row.work.skipped,
            total: row.work.backfill.expectedGames, message: row.message ?? null,
        }
    },
})

const workerArgs = { id: v.id('tftYearRecaps'), version: v.number() }

export const claim = internalMutation({
    args: workerArgs,
    handler: async (ctx, { id, version }): Promise<Doc<'tftYearRecaps'> | null> => {
        const row = await ctx.db.get('tftYearRecaps', id)
        const now = Date.now()
        if (!row || row.status !== 'running' || row.version !== version || row.nextAt > now) return null
        // Recover crashed actions; a previous lease cannot write once reclaimed.
        const lease = { version: version + 1, nextAt: now + LEASE_MS }
        await ctx.db.patch('tftYearRecaps', id, lease)
        await ctx.scheduler.runAt(lease.nextAt, internal.yearRecap.collect, { id, version: lease.version })
        return { ...row, ...lease }
    },
})

export const cachedMatches = internalQuery({
    args: { id: v.id('tftYearRecaps'), matchIds: v.array(v.string()) },
    handler: async ({ db }, { id, matchIds }): Promise<Array<string>> => {
        const rows = await Promise.all(matchIds.map(matchId => db.query('tftYearRecapMatches')
            .withIndex('by_recap_match', q => q.eq('recapId', id).eq('matchId', matchId)).unique()))
        return rows.flatMap(row => row ? [row.matchId] : [])
    },
})

export const matchesPage = internalQuery({
    args: { id: v.id('tftYearRecaps'), through: v.number(), paginationOpts: paginationOptsValidator },
    handler: async ({ db }, { id, through, paginationOpts }): Promise<PaginationResult<RecapMatch>> =>
        db.query('tftYearRecapMatches').withIndex('by_recap_time', q => q.eq('recapId', id).lt('at', through))
            .paginate(paginationOpts),
})

export const saveStep = internalMutation({
    args: {
        ...workerArgs,
        work: recapWork,
        matches: v.optional(v.array(recapMatch)),
        details: v.optional(v.array(v.object({ matchId: v.string(), details: recapMatchDetails }))),
        puuid: v.optional(v.string()),
        delay: v.number(),
        message: v.optional(v.string()),
        failed: v.optional(v.boolean()),
        snapshot: v.optional(recapSnapshot),
    },
    handler: async (ctx, { id, version, work, matches, details, puuid, delay, message, failed, snapshot }): Promise<void> => {
        const row = await ctx.db.get('tftYearRecaps', id)
        if (!row || row.status !== 'running' || row.version !== version) return
        if (matches) for (const match of matches) await ctx.db.insert('tftYearRecapMatches', { recapId: id, ...match })
        if (details) for (const update of details) {
            const match = await ctx.db.query('tftYearRecapMatches')
                .withIndex('by_recap_match', q => q.eq('recapId', id).eq('matchId', update.matchId)).unique()
            if (match && match.details === undefined) {
                await ctx.db.patch('tftYearRecapMatches', match._id, { details: update.details })
            }
        }
        const nextAt = Date.now() + delay
        await ctx.db.patch('tftYearRecaps', id, {
            status: failed ? 'failed' : snapshot ? 'ready' : 'running', version: version + 1, nextAt, work, message,
            ...(puuid !== undefined && { puuid }), ...(snapshot && { snapshot }),
        })
        if (!failed && !snapshot) {
            await ctx.scheduler.runAt(nextAt, internal.yearRecap.collect, { id, version: version + 1 })
        } else if (await queuedBackfills(ctx.db).first()) {
            await ctx.scheduler.runAfter(RECAP_BATCH_DELAY, internal.yearRecap.dispatchBackfill, {})
        }
    },
})

async function summarize(ctx: ActionCtx, id: Id<'tftYearRecaps'>, work: Pick<RecapWork, 'endTime' | 'skipped'>): Promise<RecapSnapshot> {
    const aggregate = createRecapAccumulator()
    const through = work.endTime * 1000
    let cursor: string | null = null
    for (;;) {
        const page: PaginationResult<RecapMatch> = await ctx.runQuery(internal.yearRecap.matchesPage, {
            id, through, paginationOpts: { cursor, numItems: 200 },
        })
        for (const match of page.page) aggregate.add(match)
        if (page.isDone) break
        cursor = page.continueCursor
    }
    const setKeys = aggregate.catalogKeys()
    const catalogs = setKeys.length ? await ctx.runQuery(internal.riot.getMatchCatalogs, { setKeys }) : []
    return { through, skipped: work.skipped, generatedAt: Date.now(), ...aggregate.finish(catalogs) }
}

function hasCurrentAnalytics(snapshot: RecapSnapshot) {
    const complete = ({ analytics }: RecapSnapshot['summary']) =>
        analytics?.stories !== undefined && analytics.comparisons !== undefined && analytics.habits !== undefined
    return complete(snapshot.summary) && snapshot.bySet?.every(set => complete(set.summary)) === true
}

function mergeAnalytics(current: RecapSnapshot['summary'], rebuilt: RecapSnapshot['summary']) {
    if (!current.analytics) return rebuilt.analytics
    return {
        ...current.analytics,
        stories: current.analytics.stories ?? rebuilt.analytics?.stories,
        comparisons: current.analytics.comparisons ?? rebuilt.analytics?.comparisons,
        habits: current.analytics.habits ?? rebuilt.analytics?.habits,
    }
}

export const scheduleAnalyticsRebuild = internalMutation({
    args: { cursor: v.optional(v.string()) },
    handler: async (ctx, { cursor }): Promise<{ scheduled: number; hasMore: boolean }> => {
        const page = await ctx.db.query('tftYearRecaps').paginate({ cursor: cursor ?? null, numItems: BACKFILL_QUEUE_PAGE_SIZE })
        let scheduled = 0
        for (const { _id: id, snapshot } of page.page) {
            if (!snapshot || !snapshot.summary.games || hasCurrentAnalytics(snapshot)) continue
            await ctx.scheduler.runAfter(0, internal.yearRecap.rebuildAnalytics, { id, through: snapshot.through })
            scheduled++
        }
        if (!page.isDone) {
            await ctx.scheduler.runAfter(0, internal.yearRecap.scheduleAnalyticsRebuild, { cursor: page.continueCursor })
        }
        return { scheduled, hasMore: !page.isDone }
    },
})

type AnalyticsWriteResult = 'updated' | 'unchanged' | 'cache-mismatch'

export const saveAnalytics = internalMutation({
    args: { id: v.id('tftYearRecaps'), computed: recapSnapshot },
    handler: async ({ db }, { id, computed }): Promise<AnalyticsWriteResult> => {
        const current = (await db.get('tftYearRecaps', id))?.snapshot
        if (!current || current.through !== computed.through || hasCurrentAnalytics(current)) return 'unchanged'
        if (!computed.bySet || !hasCurrentAnalytics(computed) || current.summary.games !== computed.summary.games) return 'cache-mismatch'
        const computedSets = new Map(computed.bySet.map(set => [set.setKey, set.summary]))
        const bySet = []
        if (current.bySet) {
            if (current.bySet.length !== computedSets.size) return 'cache-mismatch'
            for (const set of current.bySet) {
                const rebuilt = computedSets.get(set.setKey)
                if (!rebuilt || rebuilt.games !== set.summary.games) return 'cache-mismatch'
                bySet.push({ ...set, summary: { ...set.summary, analytics: mergeAnalytics(set.summary, rebuilt) } })
            }
        }
        // Patch only analytics on the latest snapshot; leave collection progress and other stats alone.
        await db.patch('tftYearRecaps', id, { snapshot: {
            ...current,
            summary: { ...current.summary, analytics: mergeAnalytics(current.summary, computed.summary) },
            bySet: current.bySet ? bySet : computed.bySet,
        } })
        return 'updated'
    },
})

export const rebuildAnalytics = internalAction({
    args: { id: v.id('tftYearRecaps'), through: v.number() },
    handler: async (ctx, { id, through }): Promise<AnalyticsWriteResult> => {
        const computed = await summarize(ctx, id, { endTime: through / 1000, skipped: 0 })
        return ctx.runMutation(internal.yearRecap.saveAnalytics, { id, computed })
    },
})

type DetailUpdate = { matchId: string; details: RecapMatchDetails }
type Step = { matches?: Array<RecapMatch>; details?: Array<DetailUpdate>; puuid?: string; snapshot?: RecapSnapshot }
type StepError = { delay: number; message: string; failed?: boolean }

function retry(work: RecapWork, errors: Array<unknown>): StepError {
    const permanent = errors.find(error => error instanceof RiotResponseError &&
        (error.status === 401 || error.status === 403 || error.status === 404))
    if (permanent instanceof RiotResponseError) return { delay: 0, failed: true, message: permanent.data }
    const now = Date.now()
    const cooldown = Math.max(0, ...errors.map(error => riotRateLimitDelay(error, now) ?? 0))
    if (cooldown) return { delay: cooldown, message: 'Riot rate-limited this job. Collection will resume automatically.' }
    const error = errors[0]
    const message = error instanceof ConvexError && typeof error.data === 'string' ? error.data : 'The recap service could not finish this step.'
    work.attempts++
    if (work.attempts >= 3) return { delay: 0, failed: true, message }
    return { delay: RECAP_BATCH_DELAY * work.attempts, message: `${message} Retrying automatically.` }
}

function riotClient(platform: string) {
    const key = process.env.RIOT_API_KEY?.trim()
    if (!key) throw new RiotResponseError('The Riot API key is not configured in Convex.', 401)
    return createYearRecapRiot(key, platform)
}

async function backfillStep(ctx: ActionCtx, row: Doc<'tftYearRecaps'>, backfill: NonNullable<RecapWork['backfill']>,
    step: Step, errors: Array<unknown>) {
    const { _id: id, work, puuid, snapshot } = row
    if (work.pending.length === 0) {
        if (work.more) {
            const page: PaginationResult<RecapMatch> = await ctx.runQuery(internal.yearRecap.matchesPage, {
                id, through: work.endTime * 1000, paginationOpts: { cursor: backfill.cursor, numItems: RECAP_PAGE_SIZE },
            })
            for (const match of page.page) {
                if (match.details === undefined) work.pending.push(match.matchId)
                else {
                    work.checked++
                    if (match.details === null) work.skipped++
                }
            }
            work.more = !page.isDone
            backfill.cursor = page.isDone ? null : page.continueCursor
        } else {
            const enriched = await summarize(ctx, id, work)
            if (!snapshot || enriched.summary.games !== backfill.expectedGames || work.checked !== backfill.expectedGames) {
                throw new ConvexError('Cached matches no longer match the published recap; the published snapshot was not changed.')
            }
            // Do not change the old recap cutoff, coverage, or cached annual/per-set metrics.
            const stats = ({ carry, endgame, analytics }: RecapSnapshot['summary']) => ({
                ...(carry && { carry }), ...(endgame && { endgame }), ...(analytics && { analytics }),
            })
            const bySet = new Map(enriched.bySet?.map(set => [set.setKey, set.summary]))
            step.snapshot = {
                ...snapshot,
                summary: { ...snapshot.summary, ...stats(enriched.summary) },
                bySet: snapshot.bySet?.map(set => {
                    const summary = bySet.get(set.setKey)
                    return summary ? { ...set, summary: { ...set.summary, ...stats(summary) } } : set
                }) ?? enriched.bySet,
            }
        }
        return
    }
    const riot = riotClient(row.platform)
    if (!puuid) {
        step.puuid = await riot.resolve(row.name, row.tag)
        return
    }
    const next = work.pending.slice(0, BACKFILL_BATCH_SIZE)
    const results = await Promise.allSettled(next.map(matchId => riot.match(puuid, matchId, RECAP_START, work.endTime)))
    const failedIds: Array<string> = []
    const updates: Array<DetailUpdate> = []
    for (const [index, result] of results.entries()) {
        const matchId = next[index]
        if (result.status === 'rejected') {
            failedIds.push(matchId)
            errors.push(result.reason)
        } else {
            const details = result.value && result.value !== 'outside' ? result.value.details ?? null : null
            work.checked++
            if (details === null) work.skipped++
            updates.push({ matchId, details })
        }
    }
    work.pending = failedIds.concat(work.pending.slice(next.length))
    step.details = updates
}

export const collect = internalAction({
    args: workerArgs,
    handler: async (ctx, args): Promise<void> => {
        const row = await ctx.runMutation(internal.yearRecap.claim, args)
        if (!row) return
        const { _id: id, version, work } = row
        const step: Step = {}
        const errors: Array<unknown> = []
        try {
            if (work.backfill) {
                await backfillStep(ctx, row, work.backfill, step, errors)
            } else if (!work.pending.length && !work.more) {
                step.snapshot = await summarize(ctx, id, work)
            } else {
                const riot = riotClient(row.platform)
                const { puuid } = row
                if (!puuid) {
                    step.puuid = await riot.resolve(row.name, row.tag)
                } else if (!work.pending.length) {
                    const ids = await riot.list(puuid, work.offset, RECAP_PAGE_SIZE, RECAP_START, work.endTime)
                    const unique = [...new Set(ids)]
                    const cached = new Set(unique.length ? await ctx.runQuery(internal.yearRecap.cachedMatches, { id, matchIds: unique }) : [])
                    work.pending = unique.filter(matchId => !cached.has(matchId))
                    work.more = ids.length === RECAP_PAGE_SIZE
                    work.offset += ids.length
                    work.checked += cached.size
                } else {
                    const next = work.pending.slice(0, RECAP_BATCH_SIZE)
                    const results = await Promise.allSettled(next.map(matchId => riot.match(puuid, matchId, RECAP_START, work.endTime)))
                    const failedIds: Array<string> = []
                    const matches: Array<RecapMatch> = []
                    for (const [index, result] of results.entries()) {
                        if (result.status === 'rejected') {
                            failedIds.push(next[index])
                            errors.push(result.reason)
                        } else {
                            work.checked++
                            if (result.value === null) work.skipped++
                            else if (result.value !== 'outside') matches.push(result.value)
                        }
                    }
                    work.pending = failedIds.concat(work.pending.slice(next.length))
                    step.matches = matches
                }
            }
        } catch (error) {
            errors.push(error)
        }
        if (!errors.length) work.attempts = 0
        const timing = errors.length ? retry(work, errors) : { delay: RECAP_BATCH_DELAY }
        await ctx.runMutation(internal.yearRecap.saveStep, { id, version, work, ...step, ...timing })
    },
})
