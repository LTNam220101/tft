import assert from 'node:assert/strict'
import test from 'node:test'
import {
  advanceMetaRollup, canReuseMetaRollup, createMetaRollup, getMetaSnapshots, hasMetaMatch, packMetaRollup, unpackMetaRollup,
} from '../convex/vnMetaAggregate.ts'

const DAY_MS = 86_400_000
const NOW = 1_800_000_000_000
const SET = 'TFTSet19'
const unit = (id, ...items) => ({ id, items })
const trait = (id, style, numUnits) => ({ id, style, numUnits })
const board = (placement, units = [unit('Unit')], traits = []) => ({ placement, units, traits })
const match = (id, gameDateTime, cohorts, boards = [board(1)], setKey = SET) => ({ id, gameDateTime, cohorts, boards, setKey })

function snapshots(matches, exclusions) {
  return new Map(getMetaSnapshots(createMetaRollup(matches, SET, NOW, exclusions)).map(row => [`${row.window}/${row.cohort}`, row]))
}

test('counts a shared match once overall and once for each ladder cohort in the applicable windows', () => {
  const recent = match('VN2_1', NOW - DAY_MS, ['iron-silver', 'iron-silver'], [board(1), board(8)])
  const results = snapshots([
    recent,
    { ...recent, id: 'vn2_1', cohorts: ['iron-silver', 'gold-platinum'] },
    match('VN2_2', NOW - 7 * DAY_MS, ['emerald-plus']),
    match('VN2_3', NOW - 7 * DAY_MS - 1, ['emerald-plus']),
    match('VN2_4', NOW + 1, ['emerald-plus']),
    match('VN2_5', NOW, ['emerald-plus'], [board(1)], 'TFTSet18'),
    match('VN2_6', NOW, ['gold-platinum'], [board(4)], 'tftset19'),
  ])

  const sample = id => {
    const { matches, boards, oldestGameAt, newestGameAt } = results.get(id)
    return [matches, boards, oldestGameAt, newestGameAt]
  }
  assert.deepEqual(sample('24h/all'), [2, 3, NOW - DAY_MS, NOW])
  assert.deepEqual(sample('7d/all'), [3, 4, NOW - 7 * DAY_MS, NOW])
  assert.deepEqual(sample('24h/iron-silver'), [1, 2, NOW - DAY_MS, NOW - DAY_MS])
  assert.deepEqual(sample('7d/iron-silver'), sample('24h/iron-silver'))
  assert.deepEqual(sample('24h/gold-platinum'), [2, 3, NOW - DAY_MS, NOW])
  assert.deepEqual(sample('7d/gold-platinum'), sample('24h/gold-platinum'))
  assert.deepEqual(sample('24h/emerald-plus'), [0, 0, null, null])
  assert.deepEqual(sample('7d/emerald-plus'), [1, 1, NOW - 7 * DAY_MS, NOW - 7 * DAY_MS])
})

test('normalizes duplicate IDs and counts only distinct valid board observations', () => {
  const active = trait(' ACTIVE ', 2, 3)
  const equipped = board(1, [unit(' Main ', ' ITEM ', 'item'), unit('MAIN', 'Item'), unit(' Ally ', 'item')], [
    active, trait('active', 1, 2), trait('inactive', 0, 1),
  ])
  const results = snapshots([
    match('VN2_1', NOW - 1, ['iron-silver'], [
      equipped,
      board(4, [unit('main')], [active]),
      board(7, [unit('main', 'ITEM')], [active]),
      board(8, [unit('different')]),
      board(1, [unit('duplicate-placement')]),
      board(0), board(9), board(3.5), board(NaN), board(5, []), board(6, [unit(' ', 'item')]),
    ]),
    match('VN2_2', NOW, ['iron-silver'], [board(3, [])]),
  ])
  const result = results.get('24h/all')
  assert.equal(result.matches, 1)
  assert.equal(result.boards, 4)
  assert.equal(result.newestGameAt, NOW - 1)
  assert.deepEqual(result.units, [
    { id: 'main', games: 3, top4: 2, wins: 1, placementSum: 12 },
    { id: 'ally', games: 1, top4: 1, wins: 1, placementSum: 1 },
    { id: 'different', games: 1, top4: 0, wins: 0, placementSum: 8 },
  ])
  assert.deepEqual(result.traits, [{ id: 'active', games: 3, top4: 2, wins: 1, placementSum: 12 }])
  assert.deepEqual(result.items, [{ id: 'item', games: 2, top4: 1, wins: 1, placementSum: 8 }])
  assert.deepEqual(result.comps, [{
    id: 'active:main', games: 1, top4: 1, wins: 1, placementSum: 1,
    traitIds: ['active'], lineup: ['ally', 'main', 'main'],
  }])
})

test('ranks trait tiers before unit counts and ignores uniques for grouping', () => {
  const traits = [
    trait('Special', 4, 9), trait('Solo', 4, 1), trait('Bronze', 1, 8),
    trait('Vertical', 3, 5), trait('vertical', 1, 3), trait('Minor Silver', 2, 2), trait('Secondary', 2, 4),
  ]
  const boards = [
    board(1, [
      unit('Z-core', 'Item 1', 'Item 2', 'Item 3'), unit('Alpha'), unit('ALPHA'), unit('ALPHA'), unit('Z-CORE'),
    ], traits),
    board(8, [unit('Z-core'), unit('Beta', 'Item 1', 'Item 2')], [
      trait('Secondary', 3, 4), trait('Vertical', 2, 5), trait('Special', 4, 9),
    ]),
    board(2, [unit('Filler'), unit('Equipped', 'Item 1', 'Item 2')], [trait('Vertical', 3, 5), trait('Bronze', 1, 8)]),
    board(5, [unit('Filler', 'Item 1'), unit('Other')], [trait('Vertical', 3, 5)]),
  ]
  const result = snapshots([match('VN2_1', NOW, ['gold-platinum'], boards)], new Set([' SPECIAL '])).get('7d/all')

  assert.equal(result.boards, 4)
  assert.deepEqual(result.comps, [
    { id: 'secondary+vertical', games: 2, top4: 1, wins: 1, placementSum: 9, traitIds: ['secondary', 'vertical'], lineup: ['alpha', 'alpha', 'alpha', 'z-core', 'z-core'] },
    { id: 'vertical:equipped', games: 1, top4: 1, wins: 0, placementSum: 2, traitIds: ['vertical'], lineup: ['equipped', 'filler'] },
  ])
  assert.equal(result.traits.find(row => row.id === 'special').games, 2)
})

test('shows the full most-played lineup, including duplicate units, without mixing variants', () => {
  const traits = [trait('Primary', 3, 5), trait('Secondary', 2, 4)]
  const lineup = ['a', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i']
  const result = snapshots([match('VN2_1', NOW, ['gold-platinum'], [
    board(1, [...lineup.slice(1), 'variant'].map(id => unit(id)), traits),
    board(2, lineup.map(id => unit(id)), traits),
    board(3, [...lineup].reverse().map(id => unit(id)), traits),
  ])]).get('7d/all')

  assert.deepEqual(result.comps[0], {
    id: 'primary+secondary', games: 3, top4: 3, wins: 1, placementSum: 6,
    traitIds: ['primary', 'secondary'], lineup,
  })
})

test('breaks carry and row ties independently of upstream order and retains one-game archetypes', () => {
  const main = trait('Primary', 3, 5)
  const boardA = board(4, [unit('Z', 'Item A', 'Item B'), unit('B', 'Item A', 'Item B')], [main])
  const boardB = board(1, [unit('A', 'Item A', 'Item B')], [main])
  const results = snapshots([match('VN2_1', NOW, ['emerald-plus'], [boardA, boardB])])
  const reordered = snapshots([match('VN2_1', NOW, ['emerald-plus'], [boardB, { ...boardA, units: boardA.units.slice().reverse() }])])
  assert.deepEqual(results.get('7d/emerald-plus').comps.map(row => row.id), ['primary:a', 'primary:b'])
  assert.deepEqual(reordered, results)
})

test('keeps the most played rows at the catalogue limits without truncating sample denominators', () => {
  const matches = Array.from({ length: 102 }, (_, index) => {
    const suffix = String(Math.min(index, 100)).padStart(3, '0')
    return match(`VN2_${index}`, NOW, ['emerald-plus'], [
      board(1, [unit(`unit_${suffix}`, `item_${suffix}`, 'common')], [trait('Primary', 3, 5)]),
    ])
  })
  const result = snapshots(matches).get('24h/all')
  assert.equal(result.matches, 102)
  assert.equal(result.boards, 102)
  assert.equal(result.comps.length, 40)
  assert.equal(result.comps[0].id, 'primary:unit_100')
  assert.equal(result.comps.at(-1).id, 'primary:unit_038')
  assert.equal(result.units.length, 100)
  assert.equal(result.units[0].id, 'unit_100')
  assert.equal(result.items.length, 100)
  assert.deepEqual(result.items[0], { id: 'common', games: 102, top4: 102, wins: 102, placementSum: 102 })
  assert.equal(result.items[1].id, 'item_100')
})

test('restored rollups expire both windows by game time and add late cohorts without double-counting', () => {
  const halfDay = DAY_MS / 2
  const now = NOW + halfDay
  const shared = match('VN2_2', NOW - halfDay - 1, ['iron-silver'], [board(2)])
  const retained = [
    match('VN2_1', now - 7 * DAY_MS - 1, ['iron-silver'], [board(1, [unit('expired')])]),
    shared,
    match('VN2_3', now - 7 * DAY_MS, ['emerald-plus']),
    match('VN2_4', now - DAY_MS, ['emerald-plus']),
  ]
  const added = [
    match('VN2_5', now - 6 * DAY_MS, ['gold-platinum']),
    match('VN2_6', now, ['iron-silver']),
  ]
  const saved = packMetaRollup(createMetaRollup(retained, SET, NOW), 'private')
  // Simulate reading consecutive parts from separate Convex rows.
  const [part] = saved
  const state = unpackMetaRollup([part.slice(0, 17), part.slice(17)], 'private')
  const discovered = new Map([
    ['VN2_1', new Set(['gold-platinum'])],
    [shared.id, new Set(['iron-silver', 'gold-platinum'])],
  ])
  assert.deepEqual(advanceMetaRollup(state, now, discovered, added), [
    { id: shared.id, cohorts: ['iron-silver', 'gold-platinum'] },
  ])
  assert.equal(hasMetaMatch(state, 'VN2_1'), false)
  const next = getMetaSnapshots(state)
  const expected = getMetaSnapshots(createMetaRollup([
    ...retained,
    { ...shared, cohorts: ['gold-platinum'] },
    ...added,
  ], SET, now))
  assert.deepEqual(next, expected)
  assert.equal(next.find(row => row.window === '24h' && row.cohort === 'all').matches, 2)
  assert.equal(next.find(row => row.window === '7d' && row.cohort === 'all').oldestGameAt, now - 7 * DAY_MS)

  const restored = unpackMetaRollup(packMetaRollup(state, 'private'), 'private')
  assert.deepEqual(advanceMetaRollup(restored, now + 8 * DAY_MS, discovered, []), [])
  assert.deepEqual(getMetaSnapshots(restored), getMetaSnapshots(createMetaRollup([], SET, now + 8 * DAY_MS)))
})

test('expiry re-ranks unseen rows and changes the representative lineup even with no new matches', () => {
  const traits = [trait('Primary', 3, 5), trait('Secondary', 2, 4)]
  const oldBoard = board(1, [unit('old'), unit('core')], traits)
  const newBoard = board(4, [unit('new'), unit('core')], traits)
  const retained = [
    match('VN2_1', NOW - 7 * DAY_MS, ['emerald-plus'], [oldBoard, { ...oldBoard, placement: 2 }]),
    match('VN2_2', NOW, ['emerald-plus'], [newBoard]),
    ...Array.from({ length: 101 }, (_, i) => match(`VN2_${i + 3}`, NOW - (i === 100 ? 0 : 7 * DAY_MS),
      ['emerald-plus'], [board(5, [unit(`unit_${String(i).padStart(3, '0')}`)])])),
  ]
  const state = unpackMetaRollup(packMetaRollup(createMetaRollup(retained, SET, NOW), 'public'), 'public')
  const overall = () => getMetaSnapshots(state).find(row => row.window === '7d' && row.cohort === 'all')
  assert.deepEqual(overall().comps[0].lineup, ['core', 'old'])
  assert.equal(overall().units.some(row => row.id === 'unit_100'), false)
  advanceMetaRollup(state, NOW + 1, new Map(), [])
  assert.deepEqual(overall().comps[0].lineup, ['core', 'new'])
  assert.deepEqual(overall().units.map(row => row.id), ['core', 'new', 'unit_100'])
  assert.deepEqual(overall().comps[0], {
    id: 'primary+secondary', games: 1, top4: 1, wins: 0, placementSum: 4,
    traitIds: ['primary', 'secondary'], lineup: ['core', 'new'],
  })
})

test('reuses a rollup only for the same visibility, set and trait grouping', () => {
  const state = createMetaRollup([match('VN2_1', NOW, ['emerald-plus'])], SET, NOW, new Set(['B', 'a']))
  const parts = packMetaRollup(state, 'private')
  assert.equal(unpackMetaRollup(parts, 'public'), null)
  const loaded = unpackMetaRollup(parts, 'private')
  assert.equal(canReuseMetaRollup(loaded, SET, [' A ', 'b', 'A']), true)
  assert.equal(canReuseMetaRollup(loaded, 'TFTSet20', ['a', 'b']), false)
  assert.equal(canReuseMetaRollup(loaded, SET, ['a', 'c']), false)
})
