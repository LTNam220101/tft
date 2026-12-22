import assert from 'node:assert/strict'
import test from 'node:test'
import { createRecapAccumulator } from '../convex/yearRecapAggregate.ts'

const early = 'TFTSet16'
const late = 'TFTSet19'

function match(at, placement, fields = {}) {
    const time = typeof at === 'number' ? at : Date.parse(at)
    return {
        matchId: String(time), at: time, placement, setKey: early, queueId: 1100, patch: null,
        seconds: null, winSeconds: null, damage: null, units: [], traits: [], items: [], ...fields,
    }
}

function recap(matches, catalogs = []) {
    const aggregate = createRecapAccumulator()
    for (const row of matches) aggregate.add(row)
    const { summary, bySet } = aggregate.finish(catalogs)
    return { year: summary, sets: new Map(bySet.map(row => [row.setKey, row.summary])) }
}

function heatmap(entries) {
    const hours = Array(168).fill(0)
    for (const [slot, games] of entries) hours[slot] = games
    return hours
}

test('monthly performance uses UTC while the heatmap starts at Vietnam Monday midnight', () => {
    const { year, sets } = recap([
        match('2026-01-04T16:59:59.999Z', 8),
        match('2026-01-04T17:00:00.000Z', 4, { setKey: late, queueId: 1160 }),
        match('2026-01-04T17:59:59.000Z', 1),
        match('2026-01-31T17:00:00.000Z', 4),
        match('2026-02-01T00:00:00.000Z', 2, { setKey: late }),
        match('2026-04-07T10:00:00.000Z', 8, { setKey: late }),
    ])
    assert.deepEqual(year.analytics.monthly, [
        { month: 0, games: 4, placementTotal: 17, topFour: 3, wins: 1 },
        { month: 1, games: 1, placementTotal: 2, topFour: 1, wins: 0 },
        { month: 3, games: 1, placementTotal: 8, topFour: 0, wins: 0 },
    ])
    assert.deepEqual(year.analytics.heatmap, heatmap([[0, 2], [41, 1], [144, 1], [151, 1], [167, 1]]))
    assert.deepEqual(sets.get(early).analytics.monthly, [
        { month: 0, games: 3, placementTotal: 13, topFour: 2, wins: 1 },
    ])
    assert.deepEqual(sets.get(early).analytics.heatmap, heatmap([[0, 1], [144, 1], [167, 1]]))
    assert.deepEqual(sets.get(late).analytics.monthly, [
        { month: 0, games: 1, placementTotal: 4, topFour: 1, wins: 0 },
        { month: 1, games: 1, placementTotal: 2, topFour: 1, wins: 0 },
        { month: 3, games: 1, placementTotal: 8, topFour: 0, wins: 0 },
    ])
    assert.deepEqual(sets.get(late).analytics.heatmap, heatmap([[0, 1], [41, 1], [151, 1]]))
})

test('records count consecutive local play days and top-four matches, using only recorded duration', () => {
    const longest = match('2026-01-05T17:00:00Z', 7, { seconds: 2123.75 })
    const { year, sets } = recap([
        match('2026-01-04T16:00:00Z', 3),
        match('2026-01-04T17:00:00Z', 4, { setKey: late }),
        match('2026-01-05T03:00:00Z', 1, { setKey: late, winSeconds: 4000 }),
        match('2026-01-05T04:00:00Z', 2, { setKey: late, queueId: 1160 }),
        longest,
        match('2026-01-06T17:00:00Z', 2, { seconds: 2123.75 }),
        match('2026-01-10T03:00:00Z', 4, { seconds: 1600 }),
        match('2026-01-10T16:00:00Z', 2),
        match('2026-01-10T17:00:00Z', 5, { setKey: late }),
    ])
    const longestGame = { at: longest.at, seconds: 2123.75 }
    assert.deepEqual(year.analytics.records, { topFourStreak: 4, playDayStreak: 4, longestGame })
    assert.deepEqual(sets.get(early).analytics.records, { topFourStreak: 3, playDayStreak: 2, longestGame })
    assert.deepEqual(sets.get(late).analytics.records, { topFourStreak: 3, playDayStreak: 1, longestGame: null })
})

test('efficiency ranks eligible distinct units and equipped trios without pooling Sets', () => {
    const matches = []
    const at = Date.UTC(2026, 0, 1)
    const solo = { id: 'solo', tier: 3, equipped: 0 }
    function play(setKey, ids, placements, extra = () => []) {
        const core = ids.map((id, i) => ({ id, tier: 2, equipped: 3 - i })).reverse()
        for (const placement of placements) {
            matches.push(match(at + matches.length * 60_000, placement, { setKey, units: [...core, ...extra(placement)] }))
        }
    }
    play(early, ['m', 'n', 'o'], [4, 4, 4, 4, 4, 4])
    play(early, ['a', 'b', 'c'], [4, 4, 4, 4, 4])
    play(early, ['d', 'e', 'f'], [1, 2, 3, 6, 6], placement => placement === 1 ? [solo] : [])
    play(early, ['g', 'h', 'i'], [1, 2, 3, 4], () => [
        solo, { id: 'g', tier: 3, equipped: 2 }, { id: 'decoy', tier: 1, equipped: 1 },
    ])
    play(early, ['j', 'k', 'l'], [1, 1, 2])
    play(early, ['r', 's', 't'], [1, 1])
    play(late, ['a', 'b', 'c'], [1, 1, 1, 1, 1])
    play(late, ['r', 's', 't'], [1, 1])
    const earlyA = { id: 'a', name: 'Early A', iconPath: '/early.png' }
    const lateA = { id: 'a', name: 'Late A', iconPath: '/late.png' }
    const { year, sets } = recap(matches, [
        { setKey: early, champions: [{ key: 'A', name: earlyA.name, iconPath: earlyA.iconPath }], traits: [], items: [] },
        { setKey: late, champions: [{ key: 'A', name: lateA.name, iconPath: lateA.iconPath }], traits: [], items: [] },
    ])

    const lateUnits = [lateA, { id: 'b' }, { id: 'c' }].map(unit => ({
        unit, setKey: late, games: 5, avgPlacement: 1, topFour: 5, wins: 5,
    }))
    const earlyUnits = [
        { unit: { id: 'solo' }, setKey: early, games: 5, avgPlacement: 11 / 5, topFour: 5, wins: 2 },
        ...['m', 'n', 'o'].map(id => ({ unit: { id }, setKey: early, games: 6, avgPlacement: 4, topFour: 6, wins: 0 })),
        { unit: earlyA, setKey: early, games: 5, avgPlacement: 4, topFour: 5, wins: 0 },
    ]
    assert.deepEqual(year.analytics.efficiency.units, [...lateUnits, ...earlyUnits.slice(0, 2)])
    assert.deepEqual(sets.get(early).analytics.efficiency.units, earlyUnits)
    assert.deepEqual(sets.get(late).analytics.efficiency.units, lateUnits)

    const lateTrio = { units: [lateA, { id: 'b' }, { id: 'c' }], setKey: late, games: 5, avgPlacement: 1, topFour: 5, wins: 5 }
    const earlyTrios = [
        { units: [{ id: 'j' }, { id: 'k' }, { id: 'l' }], setKey: early, games: 3, avgPlacement: 4 / 3, topFour: 3, wins: 2 },
        { units: [{ id: 'g' }, { id: 'h' }, { id: 'i' }], setKey: early, games: 4, avgPlacement: 2.5, topFour: 4, wins: 1 },
        { units: [{ id: 'm' }, { id: 'n' }, { id: 'o' }], setKey: early, games: 6, avgPlacement: 4, topFour: 6, wins: 0 },
        { units: [earlyA, { id: 'b' }, { id: 'c' }], setKey: early, games: 5, avgPlacement: 4, topFour: 5, wins: 0 },
        { units: [{ id: 'd' }, { id: 'e' }, { id: 'f' }], setKey: early, games: 5, avgPlacement: 18 / 5, topFour: 3, wins: 1 },
    ]
    assert.deepEqual(year.analytics.efficiency.trios, [lateTrio, ...earlyTrios.slice(0, 4)])
    assert.deepEqual(sets.get(early).analytics.efficiency.trios, earlyTrios)
    assert.deepEqual(sets.get(late).analytics.efficiency.trios, [lateTrio])
})
