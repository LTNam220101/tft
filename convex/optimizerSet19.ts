import { getEmblemTraitAmount } from './gameRules.ts'
import type { EmblemPriority } from './gameRules.ts'
import type { ScoreLine } from './optimizerSetBonuses.ts'

type TraitCounts = Readonly<Record<string, number>>
type Champion = { key?: string; traits?: ReadonlyArray<{ id: string }> }
type Trait = { name?: string; unique?: boolean; effects?: ReadonlyArray<{ min_units: number }> }

const MAX_EMBLEMS_PER_CHAMPION = 3

/** Fit emblems to actual holders, including one copy per trait per unit. */
export function fitSet19Emblems(
  nativeCounts: TraitCounts,
  emblems: ReadonlyArray<[string, number]>,
  champions: ReadonlyArray<Champion>,
  stars: TraitCounts,
  priorities?: ReadonlyMap<string, EmblemPriority>,
) {
  const team = champions.slice().sort((a, b) => (a.key ?? '').localeCompare(b.key ?? ''))
  const counts = { ...nativeCounts }
  const fitted: Record<string, number> = {}
  const holders = team.map(() => new Set<number>())
  const groups = emblems.map(([trait, copies]) => ({
    trait, copies,
    eligible: team.flatMap((champ, i) => champ.traits?.some(t => t.id === trait) ? [] : [i]),
  })).sort((a, b) => (priorities?.get(b.trait) ?? 1) - (priorities?.get(a.trait) ?? 1) ||
    a.eligible.length - b.eligible.length || a.trait.localeCompare(b.trait))

  for (const group of groups) {
    if (group.trait === 'DA_KDA19') group.eligible.sort((a, b) => (stars[team[b].key ?? ''] ?? 1) - (stars[team[a].key ?? ''] ?? 1))
  }

  // Residual path: try a free slot first, otherwise move an already assigned emblem.
  function assign(group: number, visited: Set<number>): boolean {
    if (visited.has(group)) return false
    visited.add(group)
    for (const i of groups[group].eligible) {
      const current = holders[i]
      if (!current.has(group) && current.size < MAX_EMBLEMS_PER_CHAMPION) {
        current.add(group)
        return true
      }
    }
    for (const i of groups[group].eligible) {
      const current = holders[i]
      if (current.has(group)) continue
      for (const occupied of current) {
        if (!assign(occupied, visited)) continue
        current.delete(occupied)
        current.add(group)
        return true
      }
    }
    return false
  }

  for (const [group, { trait, copies, eligible }] of groups.entries()) {
    let used = 0
    while (used < Math.min(copies, eligible.length) && assign(group, new Set())) used++
    fitted[trait] = used
  }
  for (const [i, assigned] of holders.entries()) {
    for (const group of assigned) {
      const { trait } = groups[group]
      counts[trait] = (counts[trait] ?? 0) + getEmblemTraitAmount(trait, stars[team[i].key ?? ''] ?? 1)
    }
  }
  return { counts, fitted }
}

export function scoreSet19Traits(
  counts: TraitCounts,
  traits: ReadonlyMap<string, Trait>,
  mode: 'wide' | 'deep',
  emblems: ReadonlyArray<[string, number]>,
  fitted: TraitCounts | undefined,
  remainingSlots: number,
  lines?: Array<ScoreLine>,
) {
  let score = 0
  const wide = mode === 'wide'
  for (const trait in counts) {
    const count = counts[trait]
    const def = traits.get(trait)
    if (!def?.effects?.length) continue
    let tier = 0
    for (const effect of def.effects) {
      if (count < effect.min_units) break
      tier++
    }
    const milestone = tier === 0 ? 0 : def.effects[tier - 1].min_units
    if (tier > 0) {
      // Wide rewards the first breakpoint; Deep rewards repeated investment in the same trait.
      const first = def.effects[0].min_units
      const points = def.unique ? 1 : wide
        ? 7 + 4 * (tier - 1)
        : 3 + first + 6 * (tier - 1) + 2 * (milestone - first)
      score += points
      if (lines) lines.push({ label: `${def.name ?? trait} ${def.unique ? '(unique)' : milestone}${fitted?.[trait] ? ' (emblem)' : ''}`, points })
    }

    // Look ahead only when building the beam. Unfinished traits are not worth points on a final board.
    if (remainingSlots > 0 && !def.unique && tier < def.effects.length && count > milestone) {
      const next = def.effects[tier].min_units
      if (next - count <= remainingSlots * (trait === 'DA_KDA19' ? 3 : 1)) {
        score += (wide ? 3 : 4) * (count - milestone) / (next - milestone)
      }
    }
  }
  if (remainingSlots === 0) {
    for (const [trait, requested] of emblems) {
      const missing = requested - (fitted?.[trait] ?? 0)
      const def = traits.get(trait)
      const first = def?.effects?.[0]?.min_units
      const name = def?.name ?? trait
      if (missing) {
        const points = -5 * missing
        score += points
        if (lines) lines.push({ label: `${name}: ${missing} unassigned emblem(s)`, points })
      }
      if ((fitted?.[trait] ?? 0) > 0 && first !== undefined && (counts[trait] ?? 0) < first) {
        score -= 6
        if (lines) lines.push({ label: `${name} emblem did not activate its trait`, points: -6 })
      }
    }
  }
  return score
}

type RankedBoard = { usedKeys: ReadonlySet<string> }

/** Keep high-scoring boards, then use the reserved slots for other cores rather than one-unit variants. */
export function keepDiverseBoards<T extends RankedBoard>(ranked: Array<T>, width: number, guaranteed: number, maxSharedReplacements = 1): Array<T> {
  if (ranked.length <= width) return ranked
  const selected = ranked.slice(0, guaranteed)
  const deferred: Array<T> = []
  for (let i = guaranteed; i < ranked.length && selected.length < width; i++) {
    const board = ranked[i]
    const near = selected.some(other => {
      const threshold = Math.min(board.usedKeys.size, other.usedKeys.size) - maxSharedReplacements
      if (threshold < 2) return false
      let overlap = 0
      for (const key of board.usedKeys) {
        if (other.usedKeys.has(key) && ++overlap >= threshold) return true
      }
      return false
    })
    if (near) deferred.push(board)
    else selected.push(board)
  }
  for (const board of deferred) {
    if (selected.length === width) break
    selected.push(board)
  }
  return selected
}
