import { ConvexError, v } from 'convex/values'
import { internalQuery, mutation, query } from './_generated/server'
import { resolveSetKey } from './activeSet'
import { requireCmsRole } from './cmsAccess'
import { generateContent } from './contentDefaults'
import { contentKind, contentValue } from './contentModel'
import { COLLAB_TRAIT_ID, getChampionSlotCost } from './gameRules'
import type { ContentEntry, ContentKind } from './contentModel'
import type { DatabaseReader } from './_generated/server'

async function loadDefaults(db: DatabaseReader, setKey: string, kind: ContentKind) {
    const [champions, items, traits] = await Promise.all([
        db.query('champions').withIndex('by_setKey_and_key', q => q.eq('setKey', setKey)).collect(),
        kind === 'build' ? db.query('items').withIndex('by_setKey_and_key', q => q.eq('setKey', setKey)).collect() : [],
        kind === 'comp' ? db.query('traits').withIndex('by_setKey_and_key', q => q.eq('setKey', setKey)).collect() : [],
    ])
    return { champions, items, entries: generateContent(kind, setKey, champions, items, traits) }
}

async function listContent(db: DatabaseReader, kind: ContentKind, setKey: string) {
    const [{ entries }, overrides] = await Promise.all([
        loadDefaults(db, setKey, kind),
        db.query('contentOverrides').withIndex('by_set_kind_key', q => q.eq('setKey', setKey).eq('kind', kind)).collect(),
    ])
    const byKey = new Map(entries.map(entry => [entry.key, entry]))
    for (const { key, value } of overrides) byKey.set(key, { ...value, key, edited: true })
    return [...byKey.values()]
}

const listArgs = { setKey: v.optional(v.string()), kind: contentKind }

export const list = query({
    args: listArgs,
    handler: async ({ db }, { kind, setKey }): Promise<Array<ContentEntry>> =>
        (await listContent(db, kind, await resolveSetKey(db, setKey))).filter(entry => !entry.hidden),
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
        const { champions, items, entries } = await loadDefaults(db, setKey, kind)
        if (!champions.length) throw new ConvexError('Unknown set.')
        const roster = new Map(champions.map(champ => [champ.key, champ]))
        if (value.kind === 'build') {
            const itemKeys = new Set(items.map(item => item.key))
            if (!roster.has(key) || value.keys.length > 12 || value.keys.some(item => !itemKeys.has(item))) throw new ConvexError('Invalid champion or equipment.')
        } else {
            if (value.keys.some(champion => !roster.has(champion))) throw new ConvexError('Invalid champion selection.')
            if (value.kind === 'comp') {
                if (!/^[-\w]{1,120}$/.test(key) || !Number.isInteger(value.level) || value.level < 1 || value.level > 10 || !value.keys.length ||
                    value.keys.reduce((slots, champion) => slots + getChampionSlotCost(roster.get(champion)), 0) > value.level) {
                    throw new ConvexError('Invalid level or team exceeds its slots.')
                }
            } else if (setKey !== 'TFTSet19' || !/^group-(?:[1-9]|[1-3][0-9]|40)$/.test(key) || value.hidden ||
                value.keys.length < 5 || value.keys.length > 6 || value.keys.some(champion => roster.get(champion)?.traits?.some(trait => trait.id === COLLAB_TRAIT_ID))) {
                throw new ConvexError('A Collab group needs 5–6 distinct guest champions.')
            }
            if (value.kind === 'collab') {
                const signature = [...value.keys].sort().join(',')
                const copies = await listContent(db, 'collab', setKey)
                if ([...entries, ...copies].some(entry => entry.key !== key && [...entry.keys].sort().join(',') === signature)) {
                    throw new ConvexError('This Collab group already exists.')
                }
            }
        }
        const updated = { value: { ...value, title, notes }, updatedAt: Date.now() }
        if (previous) await db.patch('contentOverrides', previous._id, updated)
        else await db.insert('contentOverrides', { setKey, kind, key, ...updated })
        return null
    },
})
