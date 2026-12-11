import { ConvexError, v } from 'convex/values'
import { internalQuery, mutation, query } from './_generated/server'
import { resolveSetKey } from './activeSet'
import { requireCmsRole } from './cmsAccess'
import { createCompRoadmapGenerator } from './compRoadmap'
import { generateContent } from './contentDefaults'
import { COMP_ROADMAP_STAGES, contentKind, contentValue, getCompRoadmapError } from './contentModel'
import { COLLAB_TRAIT_ID, getChampionSlotCost } from './gameRules'
import type { CompRoadmapGenerator } from './compRoadmap'
import type { CompRoadmap, ContentEntry, ContentKind, ContentRecord } from './contentModel'
import type { Doc } from './_generated/dataModel'
import type { DatabaseReader } from './_generated/server'

async function loadCatalog(db: DatabaseReader, setKey: string, { withItems = false, withTraits = false } = {}) {
    const [champions, items, traits] = await Promise.all([
        db.query('champions').withIndex('by_setKey_and_key', q => q.eq('setKey', setKey)).collect(),
        withItems ? db.query('items').withIndex('by_setKey_and_key', q => q.eq('setKey', setKey)).collect() : [],
        withTraits ? db.query('traits').withIndex('by_setKey_and_key', q => q.eq('setKey', setKey)).collect() : [],
    ])
    return { champions, items, traits }
}

async function listContent(db: DatabaseReader, kind: ContentKind, setKey: string, includeHidden = true): Promise<Array<ContentEntry>> {
    const [{ champions, items, traits }, overrides] = await Promise.all([
        loadCatalog(db, setKey, { withItems: kind === 'build', withTraits: kind === 'comp' }),
        db.query('contentOverrides').withIndex('by_set_kind_key', q => q.eq('setKey', setKey).eq('kind', kind)).collect(),
    ])
    const defaults = generateContent(kind, setKey, champions, items, traits)
    const byKey = new Map<string, ContentRecord>(defaults.map(entry => [entry.key, entry]))
    for (const { key, value } of overrides) byKey.set(key, { ...value, key, edited: true })
    const entries: Array<ContentEntry> = []
    let generate: CompRoadmapGenerator | undefined
    for (const entry of byKey.values()) {
        if (!includeHidden && entry.hidden) continue
        if (entry.kind !== 'comp') entries.push(entry)
        else if (entry.roadmap) entries.push({ ...entry, roadmap: entry.roadmap, roadmapSource: 'edited' })
        else {
            generate ??= createCompRoadmapGenerator(champions, traits)
            entries.push({ ...entry, roadmap: generate(entry), roadmapSource: 'generated' })
        }
    }
    return entries
}

const listArgs = { setKey: v.optional(v.string()), kind: contentKind }

export const list = query({
    args: listArgs,
    handler: async ({ db }, { kind, setKey }): Promise<Array<ContentEntry>> =>
        listContent(db, kind, await resolveSetKey(db, setKey), false),
})

export const collabMembers = internalQuery({
    args: { setKey: v.string(), key: v.string() },
    handler: async ({ db }, { setKey, key }): Promise<Array<string>> => {
        const group = (await listContent(db, 'collab', setKey)).find(entry => entry.key === key && !entry.hidden)
        if (!group) throw new ConvexError('Unknown Collab group.')
        return group.keys
    },
})

const editArgs = { setKey: v.string(), kind: contentKind, key: v.string(), value: v.union(contentValue, v.null()) }

export const editList = query({
    args: listArgs,
    handler: async (ctx, { kind, setKey }): Promise<Array<ContentEntry>> => {
        await requireCmsRole(ctx)
        return listContent(ctx.db, kind, await resolveSetKey(ctx.db, setKey))
    },
})

export const previewCompRoadmap = query({
    args: { setKey: v.string(), keys: v.array(v.string()), level: v.number() },
    handler: async (ctx, { setKey, keys, level }): Promise<CompRoadmap> => {
        await requireCmsRole(ctx)
        const { champions, traits } = await loadCatalog(ctx.db, setKey, { withTraits: true })
        const roster = new Map(champions.map(champion => [champion.key, champion]))
        assertCompBoard(keys, level, roster)
        return createCompRoadmapGenerator(champions, traits)({ keys, level })
    },
})

function assertCompBoard(keys: Array<string>, level: number, roster: ReadonlyMap<string | undefined, Doc<'champions'>>) {
    if (!Number.isInteger(level) || level < 1 || level > 10 || !keys.length || keys.length > level || new Set(keys).size !== keys.length ||
        keys.some(key => !roster.has(key)) || keys.reduce((slots, key) => slots + getChampionSlotCost(roster.get(key)), 0) > level) {
        throw new ConvexError('Invalid level or team exceeds its slots.')
    }
}

function trimRoadmap(roadmap: CompRoadmap) {
    const normalized = { ...roadmap }
    for (const stage of COMP_ROADMAP_STAGES) {
        const key = `stage${stage}` as const
        const { timing, strategy, pivot } = roadmap[key]
        normalized[key] = { ...roadmap[key], timing: timing.trim(), strategy: strategy.trim(), pivot: pivot.trim() }
    }
    return normalized
}

export const save = mutation({
    args: editArgs,
    handler: async (ctx, { setKey, kind, key, value }) => {
        await requireCmsRole(ctx)
        const { db } = ctx
        if (key.length > 120) throw new ConvexError('Invalid content key.')
        const previous = await db.query('contentOverrides').withIndex('by_set_kind_key', q => q.eq('setKey', setKey).eq('kind', kind).eq('key', key)).unique()
        if (value === null) {
            if (previous) await db.delete('contentOverrides', previous._id)
            return null
        }
        const title = value.title.trim()
        const notes = value.notes.trim()
        if (value.kind !== kind || !title || title.length > 100 || notes.length > 3000 || new Set(value.keys).size !== value.keys.length) {
            throw new ConvexError('Invalid title, notes or duplicate selections.')
        }
        const { champions, items } = await loadCatalog(db, setKey, { withItems: kind === 'build' })
        if (!champions.length) throw new ConvexError('Unknown set.')
        const roster = new Map(champions.map(champ => [champ.key, champ]))
        if (value.kind === 'build') {
            const itemKeys = new Set(items.map(item => item.key))
            if (!roster.has(key) || value.keys.length > 12 || value.keys.some(item => !itemKeys.has(item))) throw new ConvexError('Invalid champion or equipment.')
        } else {
            if (value.keys.some(champion => !roster.has(champion))) throw new ConvexError('Invalid champion selection.')
            if (value.kind === 'comp') {
                if (!/^[-\w]{1,120}$/.test(key)) throw new ConvexError('Invalid content key.')
                assertCompBoard(value.keys, value.level, roster)
                if (value.roadmap) {
                    const issue = getCompRoadmapError(value.roadmap, value.keys, championKey => {
                        const champion = roster.get(championKey)
                        return champion && getChampionSlotCost(champion)
                    })
                    if (issue) throw new ConvexError(issue)
                }
            } else if (setKey !== 'TFTSet19' || !/^group-(?:[1-9]|[1-3][0-9]|40)$/.test(key) || value.hidden ||
                value.keys.length < 5 || value.keys.length > 6 || value.keys.some(champion => roster.get(champion)?.traits?.some(trait => trait.id === COLLAB_TRAIT_ID))) {
                throw new ConvexError('A Collab group needs 5–6 distinct guest champions.')
            }
            if (value.kind === 'collab') {
                const signature = [...value.keys].sort().join(',')
                const entries = generateContent(kind, setKey, champions, items, [])
                const copies = await listContent(db, 'collab', setKey)
                if ([...entries, ...copies].some(entry => entry.key !== key && [...entry.keys].sort().join(',') === signature)) {
                    throw new ConvexError('This Collab group already exists.')
                }
            }
        }
        const normalized = { ...value, title, notes }
        if (normalized.kind === 'comp' && normalized.roadmap) normalized.roadmap = trimRoadmap(normalized.roadmap)
        const updated = { value: normalized, updatedAt: Date.now() }
        if (previous) await db.patch('contentOverrides', previous._id, updated)
        else await db.insert('contentOverrides', { setKey, kind, key, ...updated })
        return null
    },
})
