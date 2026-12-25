import { v } from 'convex/values'
import type { Infer } from 'convex/values'

export const RECAP_START = Date.UTC(2026, 0, 1) / 1000
export const RECAP_END = Date.UTC(2027, 0, 1) / 1000
export const RECAP_PAGE_SIZE = 50
export const RECAP_RANKED_WINDOW = 20
export const RECAP_SESSION_GAP_MINUTES = 90
export const RECAP_BATCH_SIZE = 8
// A measured batch takes ~12.6s with this delay, about 76 of the key's 100 requests per 2 minutes.
// Player Stats shares the same key, so keep headroom for it.
export const RECAP_BATCH_DELAY = 10_000

const nullableNumber = v.union(v.number(), v.null())
const nullableString = v.union(v.string(), v.null())

export const recapMatchDetails = v.union(v.null(), v.object({
    loadouts: v.union(v.null(), v.array(v.object({ id: v.string(), itemIds: v.array(v.string()) }))),
    level: nullableNumber,
    lastRound: nullableNumber,
    goldLeft: nullableNumber,
}))
export type RecapMatchDetails = Infer<typeof recapMatchDetails>

export const recapMatch = v.object({
    matchId: v.string(),
    at: v.number(),
    seconds: nullableNumber,
    winSeconds: nullableNumber,
    setKey: nullableString,
    queueId: nullableNumber,
    patch: nullableString,
    placement: v.number(),
    damage: nullableNumber,
    units: v.array(v.object({ id: v.string(), tier: v.number(), equipped: v.number() })),
    items: v.array(v.string()),
    traits: v.array(v.string()),
    details: v.optional(recapMatchDetails),
})
export type RecapMatch = Infer<typeof recapMatch>

const asset = v.object({ id: v.string(), name: v.optional(v.string()), iconPath: v.optional(v.string()) })
const usage = v.object({
    ...asset.fields, setKey: nullableString, games: v.number(), avgPlacement: v.number(), threeStars: v.optional(v.number()),
})
const comp = v.union(v.null(), v.object({
    setKey: nullableString, units: v.array(asset), games: v.number(), avgPlacement: v.number(),
}))

const carryResult = { setKey: nullableString, games: v.number(), avgPlacement: v.number(), topFour: v.number() }
const carry = v.object({
    gamesWithBoards: v.number(),
    units: v.array(v.object({ ...asset.fields, ...carryResult })),
    builds: v.array(v.object({ unit: asset, items: v.array(asset), ...carryResult })),
})
const endgame = v.object({
    levels: v.array(v.object({ level: v.number(), games: v.number() })),
    eliminationRounds: v.array(v.object({ round: v.number(), games: v.number() })),
    goldOnLoss: v.union(v.null(), v.object({ games: v.number(), total: v.number(), max: v.number() })),
})

const performance = { ...carryResult, wins: v.number() }
const trioPerformance = v.object({ games: v.number(), avgPlacement: v.number(), topFour: v.number() })
const stories = v.object({
    bounceBack: v.object({
        chances: v.number(),
        topFour: v.number(),
        wins: v.number(),
        best: v.union(v.null(), v.object({ from: v.number(), to: v.number(), at: v.number() })),
    }),
    variety: v.object({
        classifiedGames: v.number(),
        distinctTrios: v.number(),
        signature: v.union(v.null(), v.object({ units: v.array(asset), setKey: nullableString, ...trioPerformance.fields })),
        rare: v.union(v.null(), trioPerformance),
    }),
    memorableBoard: v.union(v.null(), v.object({
        at: v.number(),
        setKey: nullableString,
        placement: v.number(),
        threeStars: v.number(),
        units: v.array(v.object({ ...asset.fields, tier: v.number(), equipped: v.number(), items: v.optional(v.array(asset)) })),
    })),
})
const comparisons = v.object({
    builds: v.array(v.object({
        unit: asset,
        setKey: v.string(),
        builds: v.array(v.object({ items: v.array(asset), ...trioPerformance.fields })),
    })),
    rankedSets: v.array(v.object(performance)),
    bestSetKey: nullableString,
})
const rankedWindow = v.object({ ...trioPerformance.fields, wins: v.number(), firstAt: v.number(), lastAt: v.number() })
const sessionOutcome = v.object({ observed: v.number(), continued: v.number() })
const habits = v.object({
    rankedProgress: v.union(
        v.object({ totalRanked: v.number(), early: rankedWindow, late: rankedWindow }),
        v.object({ totalRanked: v.number(), early: v.null(), late: v.null() }),
    ),
    sessions: v.object({
        count: v.number(),
        mostGames: v.number(),
        longest: v.union(v.null(), v.object({
            startedAt: v.number(),
            lastMatchAt: v.number(),
            games: v.number(),
            spanSeconds: v.number(),
            estimatedEnd: v.boolean(),
        })),
        afterWins: sessionOutcome,
        afterNonWins: sessionOutcome,
    }),
})
const analytics = v.object({
    monthly: v.array(v.object({ month: v.number(), games: v.number(), placementTotal: v.number(), topFour: v.number(), wins: v.number() })),
    heatmap: v.array(v.number()),
    records: v.object({
        topFourStreak: v.number(),
        playDayStreak: v.number(),
        longestGame: v.union(v.null(), v.object({ at: v.number(), seconds: v.number() })),
    }),
    efficiency: v.object({
        units: v.array(v.object({ unit: asset, ...performance })),
        trios: v.array(v.object({ units: v.array(asset), ...performance })),
    }),
    stories: v.optional(stories),
    comparisons: v.optional(comparisons),
    habits: v.optional(habits),
})

const summary = v.object({
    games: v.number(),
    durationSeconds: v.number(),
    timedGames: v.number(),
    wins: v.number(),
    topFour: v.number(),
    placementTotal: v.number(),
    placements: v.array(v.number()),
    months: v.array(v.number()),
    activeDays: v.number(),
    busiestDay: v.union(v.null(), v.object({ date: v.string(), games: v.number() })),
    firstGameAt: nullableNumber,
    lastGameAt: nullableNumber,
    queues: v.array(v.object({ queueId: nullableNumber, games: v.number() })),
    sets: v.array(v.object({ setKey: nullableString, games: v.number() })),
    patches: v.array(v.object({ patch: nullableString, games: v.number() })),
    units: v.array(usage),
    traits: v.array(usage),
    items: v.array(usage),
    signatureComp: comp,
    bestComp: comp,
    winStreak: v.number(),
    bottomFourStreak: v.number(),
    fastestWin: v.union(v.null(), v.object({ at: v.number(), seconds: v.number() })),
    mostDamage: v.union(v.null(), v.object({ at: v.number(), damage: v.number(), placement: v.number() })),
    carry: v.optional(carry),
    endgame: v.optional(endgame),
    analytics: v.optional(analytics),
})
export type RecapSummary = Infer<typeof summary>

export const recapSnapshot = v.object({
    through: v.number(), generatedAt: v.number(), skipped: v.number(), summary,
    bySet: v.optional(v.array(v.object({ setKey: nullableString, summary }))),
})
export type RecapSnapshot = Infer<typeof recapSnapshot>

export const recapIdentityArgs = { platform: v.string(), name: v.string(), tag: v.string() }

export const recapWork = v.object({
    startedAt: v.optional(v.number()),
    endTime: v.number(),
    offset: v.number(),
    pending: v.array(v.string()),
    more: v.boolean(),
    checked: v.number(),
    skipped: v.number(),
    attempts: v.number(),
    backfill: v.optional(v.object({ cursor: nullableString, expectedGames: v.number() })),
})
export type RecapWork = Infer<typeof recapWork>

export type RecapProgress = {
    platform: string
    name: string
    tag: string
    status: 'running' | 'ready' | 'failed'
    checked: number
    skipped: number
    message: string | null
    hasSnapshot: boolean
}

export type PublicRecap = { platform: string; name: string; tag: string } & RecapSnapshot

export type PublicRecapResult =
    | { status: 'published'; recap: PublicRecap }
    | { status: 'generating'; checked: number; startedAt: number; oldestMatchAt: number | null }
    | { status: 'failed' }
    | null
