import { internal } from './_generated/api'
import type { Doc } from './_generated/dataModel'
import type { ActionCtx, DatabaseReader } from './_generated/server'

/** The row of the active set, or null when none is configured. Throws if the invariant "at most one" is broken. */
export async function findActiveSet(db: DatabaseReader): Promise<Doc<'sets'> | null> {
  const active = await db
    .query('sets')
    .withIndex('by_status', (q) => q.eq('status', 'active'))
    .collect()
  if (active.length > 1) {
    throw new Error(`Expected one active set, found ${active.length}: ${active.map((s) => s.setKey).join(', ')}`)
  }
  return active[0] ?? null
}

export async function requireActiveSet(db: DatabaseReader): Promise<Doc<'sets'>> {
  const active = await findActiveSet(db)
  if (!active) {
    throw new Error(
      'No active set. Seed one, then run `npx convex run sets:backfill \'{"activeSetKey":"TFTSetNN"}\'` ' +
        'or `npx convex run sets:setActive \'{"setKey":"TFTSetNN"}\'`.',
    )
  }
  return active
}

/** An explicit set key wins; otherwise the active set's key. */
export async function resolveSetKey(db: DatabaseReader, setKey?: string): Promise<string> {
  return setKey ?? (await requireActiveSet(db)).setKey
}

/** Result of `internal.queries.getActiveSetData`: the active set's rows read in one transaction. */
export type ActiveSetData = {
  setKey: string
  champions: Array<Doc<'champions'>>
  traits: Array<Doc<'traits'>>
  items: Array<Doc<'items'>>
}

/**
 * The active set's rows for an action, in one transaction. The explicit return type is deliberate: it keeps an
 * action's inferred type from depending on `internal`'s type, which TypeScript reports as a circularity.
 */
export async function loadActiveSetData(
  ctx: ActionCtx,
  include: Array<'champions' | 'traits' | 'items'>,
): Promise<ActiveSetData> {
  return await ctx.runQuery(internal.queries.getActiveSetData, { include })
}
