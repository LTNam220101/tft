import { v } from 'convex/values'
import type { Infer } from 'convex/values'

export const RANK_DAY_MS = 24 * 60 * 60_000
export const RANK_RETENTION_DAYS = 30
export const RANK_INTERVAL_HOURS = 1
export const MIN_RANK_SAMPLE_GAP_MS = RANK_INTERVAL_HOURS * 30 * 60_000

export const trackedIdentity = v.object({
    name: v.string(),
    tag: v.string(),
    platform: v.string(),
    puuid: v.string(),
})

export const rankPoint = v.object({
    observedAt: v.number(),
    rank: v.union(v.object({ tier: v.string(), division: v.string(), lp: v.number() }), v.null()),
})

export type TrackedIdentity = Infer<typeof trackedIdentity>
export type RankPoint = Infer<typeof rankPoint>
