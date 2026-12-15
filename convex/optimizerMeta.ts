import { getChampionSlotCost } from './gameRules.ts'
import type { MetaSnapshot } from './vnMetaModel'

const MIN_MATCHES = 25
const MIN_ARCHETYPE_BOARDS = 20
const DAY_MS = 86_400_000
const LOBBY_MEAN_PLACEMENT = 4.5
const PRIOR_BOARDS = 40
const MAX_POINTS = 8
const MIN_SIMILARITY = 0.75

type Champion = { key?: string }
type Trait = { key?: string; effects?: ReadonlyArray<{ min_units: number }> }
export type OptimizerMetaPrior = {
  seedLineups: ReadonlyArray<ReadonlyArray<string>>
  score(keys: ReadonlySet<string>, counts: Readonly<Record<string, number>>):
    { points: number; id: string; games: number; similarity: number } | null
}
type Archetype = {
  id: string
  games: number
  lineup: ReadonlyArray<string>
  core: ReadonlyArray<{ key: string; minimum: number }>
  carry?: string
  points: number
}

export function createOptimizerMetaPrior(
  snapshot: Pick<MetaSnapshot, 'setKey' | 'window' | 'cohort' | 'generatedAt' | 'newestGameAt' | 'matches' | 'comps'> | null,
  setKey: string,
  slots: number,
  roster: ReadonlyArray<Champion>,
  traits: ReadonlyArray<Trait>,
  now: number,
): OptimizerMetaPrior | null {
  if (!snapshot || snapshot.setKey !== setKey || snapshot.window !== '24h' || snapshot.cohort !== 'all' ||
      snapshot.matches < MIN_MATCHES || snapshot.generatedAt <= now - DAY_MS ||
      snapshot.newestGameAt === null || snapshot.newestGameAt <= now - DAY_MS) return null

  const rosterByKey = new Map(roster.flatMap(c => c.key ? [[c.key.toLowerCase(), c.key] as const] : []))
  const traitByKey = new Map(traits.flatMap(t => t.key && t.effects?.[0]
    ? [[t.key.toLowerCase(), { key: t.key, minimum: t.effects[0].min_units }] as const]
    : []))
  const archetypes: Array<Archetype> = []
  for (const row of snapshot.comps) {
    if (!row.lineup?.length || !row.traitIds?.length || row.games < MIN_ARCHETYPE_BOARDS) continue
    const lineup = row.lineup.flatMap(id => rosterByKey.get(id.toLowerCase()) ?? [])
    if (lineup.length !== row.lineup.length || new Set(lineup).size !== lineup.length ||
        lineup.reduce((sum, key) => sum + getChampionSlotCost({ key }), 0) !== slots) continue
    const core = row.traitIds.flatMap(id => traitByKey.get(id.toLowerCase()) ?? [])
    if (core.length !== row.traitIds.length) continue
    // `trait:unit` archetypes in the collector name their item holder. Never score them without that unit.
    const carryId = row.id.split(':')[1]
    const carry = carryId ? rosterByKey.get(carryId.toLowerCase()) : undefined
    if (carryId && (!carry || !lineup.includes(carry))) continue
    // Regress toward the lobby baseline. Play rate only increases confidence; it adds no score by itself.
    const edge = (LOBBY_MEAN_PLACEMENT * row.games - row.placementSum) / (PRIOR_BOARDS + row.games)
    const points = Math.max(-MAX_POINTS, Math.min(MAX_POINTS, 8 * edge))
    archetypes.push({ id: row.id, games: row.games, lineup, core, carry, points })
  }
  if (!archetypes.length) return null

  return {
    seedLineups: archetypes.filter(row => row.points > 0).map(row => row.lineup),
    score(keys: ReadonlySet<string>, counts: Readonly<Record<string, number>>) {
      let best: Archetype | undefined
      let bestSimilarity = 0
      for (const row of archetypes) {
        if ((row.carry && !keys.has(row.carry)) || row.core.some(t => (counts[t.key] ?? 0) < t.minimum)) continue
        let overlap = 0
        for (const key of row.lineup) if (keys.has(key)) overlap++
        const similarity = overlap / Math.max(row.lineup.length, keys.size)
        if (similarity < MIN_SIMILARITY) continue
        // Match on roster, not on whichever group performed best. Use sample size only to break ties.
        if (!best || similarity > bestSimilarity || similarity === bestSimilarity &&
            (row.games > best.games || row.games === best.games && row.id < best.id)) {
          best = row
          bestSimilarity = similarity
        }
      }
      if (!best) return null
      const points = Math.round(best.points * bestSimilarity ** 2 * 10) / 10
      return { points, id: best.id, games: best.games, similarity: bestSimilarity }
    },
  }
}
