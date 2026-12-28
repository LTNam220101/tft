import { unzlibSync, zlibSync } from 'fflate'
import type { Infer } from 'convex/values'
import type { MetaBoard, MetaCohort, MetaMatch, MetaRow, MetaSnapshot, SampleCohort, metaVisibility } from './vnMetaModel'

const DAY_MS = 86_400_000
const WINDOWS = ['24h', '7d'] as const
const COHORTS = ['all', 'iron-silver', 'gold-platinum', 'emerald-plus'] as const satisfies ReadonlyArray<MetaCohort>
const COMP_LIMIT = 40
const CATALOG_LIMIT = 100
const ROLLUP_FORMAT = 1
const ROLLUP_PART_BYTES = 512 * 1024

type LineupStats = { units: Array<string>; count: number; placementSum: number }
type CompStats = MetaRow & { traitIds: Array<string>; lineups: Map<string, LineupStats> }

type Bucket = {
  boards: number
  comps: Map<string, CompStats>
  units: Map<string, MetaRow>
  traits: Map<string, MetaRow>
  items: Map<string, MetaRow>
}

function makeBucket(): Bucket {
  return { boards: 0, comps: new Map(), units: new Map(), traits: new Map(), items: new Map() }
}

const key = (id: string) => id.trim().toLowerCase()
const byId = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0

function newRow(id: string): MetaRow {
  return { id, games: 0, top4: 0, wins: 0, placementSum: 0 }
}

type Delta = 1 | -1

function countPlacement(row: MetaRow, placement: number, delta: Delta) {
  row.games += delta
  if (placement <= 4) row.top4 += delta
  if (placement === 1) row.wins += delta
  row.placementSum += placement * delta
}

function countUsage(rows: Map<string, MetaRow>, ids: ReadonlyArray<string>, placement: number, delta: Delta) {
  for (const id of ids) {
    const row = rows.get(id) ?? newRow(id)
    countPlacement(row, placement, delta)
    if (row.games) rows.set(id, row)
    else rows.delete(id)
  }
}

type BoardTrait = MetaBoard['traits'][number]
type Observation = {
  placement: number
  units: Array<string>
  items: Array<string>
  traits: Array<string>
  comp: { id: string; traitIds: Array<string>; lineup: Array<string> } | null
}

function byContribution(a: BoardTrait, b: BoardTrait): number {
  return b.style - a.style || b.numUnits - a.numUnits || byId(a.id, b.id)
}

function observeBoard(board: MetaBoard, traitExclusions: ReadonlySet<string>): Observation | null {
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
    if (!(trait.numUnits >= 2) || traitExclusions.has(id)) continue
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
  return {
    placement: board.placement,
    units: [...units],
    items: [...items],
    traits: [...traits],
    comp: comp && { ...comp, lineup: lineup.sort(byId) },
  }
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

type Sample = { matches: number; oldestGameAt: number | null; newestGameAt: number | null }
type RolledMatch = Pick<MetaMatch, 'id' | 'gameDateTime' | 'cohorts'> & { observations: Array<Observation> }

type MetaRollup = {
  setKey: string
  generatedAt: number
  traitExclusions: Set<string>
  matches: Map<string, RolledMatch>
  buckets: Array<Bucket>
}

// Each bit represents one window/cohort pair. Bounds are inclusive, by game time.
function targets(match: RolledMatch, generatedAt: number): number {
  if (match.gameDateTime < generatedAt - 7 * DAY_MS || match.gameDateTime > generatedAt) return 0
  let mask = 1
  for (let i = 1; i < COHORTS.length; i++) {
    const cohort = COHORTS[i]
    if (cohort !== 'all' && match.cohorts.includes(cohort)) mask |= 1 << i
  }
  return (mask << COHORTS.length) | (match.gameDateTime >= generatedAt - DAY_MS ? mask : 0)
}

function updateBuckets(buckets: Array<Bucket>, mask: number, match: RolledMatch, delta: Delta) {
  if (!mask) return
  for (const { placement, units, items, traits, comp } of match.observations) {
    const lineupId = comp && JSON.stringify(comp.lineup)
    for (let i = 0; i < buckets.length; i++) {
      if (!(mask & (1 << i))) continue
      const bucket = buckets[i]
      bucket.boards += delta
      countUsage(bucket.units, units, placement, delta)
      countUsage(bucket.traits, traits, placement, delta)
      countUsage(bucket.items, items, placement, delta)
      if (!comp || !lineupId) continue
      const row = bucket.comps.get(comp.id) ?? { ...newRow(comp.id), traitIds: comp.traitIds, lineups: new Map<string, LineupStats>() }
      countPlacement(row, placement, delta)
      if (!row.games) {
        bucket.comps.delete(comp.id)
        continue
      }
      bucket.comps.set(comp.id, row)
      const lineup = row.lineups.get(lineupId) ?? { units: comp.lineup, count: 0, placementSum: 0 }
      lineup.count += delta
      lineup.placementSum += placement * delta
      if (lineup.count) row.lineups.set(lineupId, lineup)
      else row.lineups.delete(lineupId)
    }
  }
}

function newCohorts(match: RolledMatch, candidates: Iterable<SampleCohort>): Array<SampleCohort> {
  return [...candidates].filter(cohort => !match.cohorts.includes(cohort))
}

function addMatches(rollup: MetaRollup, matches: ReadonlyArray<MetaMatch>) {
  const { generatedAt, buckets } = rollup
  const activeSet = key(rollup.setKey)
  for (const { id, setKey, gameDateTime, cohorts, boards } of matches) {
    if (gameDateTime < generatedAt - 7 * DAY_MS || gameDateTime > generatedAt || key(setKey) !== activeSet) continue
    const matchKey = key(id)
    if (!matchKey) continue
    const existing = rollup.matches.get(matchKey)
    if (existing) {
      const before = targets(existing, generatedAt)
      existing.cohorts.push(...newCohorts(existing, cohorts))
      updateBuckets(buckets, targets(existing, generatedAt) & ~before, existing, 1)
      continue
    }

    const observations: Array<Observation> = []
    let usedPlacements = 0
    for (const board of boards) {
      const { placement } = board
      if (!Number.isInteger(placement) || placement < 1 || placement > 8) continue
      const bit = 1 << placement
      if (usedPlacements & bit) continue
      const observation = observeBoard(board, rollup.traitExclusions)
      if (!observation) continue
      usedPlacements |= bit
      observations.push(observation)
    }
    if (!observations.length) continue
    const match = { id, gameDateTime, cohorts: [...new Set(cohorts)], observations }
    rollup.matches.set(matchKey, match)
    updateBuckets(buckets, targets(match, generatedAt), match, 1)
  }
}

export function createMetaRollup(
  matches: ReadonlyArray<MetaMatch>,
  setKey: string,
  generatedAt: number,
  traitExclusions: Iterable<string> = [],
): MetaRollup {
  const rollup: MetaRollup = {
    setKey, generatedAt,
    traitExclusions: new Set(Array.from(traitExclusions, key)),
    matches: new Map(),
    buckets: WINDOWS.flatMap(() => COHORTS.map(makeBucket)),
  }
  addMatches(rollup, matches)
  return rollup
}

export function canReuseMetaRollup(rollup: MetaRollup, setKey: string, traitExclusions: ReadonlyArray<string>): boolean {
  const exclusions = new Set(traitExclusions.map(key))
  return rollup.setKey === setKey && rollup.traitExclusions.size === exclusions.size &&
    [...exclusions].every(id => rollup.traitExclusions.has(id))
}

export function hasMetaMatch(rollup: MetaRollup, id: string): boolean {
  return rollup.matches.has(key(id))
}

export function advanceMetaRollup(
  rollup: MetaRollup,
  generatedAt: number,
  candidates: ReadonlyMap<string, ReadonlySet<SampleCohort>>,
  newMatches: ReadonlyArray<MetaMatch>,
): Array<Pick<MetaMatch, 'id' | 'cohorts'>> {
  const updatedCohorts: Array<Pick<MetaMatch, 'id' | 'cohorts'>> = []
  for (const [id, match] of rollup.matches) {
    const before = targets(match, rollup.generatedAt)
    if (!targets(match, generatedAt)) {
      rollup.matches.delete(id)
      updateBuckets(rollup.buckets, before, match, -1)
      continue
    }
    const discovered = candidates.get(match.id)
    if (discovered) {
      const added = newCohorts(match, discovered)
      if (added.length) {
        match.cohorts.push(...added)
        updatedCohorts.push({ id: match.id, cohorts: match.cohorts })
      }
    }
    const after = targets(match, generatedAt)
    updateBuckets(rollup.buckets, before & ~after, match, -1)
    updateBuckets(rollup.buckets, after & ~before, match, 1)
  }
  rollup.generatedAt = generatedAt
  addMatches(rollup, newMatches)
  return updatedCohorts
}

export function getMetaSnapshots({ setKey, generatedAt, matches, buckets }: MetaRollup): Array<MetaSnapshot> {
  const samples = buckets.map((): Sample => ({ matches: 0, oldestGameAt: null, newestGameAt: null }))
  for (const match of matches.values()) {
    const mask = targets(match, generatedAt)
    const time = match.gameDateTime
    for (let i = 0; i < samples.length; i++) {
      if (!(mask & (1 << i))) continue
      const sample = samples[i]
      sample.matches++
      if (sample.oldestGameAt === null || time < sample.oldestGameAt) sample.oldestGameAt = time
      if (sample.newestGameAt === null || time > sample.newestGameAt) sample.newestGameAt = time
    }
  }

  return WINDOWS.flatMap((window, w) => COHORTS.map((cohort, c): MetaSnapshot => {
    const i = w * COHORTS.length + c
    const { comps, units, traits, items, boards } = buckets[i]
    return {
      setKey, window, cohort, generatedAt, boards, ...samples[i],
      comps: topRows(comps, COMP_LIMIT).map(({ lineups, ...row }) => ({ ...row, lineup: representativeLineup(lineups) })),
      units: topRows(units, CATALOG_LIMIT),
      traits: topRows(traits, CATALOG_LIMIT),
      items: topRows(items, CATALOG_LIMIT),
    }
  }))
}

type Visibility = Infer<typeof metaVisibility>
type SavedObservation =
  [placement: number, items: Array<number>, traits: Array<number>, units: Array<number>] |
  [placement: number, items: Array<number>, traits: Array<number>, lineup: number, comp: number, compTraits: Array<number>]
type SavedRollup = {
  version: number
  visibility: Visibility
  setKey: string
  generatedAt: number
  traitExclusions: Array<string>
  ids: Array<string>
  lineups: Array<Array<number>>
  matches: Array<Omit<RolledMatch, 'observations'> & { observations: Array<SavedObservation> }>
  buckets: Array<{
    boards: number
    comps: Array<Omit<CompStats, 'lineups'> & { lineups: Array<[index: number, count: number, placementSum: number]> }>
    units: Array<MetaRow>
    traits: Array<MetaRow>
    items: Array<MetaRow>
  }>
}

function serializeRollup(rollup: MetaRollup, visibility: Visibility): SavedRollup {
  const ids: Array<string> = []
  const lineups: Array<Array<number>> = []
  const idIndex = new Map<string, number>()
  const lineupIndex = new Map<string, number>()
  function internId(id: string) {
    const index = idIndex.get(id)
    if (index !== undefined) return index
    idIndex.set(id, ids.length)
    return ids.push(id) - 1
  }
  function internLineup(units: Array<string>, id = JSON.stringify(units)) {
    const index = lineupIndex.get(id)
    if (index !== undefined) return index
    lineupIndex.set(id, lineups.length)
    return lineups.push(units.map(internId)) - 1
  }
  return {
    version: ROLLUP_FORMAT, visibility,
    setKey: rollup.setKey, generatedAt: rollup.generatedAt,
    traitExclusions: [...rollup.traitExclusions],
    ids, lineups,
    // Share catalogue IDs and exact lineups between match observations and bucket votes.
    matches: Array.from(rollup.matches.values(), ({ observations, ...match }) => ({
      ...match,
      observations: observations.map(({ placement, items, traits, units, comp }): SavedObservation => {
        const itemIds = items.map(internId)
        const traitIds = traits.map(internId)
        return comp
          ? [placement, itemIds, traitIds, internLineup(comp.lineup), internId(comp.id), comp.traitIds.map(internId)]
          : [placement, itemIds, traitIds, units.map(internId)]
      }),
    })),
    // Keep untruncated counters and all lineup votes so an expired leader can be replaced exactly.
    buckets: rollup.buckets.map(({ boards, comps, units, traits, items }) => ({
      boards,
      comps: Array.from(comps.values(), ({ lineups: votes, ...row }) => ({
        ...row,
        lineups: Array.from(votes, ([id, vote]) => [internLineup(vote.units, id), vote.count, vote.placementSum]),
      })),
      units: [...units.values()], traits: [...traits.values()], items: [...items.values()],
    })),
  }
}

export function packMetaRollup(rollup: MetaRollup, visibility: Visibility): Array<ArrayBuffer> {
  const json = JSON.stringify(serializeRollup(rollup, visibility))
  const compressed = zlibSync(new TextEncoder().encode(json))
  if (compressed.byteLength <= ROLLUP_PART_BYTES && compressed.buffer instanceof ArrayBuffer &&
    compressed.byteLength === compressed.buffer.byteLength) return [compressed.buffer]
  const parts: Array<ArrayBuffer> = []
  for (let i = 0; i < compressed.byteLength; i += ROLLUP_PART_BYTES) {
    const bytes = compressed.subarray(i, i + ROLLUP_PART_BYTES)
    const part = new Uint8Array(bytes.length)
    part.set(bytes)
    parts.push(part.buffer)
  }
  return parts
}

const indexRows = <T extends MetaRow>(rows: Array<T>) => new Map(rows.map(row => [row.id, row]))

export function unpackMetaRollup(parts: ReadonlyArray<ArrayBuffer>, visibility: Visibility): MetaRollup | null {
  if (!parts.length) return null
  const bytes = parts.length === 1 ? new Uint8Array(parts[0]) :
    new Uint8Array(parts.reduce((length, part) => length + part.byteLength, 0))
  if (parts.length > 1) {
    let offset = 0
    for (const part of parts) {
      bytes.set(new Uint8Array(part), offset)
      offset += part.byteLength
    }
  }
  const saved = JSON.parse(new TextDecoder().decode(unzlibSync(bytes))) as SavedRollup
  if (saved.version !== ROLLUP_FORMAT || saved.visibility !== visibility) return null
  const getId = (index: number) => saved.ids[index]
  const lineups = saved.lineups.map(indexes => {
    const lineup = indexes.map(getId)
    return { id: JSON.stringify(lineup), lineup, units: [...new Set(lineup)] }
  })
  return {
    setKey: saved.setKey,
    generatedAt: saved.generatedAt,
    traitExclusions: new Set(saved.traitExclusions),
    matches: new Map(saved.matches.map(({ observations, ...match }) => [
      key(match.id),
      {
        ...match,
        observations: observations.map((row): Observation => {
          const [placement, items, traits] = row
          const usage = { placement, items: items.map(getId), traits: traits.map(getId) }
          if (row.length === 4) return { ...usage, units: row[3].map(getId), comp: null }
          const { lineup, units } = lineups[row[3]]
          return { ...usage, units, comp: { id: getId(row[4]), traitIds: row[5].map(getId), lineup } }
        }),
      },
    ])),
    buckets: saved.buckets.map(({ boards, comps, units, traits, items }) => ({
      boards,
      comps: indexRows(comps.map(({ lineups: votes, ...row }) => ({
        ...row,
        lineups: new Map(votes.map(([index, count, placementSum]) => [
          lineups[index].id, { units: lineups[index].lineup, count, placementSum },
        ])),
      }))),
      units: indexRows(units), traits: indexRows(traits), items: indexRows(items),
    })),
  }
}
