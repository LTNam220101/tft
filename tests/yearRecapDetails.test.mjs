import assert from 'node:assert/strict'
import test from 'node:test'
import { createRecapAccumulator } from '../convex/yearRecapAggregate.ts'

const first = Date.UTC(2026, 0, 1)
const early = 'TFTSet16'
const late = 'TFTSet19'

function details(fields = {}) {
    return { loadouts: null, level: null, lastRound: null, goldLeft: null, ...fields }
}

function recap(matches, catalogs = []) {
    const acc = createRecapAccumulator()
    for (const [i, match] of matches.entries()) {
        acc.add({
            matchId: String(i), at: first + i * 3_600_000, setKey: early, queueId: 1100, patch: '16.5',
            seconds: 1400, winSeconds: null, damage: null, traits: [], items: [],
            units: match.details?.loadouts?.map(({ id, itemIds }) => ({ id, tier: 2, equipped: itemIds.length })) ?? [],
            ...match,
        })
    }
    return acc.finish(catalogs)
}

test('legacy matches and unreported details preserve existing stats without adding sections', () => {
    const { summary, bySet } = recap([
        { placement: 4 },
        { placement: 7, details: null },
        { placement: 5, details: details() },
        { placement: 1, details: details({ lastRound: 43, goldLeft: 27 }) },
    ])
    for (const scope of [summary, bySet[0].summary]) {
        assert.equal(scope.games, 4)
        assert.equal(scope.topFour, 2)
        assert.equal(scope.placementTotal, 17)
        assert.equal(Object.hasOwn(scope, 'carry'), false)
        assert.equal(Object.hasOwn(scope, 'endgame'), false)
    }
})

test('a reported board with no carry and zero gold on a non-win are known values', () => {
    const { summary, bySet } = recap([
        { placement: 1, details: details({ loadouts: [] }) },
        { placement: 2, setKey: late, details: details({ goldLeft: 0 }) },
    ])
    const carry = { gamesWithBoards: 1, units: [], builds: [] }
    const endgame = { levels: [], eliminationRounds: [], goldOnLoss: { games: 1, total: 0, max: 0 } }
    assert.deepEqual(summary.carry, carry)
    assert.deepEqual(summary.endgame, endgame)
    assert.deepEqual(bySet[0].summary.carry, carry)
    assert.equal(Object.hasOwn(bySet[0].summary, 'endgame'), false)
    assert.equal(Object.hasOwn(bySet[1].summary, 'carry'), false)
    assert.deepEqual(bySet[1].summary.endgame, endgame)
})

test('carry and build appearances deduplicate per match without collapsing item multiplicity or sets', () => {
    const id = 'tft_ahri'
    const a = { id: 'tft_item_archangelsstaff', name: 'Archangel’s Staff' }
    const b = { id: 'tft_item_bloodthirster', name: 'Bloodthirster' }
    const originalOrder = Object.freeze([b.id, a.id, a.id])
    const catalogs = [
        {
            setKey: early, champions: [{ key: 'TFT_Ahri', name: 'Ahri', iconPath: '/early.png' }], traits: [],
            items: [
                { key: 'TFT_Item_ArchangelsStaff', name: a.name },
                { key: 'seeded-item', nameId: 'TFT_Item_Bloodthirster', name: b.name },
            ],
        },
        { setKey: late, champions: [{ key: 'TFT_Ahri', name: 'Ahri', iconPath: '/late.png' }], traits: [], items: [] },
    ]
    const { summary, bySet } = recap([
        { placement: 2, details: details({ loadouts: [
            { id, itemIds: originalOrder },
            { id, itemIds: [a.id, b.id, a.id] },
            { id, itemIds: [b.id, b.id, a.id] },
        ] }) },
        { placement: 6, details: details({ loadouts: [{ id, itemIds: [a.id, a.id, b.id] }] }) },
        { placement: 1, setKey: late, details: details({ loadouts: [{ id, itemIds: originalOrder }] }) },
        { placement: 3, details: details({ loadouts: [] }) },
        { placement: 7, setKey: null, details: details() },
    ], catalogs)
    const earlyAhri = { id, name: 'Ahri', iconPath: '/early.png' }
    const lateAhri = { id, name: 'Ahri', iconPath: '/late.png' }
    const earlyPerformance = { setKey: early, games: 2, avgPlacement: 4, topFour: 1 }
    const latePerformance = { setKey: late, games: 1, avgPlacement: 1, topFour: 1 }
    const earlyUnit = { ...earlyAhri, ...earlyPerformance }
    const lateUnit = { ...lateAhri, ...latePerformance }
    const earlyBuild = { unit: earlyAhri, items: [a, a, b], ...earlyPerformance }
    const alternateBuild = { unit: earlyAhri, items: [a, b, b], setKey: early, games: 1, avgPlacement: 2, topFour: 1 }
    const lateBuild = { unit: lateAhri, items: [{ id: a.id }, { id: a.id }, { id: b.id }], ...latePerformance }
    assert.deepEqual(summary.carry, {
        gamesWithBoards: 4, units: [earlyUnit, lateUnit], builds: [earlyBuild, lateBuild, alternateBuild],
    })
    assert.deepEqual(bySet[0].summary.carry, {
        gamesWithBoards: 3, units: [earlyUnit], builds: [earlyBuild, alternateBuild],
    })
    assert.deepEqual(bySet[1].summary.carry, { gamesWithBoards: 1, units: [lateUnit], builds: [lateBuild] })
    assert.equal(Object.hasOwn(bySet[2].summary, 'carry'), false)
})

test('carry ranks favor appearances, then placement, then stable keys, and keep five rows', () => {
    const itemIds = ['tft_item_a', 'tft_item_b', 'tft_item_c']
    const zulu = { id: 'zulu', itemIds }
    const { summary } = recap([
        { placement: 3, details: details({ loadouts: ['e', 'd', 'c', 'b', 'a'].map(id => ({ id, itemIds })) }) },
        { placement: 1, details: details({ loadouts: [{ id: 'zed', itemIds }] }) },
        { placement: 6, details: details({ loadouts: [zulu] }) },
        { placement: 8, details: details({ loadouts: [zulu] }) },
    ])
    const expected = ['zulu', 'zed', 'a', 'b', 'c']
    assert.deepEqual(summary.carry.units.map(unit => unit.id), expected)
    assert.deepEqual(summary.carry.builds.map(build => build.unit.id), expected)
})

test('endgame includes winners’ levels but only non-wins’ reported elimination rounds and gold', () => {
    const { summary, bySet } = recap([
        { placement: 1, details: details({ level: 10, lastRound: 45, goldLeft: 99 }) },
        { placement: 4, setKey: late, details: details({ level: 8, lastRound: 32, goldLeft: 0 }) },
        { placement: 2, details: details({ level: 9, lastRound: 33, goldLeft: 8 }) },
        { placement: 8, setKey: late, details: details({ level: 8, lastRound: 31 }) },
        { placement: 6, details: details({ lastRound: 33, goldLeft: 4 }) },
        { placement: 5, setKey: late, details: details() },
        { placement: 1, setKey: null, details: details({ level: 11 }) },
    ])
    assert.deepEqual(summary.endgame, {
        levels: [{ level: 8, games: 2 }, { level: 9, games: 1 }, { level: 10, games: 1 }, { level: 11, games: 1 }],
        eliminationRounds: [{ round: 33, games: 2 }, { round: 31, games: 1 }, { round: 32, games: 1 }],
        goldOnLoss: { games: 3, total: 12, max: 8 },
    })
    assert.deepEqual(bySet[0].summary.endgame, {
        levels: [{ level: 9, games: 1 }, { level: 10, games: 1 }], eliminationRounds: [{ round: 33, games: 2 }],
        goldOnLoss: { games: 2, total: 12, max: 8 },
    })
    assert.deepEqual(bySet[1].summary.endgame, {
        levels: [{ level: 8, games: 2 }], eliminationRounds: [{ round: 31, games: 1 }, { round: 32, games: 1 }],
        goldOnLoss: { games: 1, total: 0, max: 0 },
    })
    assert.deepEqual(bySet[2].summary.endgame, {
        levels: [{ level: 11, games: 1 }], eliminationRounds: [], goldOnLoss: null,
    })
})
