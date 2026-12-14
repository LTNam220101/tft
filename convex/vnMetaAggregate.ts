import type { MetaBoard, MetaCohort, MetaMatch, MetaRow, MetaSnapshot } from './vnMetaModel'

const DAY_MS = 86_400_000
const WINDOWS = ['24h', '7d'] as const
const COHORTS = ['all', 'iron-silver', 'gold-platinum', 'emerald-plus'] as const satisfies ReadonlyArray<MetaCohort>
const COMP_LIMIT = 40
const CATALOG_LIMIT = 100

type LineupStats = { units: Array<string>; count: number; placementSum: number }
type CompStats = MetaRow & { traitIds: Array<string>; lineups: Map<string, LineupStats> }

type Bucket = {
  matches: number
  boards: number
  oldestGameAt: number | null
  newestGameAt: number | null
  comps: Map<string, CompStats>
  units: Map<string, MetaRow>
  traits: Map<string, MetaRow>
  items: Map<string, MetaRow>
}

function makeBucket(): Bucket {
  return {
    matches: 0,
    boards: 0,
    oldestGameAt: null,
    newestGameAt: null,
    comps: new Map(),
    units: new Map(),
    traits: new Map(),
    items: new Map(),
  }
}

const key = (id: string) => id.trim().toLowerCase()
const byId = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0

function newRow(id: string): MetaRow {
  return { id, games: 0, top4: 0, wins: 0, placementSum: 0 }
}

function countPlacement(row: MetaRow, placement: number) {
  row.games++
  if (placement <= 4) row.top4++
  if (placement === 1) row.wins++
  row.placementSum += placement
}

function addUsage(rows: Map<string, MetaRow>, ids: ReadonlySet<string>, placement: number) {
  for (const id of ids) {
    let row = rows.get(id)
    if (!row) {
      row = newRow(id)
      rows.set(id, row)
    }
    countPlacement(row, placement)
  }
}

type BoardTrait = MetaBoard['traits'][number]

function byContribution(a: BoardTrait, b: BoardTrait): number {
  return b.style - a.style || b.numUnits - a.numUnits || byId(a.id, b.id)
}

function observeBoard(board: MetaBoard, traitExclusions?: ReadonlySet<string>) {
  const units = new Set<string>()
  const lineup = new Array<string>()
  const items = new Set<string>()
  let equippedUnit = ''
  let equippedSlots = 1
  for (const unit of board.units) {
    const id = key(unit.id)
    if (!id) continue
    units.add(id)
    lineup.push(id)
    let slots = 0
    for (const item of unit.items) {
      const itemId = key(item)
      if (!itemId) continue
      items.add(itemId)
      slots++ // Copies of an item occupy separate slots but only count once for item usage.
    }
    if (slots > equippedSlots || (slots === equippedSlots && id < equippedUnit)) {
      equippedUnit = id
      equippedSlots = slots
    }
  }
  if (units.size === 0) return null

  const traits = new Set<string>()
  let primary: BoardTrait | undefined
  let secondary: BoardTrait | undefined
  for (const trait of board.traits) {
    const id = key(trait.id)
    if (!id || !(trait.style > 0)) continue
    traits.add(id)
    if (!(trait.numUnits >= 2) || traitExclusions?.has(id)) continue
    const candidate = { id, style: trait.style, numUnits: trait.numUnits }
    if (!primary || byContribution(candidate, primary) < 0) {
      // A stronger duplicate updates the breakpoint without taking a second slot.
      if (primary?.id !== id) secondary = primary
      primary = candidate
    } else if (primary.id !== id && (!secondary || byContribution(candidate, secondary) < 0)) {
      secondary = candidate
    }
  }

  // Use a second meaningful breakpoint rather than splitting the same vertical by item holder.
  // A bronze splash isn't enough to name a secondary; fall back to a unit holding at least two items.
  let comp: { id: string; traitIds: Array<string> } | null = null
  if (primary) {
    if (secondary && secondary.style >= 2) {
      const traitIds = [primary.id, secondary.id].sort(byId)
      comp = { id: traitIds.join('+'), traitIds }
    } else if (equippedUnit) {
      comp = { id: `${primary.id}:${equippedUnit}`, traitIds: [primary.id] }
    }
  }
  return { units, items, traits, comp, lineup }
}

function topRows<T extends MetaRow>(rows: Map<string, T>, limit: number): Array<T> {
  const ranked = Array.from(rows.values()).sort((a, b) => b.games - a.games || byId(a.id, b.id))
  if (ranked.length > limit) ranked.length = limit
  return ranked
}

function representativeLineup(lineups: ReadonlyMap<string, LineupStats>): Array<string> | undefined {
  let best: LineupStats | undefined
  let bestId = ''
  for (const [id, candidate] of lineups) {
    // Prefer the most observed exact board, then a larger, better-placing example.
    const order = best && (best.count - candidate.count ||
      best.units.length - candidate.units.length ||
      candidate.placementSum - best.placementSum ||
      byId(id, bestId))
    if (order === undefined || order < 0) {
      best = candidate
      bestId = id
    }
  }
  return best?.units
}

export function buildMetaSnapshots(
  matches: ReadonlyArray<MetaMatch>,
  setKey: string,
  generatedAt: number,
  traitExclusions?: ReadonlySet<string>,
): Array<MetaSnapshot> {
  const weekStart = generatedAt - 7 * DAY_MS
  const dayStart = generatedAt - DAY_MS
  const activeSet = key(setKey)
  const exclusions = traitExclusions && new Set(Array.from(traitExclusions, key))
  const uniqueMatches = new Map<string, MetaMatch>()
  for (const match of matches) {
    if (!(match.gameDateTime >= weekStart && match.gameDateTime <= generatedAt) || key(match.setKey) !== activeSet) continue
    const id = key(match.id)
    if (!id) continue
    const existing = uniqueMatches.get(id)
    if (!existing) {
      uniqueMatches.set(id, match)
    } else {
      // The game detail is identical across ladder cohorts; union where it was discovered.
      const missing = match.cohorts.filter(cohort => !existing.cohorts.includes(cohort))
      if (missing.length) uniqueMatches.set(id, { ...existing, cohorts: existing.cohorts.concat(missing) })
    }
  }

  const buckets = WINDOWS.map(() => COHORTS.map(makeBucket))
  for (const match of uniqueMatches.values()) {
    const firstWindow = match.gameDateTime >= dayStart ? 0 : 1
    const targets: Array<Bucket> = []
    for (let w = firstWindow; w < WINDOWS.length; w++) {
      for (let c = 0; c < COHORTS.length; c++) {
        const cohort = COHORTS[c]
        if (cohort === 'all' || match.cohorts.includes(cohort)) targets.push(buckets[w][c])
      }
    }

    let usedPlacements = 0
    for (const board of match.boards) {
      const { placement } = board
      if (!Number.isInteger(placement) || placement < 1 || placement > 8) continue
      const placementBit = 1 << placement
      if (usedPlacements & placementBit) continue
      const observation = observeBoard(board, exclusions)
      if (!observation) continue
      usedPlacements |= placementBit
      const { comp, lineup } = observation
      const lineupId = comp ? JSON.stringify(lineup.sort(byId)) : ''

      for (const bucket of targets) {
        bucket.boards++
        addUsage(bucket.units, observation.units, placement)
        addUsage(bucket.traits, observation.traits, placement)
        addUsage(bucket.items, observation.items, placement)
        if (!comp) continue
        let row = bucket.comps.get(comp.id)
        if (!row) {
          row = { ...newRow(comp.id), traitIds: comp.traitIds, lineups: new Map() }
          bucket.comps.set(comp.id, row)
        }
        countPlacement(row, placement)
        const observedLineup = row.lineups.get(lineupId)
        if (observedLineup) {
          observedLineup.count++
          observedLineup.placementSum += placement
        } else {
          row.lineups.set(lineupId, { units: lineup, count: 1, placementSum: placement })
        }
      }
    }

    if (!usedPlacements) continue
    for (const bucket of targets) {
      bucket.matches++
      const time = match.gameDateTime
      if (bucket.oldestGameAt === null || time < bucket.oldestGameAt) bucket.oldestGameAt = time
      if (bucket.newestGameAt === null || time > bucket.newestGameAt) bucket.newestGameAt = time
    }
  }

  return WINDOWS.flatMap((window, w) => COHORTS.map((cohort, c): MetaSnapshot => {
    const { comps, units, traits, items, ...sample } = buckets[w][c]
    return {
      setKey,
      window,
      cohort,
      generatedAt,
      ...sample,
      comps: topRows(comps, COMP_LIMIT).map(({ lineups, ...row }) => ({ ...row, lineup: representativeLineup(lineups) })),
      units: topRows(units, CATALOG_LIMIT),
      traits: topRows(traits, CATALOG_LIMIT),
      items: topRows(items, CATALOG_LIMIT),
    }
  }))
}
