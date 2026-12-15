import { getChampionSlotCost, getChampionTraitAmount, getEmblemTraitAmount, getTraitLadderDefaultStar } from './gameRules.ts'
import type { ChampionStar } from './gameRules.ts'
import { set19HighCostUnitPenalty } from './optimizerSetBonuses.ts'

export type LadderChampion = {
  key: string
  cost: number
  star?: ChampionStar
  traits?: ReadonlyArray<{ id: string; amount?: number }>
  unlock?: { level?: number; conditions: ReadonlyArray<string> }
}
export type LadderTrait = { key: string; name: string; minimum: number; breakpoints?: ReadonlyArray<number> }
export type LadderStage = {
  level: number
  units: Array<string>
  added: Array<string>
  removed: Array<string>
  activeTraits: Array<{ key: string; name: string; count: number; breakpoint: number }>
  gainedTraits: Array<string>
  lostTraits: Array<string>
  emblemHolder: string | null
}
export type LadderPlan = { stages: Array<LadderStage> }

type State = {
  mask: bigint
  members: Array<Unit>
  counts: Uint8Array
  gold: number
  penalty: number
  anchorCount: number
  emblemHolder: string | null
  emblemAmount: number
  active: number
  progress: number
}
type Unit = {
  key: string; bit: bigint; cost: number; slots: number; minLevel: number
  unlock?: LadderChampion['unlock']
  traits: Array<[number, number]>; emblemAmount: number; anchor: boolean
}

const WIDTH = 80
const PLAN_LIMIT = 4
// A realistic plan doesn't depend on finding an ordinary 4-cost at the first 2% shop odds.
const MIN_PLANNED_SHOP_LEVEL = [0, 2, 3, 4, 7, 7, 7, 7]
const POINTS_PER_TRAIT = 7

function compareObjective(a: State, b: State) {
  return POINTS_PER_TRAIT * (b.active - a.active) + b.penalty - a.penalty ||
    b.active - a.active || b.anchorCount - a.anchorCount
}

export function planTraitLadder(
  champions: ReadonlyArray<LadderChampion>, traits: ReadonlyArray<LadderTrait>, emblemTrait: string,
  wanted: ReadonlySet<string>, startLevel: number, finalLevel: number,
): Array<LadderPlan> {
  const traitIndex = new Map(traits.map((trait, index) => [trait.key, index]))
  const emblemIndex = traitIndex.get(emblemTrait)
  if (emblemIndex === undefined) return []
  const emblemMinimum = traits[emblemIndex].minimum
  const units: Array<Unit> = champions.slice().sort((a, b) => a.key.localeCompare(b.key)).map((champion, i) => {
    const star = champion.star ?? getTraitLadderDefaultStar(champion)
    return {
      key: champion.key,
      bit: 1n << BigInt(i),
      cost: champion.cost,
      slots: getChampionSlotCost(champion),
      unlock: champion.unlock,
      minLevel: champion.unlock?.conditions.length ? champion.unlock.level ?? 4
        : Math.max(MIN_PLANNED_SHOP_LEVEL[champion.cost], champion.unlock?.level ?? 0),
      traits: (champion.traits ?? []).flatMap(trait => {
        const index = traitIndex.get(trait.id)
        return index === undefined ? [] : [[index, getChampionTraitAmount(champion, trait, star)] as [number, number]]
      }),
      emblemAmount: champion.traits?.some(trait => trait.id === emblemTrait) ? 0 : getEmblemTraitAmount(emblemTrait, star),
      anchor: wanted.has(champion.key),
    }
  })
  const anchors = units.filter(unit => unit.anchor)
  if (anchors.length !== wanted.size || anchors.some(unit => unit.minLevel > finalLevel) ||
      anchors.reduce((sum, unit) => sum + unit.slots, 0) > finalLevel) return []

  function extend(board: State, unit: Unit, penalty: number): State {
    const counts = board.counts.slice()
    let active = board.active
    let progress = board.progress
    const countTrait = (index: number, amount: number, minimum: number) => {
      const before = counts[index]
      if (before < minimum) {
        const after = before + amount
        if (after >= minimum) active++
        progress += (Math.min(after, minimum) - before) / minimum
      }
      counts[index] += amount
    }
    for (const [index, amount] of unit.traits) countTrait(index, amount, traits[index].minimum)
    let { emblemHolder, emblemAmount } = board
    if (unit.emblemAmount > emblemAmount) {
      countTrait(emblemIndex!, unit.emblemAmount - emblemAmount, emblemMinimum)
      emblemHolder = unit.key
      emblemAmount = unit.emblemAmount
    }
    return {
      mask: board.mask | unit.bit, members: [...board.members, unit], counts,
      gold: board.gold + unit.cost, penalty: board.penalty + penalty,
      anchorCount: board.anchorCount + Number(unit.anchor), emblemHolder, emblemAmount, active, progress,
    }
  }

  function candidates(level: number): Array<State> {
    const pool = units.filter(unit => unit.minLevel <= level)
    const penalties = new Map(pool.map(unit => [unit, set19HighCostUnitPenalty(unit, level)]))
    const availableAnchors = anchors.filter(unit => unit.minLevel <= level)
    let usedSlots = availableAnchors.reduce((sum, unit) => sum + unit.slots, 0)
    let initial: State = { mask: 0n, members: [], counts: new Uint8Array(traits.length), gold: 0, penalty: 0, anchorCount: 0, emblemHolder: null, emblemAmount: 0, active: 0, progress: 0 }
    if (usedSlots <= level) for (const unit of availableAnchors) initial = extend(initial, unit, penalties.get(unit)!)
    else usedSlots = 0
    const buckets = Array.from({ length: level + 1 }, () => new Map<bigint, State>())
    buckets[usedSlots].set(initial.mask, initial)
    let best: Array<State> = []

    for (let slots = usedSlots; slots <= level; slots++) {
      const states = [...buckets[slots].values()]
      if (!states.length) continue
      const complete = slots === level
      states.sort((a, b) => compareObjective(a, b) ||
        (complete ? a.gold - b.gold : b.progress - a.progress || a.gold - b.gold))
      states.length = Math.min(states.length, WIDTH)
      if (complete) return states
      if (!best.length || compareObjective(states[0], best[0]) <= 0) best = states
      for (const state of states) for (const unit of pool) {
        const nextSlots = slots + unit.slots
        if (nextSlots > level || (state.mask & unit.bit) !== 0n) continue
        const mask = state.mask | unit.bit
        const next = buckets[nextSlots]
        if (!next.has(mask)) next.set(mask, extend(state, unit, penalties.get(unit)!))
      }
      buckets[slots].clear()
    }
    return best
  }

  // Each level is searched independently: a temporary unit need not survive into the next board.
  const layers = Array.from({ length: finalLevel - startLevel + 1 }, (_, offset) => {
    const boards = candidates(startLevel + offset)
    return boards.filter(board => compareObjective(board, boards[0]) === 0)
  })
  if (layers.some(layer => !layer.length)) return []

  function changes(from: State, to: State) {
    let kept = 0
    for (const unit of to.members) if ((from.mask & unit.bit) !== 0n) kept++
    return from.members.length + to.members.length - 2 * kept
  }

  // Trellis: among equally ranked boards at each level, minimize total swaps.
  const paths = layers.map(layer => layer.map(board => ({ swaps: 0, gold: board.gold, previous: -1 })))
  for (let i = 1; i < layers.length; i++) {
    for (const [j, board] of layers[i].entries()) {
      const path = paths[i][j]
      path.swaps = Infinity
      for (const [k, prior] of layers[i - 1].entries()) {
        const previous = paths[i - 1][k]
        const swaps = previous.swaps + changes(prior, board)
        const gold = previous.gold + board.gold
        if (swaps < path.swaps || (swaps === path.swaps && gold < path.gold)) {
          path.swaps = swaps
          path.gold = gold
          path.previous = k
        }
      }
    }
  }

  const last = layers.length - 1
  const ranked = paths[last].map((path, index) => ({ ...path, index }))
    .sort((a, b) => a.swaps - b.swaps || a.gold - b.gold)
  const chosen: Array<number> = []
  for (const { index } of ranked) {
    if (chosen.every(other => changes(layers[last][other], layers[last][index]) >= 4)) chosen.push(index)
    if (chosen.length === PLAN_LIMIT) break
  }
  for (const { index } of ranked) {
    if (chosen.length === PLAN_LIMIT) break
    if (!chosen.includes(index)) chosen.push(index)
  }

  return chosen.map(finalIndex => {
    const boards: Array<State> = []
    let index = finalIndex
    for (let i = last; i >= 0; i--) {
      boards[i] = layers[i][index]
      index = paths[i][index].previous
    }
    return { stages: boards.map((board, i) => {
      const previous = i > 0 ? boards[i - 1] : undefined
      // Keep the old holder only if it still gives the strongest contribution.
      const keptHolder = board.members.find(unit => unit.key === previous?.emblemHolder && unit.emblemAmount === board.emblemAmount)
      if (keptHolder) board = { ...board, emblemHolder: keptHolder.key }
      boards[i] = board
      const activeTraits = traits.filter((trait, j) => board.counts[j] >= trait.minimum)
      return {
        level: startLevel + i,
        units: board.members.map(unit => unit.key),
        added: board.members.filter(unit => !previous || !(previous.mask & unit.bit)).map(unit => unit.key),
        removed: previous?.members.filter(unit => !(board.mask & unit.bit)).map(unit => unit.key) ?? [],
        activeTraits: activeTraits.map(trait => {
          const count = board.counts[traitIndex.get(trait.key)!]
          let breakpoint = trait.minimum
          for (const minimum of trait.breakpoints ?? []) if (count >= minimum && minimum > breakpoint) breakpoint = minimum
          return { key: trait.key, name: trait.name, count, breakpoint }
        }),
        gainedTraits: activeTraits.filter(trait => !previous || previous.counts[traitIndex.get(trait.key)!] < trait.minimum).map(trait => trait.name),
        lostTraits: previous ? traits.filter((trait, j) => previous.counts[j] >= trait.minimum && board.counts[j] < trait.minimum).map(trait => trait.name) : [],
        emblemHolder: board.emblemHolder,
      }
    }) }
  })
}
