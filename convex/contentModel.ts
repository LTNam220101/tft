import { v } from 'convex/values'
import type { Infer } from 'convex/values'

export const COMP_ROADMAP_STAGES = [2, 3, 4] as const
export const COMP_ROADMAP_TIMING_LIMIT = 120
export const COMP_ROADMAP_NOTE_LIMIT = 600

const compRoadmapStage = v.object({
    level: v.number(),
    timing: v.string(),
    keys: v.array(v.string()),
    itemHolders: v.array(v.object({ championKey: v.string(), targetKey: v.string() })),
    strategy: v.string(),
    pivot: v.string(),
})
const compRoadmap = v.object({ stage2: compRoadmapStage, stage3: compRoadmapStage, stage4: compRoadmapStage })
export type CompRoadmapStage = Infer<typeof compRoadmapStage>
export type CompRoadmap = Infer<typeof compRoadmap>

export const contentKind = v.union(v.literal('build'), v.literal('comp'), v.literal('collab'))
export const contentValue = v.union(
    v.object({ kind: v.literal('build'), title: v.string(), keys: v.array(v.string()), notes: v.string(), hidden: v.boolean() }),
    v.object({ kind: v.literal('comp'), title: v.string(), keys: v.array(v.string()), notes: v.string(), hidden: v.boolean(), level: v.number(), roadmap: v.optional(compRoadmap) }),
    v.object({ kind: v.literal('collab'), title: v.string(), keys: v.array(v.string()), notes: v.string(), hidden: v.boolean() }),
)
export type ContentValue = Infer<typeof contentValue>
export type ContentKind = Infer<typeof contentKind>
export type ContentRecord = ContentValue & { key: string; edited: boolean }
export type ContentEntry = Exclude<ContentRecord, { kind: 'comp' }> | (
    Extract<ContentRecord, { kind: 'comp' }> & { roadmap: CompRoadmap; roadmapSource: 'generated' | 'edited' }
)

export function getCompRoadmapError(roadmap: CompRoadmap, finalKeys: ReadonlyArray<string>, slotsFor: (key: string) => number | undefined): string | undefined {
    let previousLevel = 1
    for (const stage of COMP_ROADMAP_STAGES) {
        const { level, timing, keys, itemHolders, strategy, pivot } = roadmap[`stage${stage}`]
        const label = `Stage ${stage}:`
        if (!Number.isInteger(level) || level < previousLevel || level > 10) return `${label} choose a level from 1–10 that is no lower than the previous stage.`
        previousLevel = level
        if (!timing.trim() || timing.trim().length > COMP_ROADMAP_TIMING_LIMIT || !strategy.trim() ||
            strategy.trim().length > COMP_ROADMAP_NOTE_LIMIT || pivot.trim().length > COMP_ROADMAP_NOTE_LIMIT) {
            return `${label} supply timing and leveling / rolling notes, and keep all notes within the text limits.`
        }
        if (keys.length > level) return `${label} the board exceeds its ${level} slots.`
        const board = new Set(keys)
        if (!keys.length || board.size !== keys.length) return `${label} select at least one champion, without duplicates.`
        let used = 0
        for (const key of board) {
            const slots = slotsFor(key)
            if (slots === undefined) return `${label} remove unavailable champions.`
            used += slots
        }
        if (used > level) return `${label} the board exceeds its ${level} slots.`
        const holders = new Set<string>()
        for (const { championKey, targetKey } of itemHolders) {
            if (!board.has(championKey) || holders.has(championKey) || championKey === targetKey || !finalKeys.includes(targetKey)) {
                return `${label} item holders must be distinct board champions and pass their items to a different final-comp champion.`
            }
            holders.add(championKey)
        }
    }
}

export const cmsRole = v.union(v.literal('admin'), v.literal('content_writer'))
export type CmsRole = Infer<typeof cmsRole>
