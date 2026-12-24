import assert from 'node:assert/strict'
import test from 'node:test'
import { createRecapAccumulator } from '../convex/yearRecapAggregate.ts'

const first = Date.UTC(2026, 0, 1)
const early = 'TFTSet16'
const late = 'TFTSet19'

function recap(matches, catalogs = []) {
    const acc = createRecapAccumulator()
    for (const [index, match] of matches.entries()) {
        acc.add({
            matchId: String(index), at: first + index * 3_600_000, setKey: early, queueId: 1090, patch: null,
            seconds: null, winSeconds: null, damage: null, traits: [], items: [],
            units: match.details?.loadouts?.map(({ id, itemIds }) => ({ id, tier: 2, equipped: itemIds.length })) ?? [],
            ...match,
        })
    }
    const { summary, bySet } = acc.finish(catalogs)
    return { summary, sets: new Map(bySet.map(({ setKey, summary }) => [setKey, summary])) }
}

const withLoadouts = (setKey, placement, ...loadouts) => ({
    setKey, placement, details: { loadouts, level: null, lastRound: null, goldLeft: null },
})

const rankedGames = (setKey, placements) => placements.map(placement => ({ setKey, placement, queueId: 1100 }))

test('build pairs compare the two most-used exact item multisets on the same unit and known Set', () => {
    const id = 'tft_ahri'
    const a = 'tft_item_a', b = 'tft_item_b', c = 'tft_item_c'
    const build = (...itemIds) => ({ id, itemIds })
    const aa = build(a, a, b), bb = build(a, b, b), cc = build(a, b, c), dd = build(a, a, a)
    const tiny = 'TFTSet17'
    const catalogs = [early, late].map(setKey => ({
        setKey,
        champions: [{ key: 'TFT_Ahri', name: 'Ahri', iconPath: `/${setKey}.png` }],
        traits: [], items: [{ key: 'TFT_Item_A', name: `A (${setKey})` }],
    }))
    const { summary, sets } = recap([
        withLoadouts(early, 2, aa, build(b, a, a), bb, cc, dd, dd),
        withLoadouts(early, 6, aa, bb, cc, dd),
        withLoadouts(early, 5, aa),
        withLoadouts(early, 7, aa),
        withLoadouts(early, 4, bb, cc),
        { setKey: early, placement: 1, items: [a, b, c], units: [{ id, tier: 2, equipped: 3 }] },
        ...[1, 3, 8].map(placement => withLoadouts(late, placement, aa, bb)),
        withLoadouts(tiny, 8, aa, dd, dd),
        withLoadouts(tiny, 8, aa, dd, dd),
        withLoadouts(tiny, 8, aa),
        ...[1, 2, 3].map(placement => withLoadouts(null, placement, aa, bb)),
    ], catalogs)

    const earlyUnit = { id, name: 'Ahri', iconPath: `/${early}.png` }
    const lateUnit = { id, name: 'Ahri', iconPath: `/${late}.png` }
    const earlyA = { id: a, name: `A (${early})` }, lateA = { id: a, name: `A (${late})` }
    const earlyAA = { items: [earlyA, earlyA, { id: b }], games: 4, avgPlacement: 5, topFour: 1 }
    const earlyBB = { items: [earlyA, { id: b }, { id: b }], games: 3, avgPlacement: 4, topFour: 2 }
    const earlyPair = { unit: earlyUnit, setKey: early, builds: [earlyAA, earlyBB] }
    const latePair = { unit: lateUnit, setKey: late, builds: [
        { items: [lateA, lateA, { id: b }], games: 3, avgPlacement: 4, topFour: 2 },
        { items: [lateA, { id: b }, { id: b }], games: 3, avgPlacement: 4, topFour: 2 },
    ] }
    assert.deepEqual(summary.analytics.comparisons.builds, [earlyPair, latePair])
    assert.deepEqual(sets.get(early).analytics.comparisons.builds, [earlyPair])
    assert.deepEqual(sets.get(late).analytics.comparisons.builds, [latePair])
    assert.deepEqual(sets.get(tiny).analytics.comparisons.builds, [])
    assert.deepEqual(sets.get(null).analytics.comparisons.builds, [])
    assert.deepEqual(sets.get(early).carry, {
        gamesWithBoards: 5,
        units: [{ ...earlyUnit, setKey: early, games: 5, avgPlacement: 24 / 5, topFour: 2 }],
        builds: [
            { unit: earlyUnit, setKey: early, ...earlyAA },
            { unit: earlyUnit, setKey: early, ...earlyBB },
            { unit: earlyUnit, setKey: early, items: [earlyA, { id: b }, { id: c }], games: 3, avgPlacement: 4, topFour: 2 },
            { unit: earlyUnit, setKey: early, items: [earlyA, earlyA, earlyA], games: 2, avgPlacement: 4, topFour: 1 },
        ],
    })
})

test('only the five build pairs with the most combined appearances are shown per scope', () => {
    const bothBuilds = ['z', 'e', 'd', 'c', 'b', 'a'].flatMap(id => [
        { id, itemIds: ['x'] }, { id, itemIds: ['y'] },
    ])
    const { summary, sets } = recap([
        ...[1, 2, 3].map(placement => withLoadouts(early, placement, ...bothBuilds)),
        withLoadouts(early, 8, { id: 'z', itemIds: ['y'] }),
    ])
    for (const scope of [summary, sets.get(early)]) {
        const { builds } = scope.analytics.comparisons
        assert.deepEqual(builds.map(pair => pair.unit.id), ['z', 'a', 'b', 'c', 'd'])
        assert.deepEqual(builds[0].builds, [
            { items: [{ id: 'y' }], games: 4, avgPlacement: 3.5, topFour: 3 },
            { items: [{ id: 'x' }], games: 3, avgPlacement: 2, topFour: 3 },
        ])
    }
})

test('only standard Ranked games count, with annual ranking by top-four rate, win rate, placement, sample and Set key', () => {
    const tie = [1, 2, 2, 2, 2, 2, 2, 6, 7, 8]
    const otherQueues = [1090, 1130, 1160, null]
    const { summary, sets } = recap([
        ...rankedGames('TFTSet9', tie),
        ...rankedGames('TFTSet22', tie),
        ...rankedGames('TFTSet21', [...tie, ...tie]),
        ...rankedGames('TFTSet20', [1, 2, 2, 2, 2, 2, 2, 5, 5, 6]),
        ...rankedGames(late, [1, 1, 4, 4, 4, 4, 4, 7, 8, 8]),
        ...rankedGames('TFTSet18', [1, 1, 1, 1, 1, 1, 5, 5, 5, 5]),
        ...rankedGames('TFTSet17', Array(9).fill(1)),
        ...rankedGames(null, Array(10).fill(1)),
        ...otherQueues.flatMap(queueId => [
            { setKey: late, placement: 8, queueId },
            { setKey: early, placement: 1, queueId },
        ]),
    ])
    const expected = [
        { setKey: null, games: 10, avgPlacement: 1, topFour: 10, wins: 10 },
        { setKey: 'TFTSet17', games: 9, avgPlacement: 1, topFour: 9, wins: 9 },
        { setKey: late, games: 10, avgPlacement: 4.5, topFour: 7, wins: 2 },
        { setKey: 'TFTSet20', games: 10, avgPlacement: 2.9, topFour: 7, wins: 1 },
        { setKey: 'TFTSet21', games: 20, avgPlacement: 3.4, topFour: 14, wins: 2 },
        { setKey: 'TFTSet22', games: 10, avgPlacement: 3.4, topFour: 7, wins: 1 },
        { setKey: 'TFTSet9', games: 10, avgPlacement: 3.4, topFour: 7, wins: 1 },
        { setKey: 'TFTSet18', games: 10, avgPlacement: 2.6, topFour: 6, wins: 6 },
    ]
    assert.deepEqual(summary.analytics.comparisons, { builds: [], rankedSets: expected, bestSetKey: late })
    for (const row of expected) {
        assert.deepEqual(sets.get(row.setKey).analytics.comparisons, { builds: [], rankedSets: [row], bestSetKey: null })
    }
    assert.deepEqual(sets.get(early).analytics.comparisons, { builds: [], rankedSets: [], bestSetKey: null })
    assert.equal(sets.get(late).games, 14)
    assert.equal(sets.get(late).placementTotal, 77)
})

test('an unknown Set or a known Set with fewer than ten Ranked games cannot earn the award', () => {
    const { summary } = recap([
        ...rankedGames(early, Array(9).fill(1)),
        ...rankedGames(null, Array(10).fill(1)),
        { setKey: early, placement: 1, queueId: 1090 },
    ])
    assert.deepEqual(summary.analytics.comparisons, {
        builds: [],
        rankedSets: [
            { setKey: null, games: 10, avgPlacement: 1, topFour: 10, wins: 10 },
            { setKey: early, games: 9, avgPlacement: 1, topFour: 9, wins: 9 },
        ],
        bestSetKey: null,
    })
})
