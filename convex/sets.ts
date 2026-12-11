import { v } from 'convex/values'
import { findActiveSet } from './activeSet'
import { internalMutation, query } from './_generated/server'
import type { DatabaseWriter } from './_generated/server'

/** The set the app reads, or null if none is configured yet. */
export const getActive = query({
  args: {},
  handler: async (ctx) => findActiveSet(ctx.db),
})

async function activate(db: DatabaseWriter, setKey: string) {
  const target = await db
    .query('sets')
    .withIndex('by_setKey', (q) => q.eq('setKey', setKey))
    .unique()
  if (!target) throw new Error(`Unknown set ${setKey}: seed it first`)
  const active = await db
    .query('sets')
    .withIndex('by_status', (q) => q.eq('status', 'active'))
    .collect()
  for (const s of active) {
    if (s._id !== target._id) await db.patch('sets', s._id, { status: 'archived' })
  }
  await db.patch('sets', target._id, { status: 'active' })
}

/** Switch the app to another seeded set (no deploy needed). The previous active set is archived, not deleted. */
export const setActive = internalMutation({
  args: { setKey: v.string() },
  handler: async ({ db }, { setKey }) => activate(db, setKey),
})

/**
 * One-time per deployment: create a `sets` row for every set that already has champions, then activate one.
 * Idempotent; existing rows are left as they are.
 */
export const backfill = internalMutation({
  args: { activeSetKey: v.string() },
  returns: v.object({ created: v.array(v.string()) }),
  handler: async ({ db }, { activeSetKey }) => {
    const champions = await db.query('champions').collect()
    const setKeys = [...new Set(champions.map((c) => c.setKey).filter((k): k is string => !!k))].sort()
    const created: Array<string> = []
    for (const setKey of setKeys) {
      const existing = await db
        .query('sets')
        .withIndex('by_setKey', (q) => q.eq('setKey', setKey))
        .unique()
      if (existing) continue
      await db.insert('sets', {
        setKey,
        status: 'archived',
        dataLevel: 'full',
        source: 'backfilled from existing rows',
      })
      created.push(setKey)
    }
    await activate(db, activeSetKey)
    return { created }
  },
})
