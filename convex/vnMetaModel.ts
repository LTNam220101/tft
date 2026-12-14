import { v } from 'convex/values'
import type { Infer } from 'convex/values'

export const META_DAY_MS = 24 * 60 * 60 * 1000
export const META_WEEK_MS = 7 * META_DAY_MS

export const metaWindow = v.union(v.literal('24h'), v.literal('7d'))
export const sampleCohort = v.union(v.literal('iron-silver'), v.literal('gold-platinum'), v.literal('emerald-plus'))
export const metaCohort = v.union(v.literal('all'), sampleCohort)

export const metaVisibility = v.union(v.literal('private'), v.literal('public'))

const metaBoard = v.object({
    placement: v.number(),
    units: v.array(v.object({ id: v.string(), items: v.array(v.string()) })),
    traits: v.array(v.object({ id: v.string(), style: v.number(), numUnits: v.number() })),
})

export const metaMatch = v.object({
    id: v.string(),
    setKey: v.string(),
    gameDateTime: v.number(),
    cohorts: v.array(sampleCohort),
    boards: v.array(metaBoard),
})

const metaRow = v.object({
    id: v.string(),
    games: v.number(),
    top4: v.number(),
    wins: v.number(),
    placementSum: v.number(),
    coreUnits: v.optional(v.array(v.string())), // Snapshots published before full lineups.
    lineup: v.optional(v.array(v.string())),
    traitIds: v.optional(v.array(v.string())),
})

export const metaSnapshot = v.object({
    setKey: v.string(),
    window: metaWindow,
    cohort: metaCohort,
    generatedAt: v.number(),
    oldestGameAt: v.union(v.number(), v.null()),
    newestGameAt: v.union(v.number(), v.null()),
    matches: v.number(),
    boards: v.number(),
    comps: v.array(metaRow),
    units: v.array(metaRow),
    traits: v.array(metaRow),
    items: v.array(metaRow),
})

export type MetaWindow = Infer<typeof metaWindow>
export type MetaCohort = Infer<typeof metaCohort>
export type SampleCohort = Infer<typeof sampleCohort>
export type MetaBoard = Infer<typeof metaBoard>
export type MetaMatch = Infer<typeof metaMatch>
export type MetaRow = Infer<typeof metaRow>
export type MetaSnapshot = Infer<typeof metaSnapshot>
