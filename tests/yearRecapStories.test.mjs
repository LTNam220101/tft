import assert from 'node:assert/strict'
import test from 'node:test'
import { createRecapAccumulator } from '../convex/yearRecapAggregate.ts'

const early = 'TFTSet16'
const late = 'TFTSet19'
const at = index => Date.UTC(2026, 0, 1, index)

const unit = (id, tier = 2, equipped = 0) => ({ id, tier, equipped })
const trio = (...ids) => ids.map(id => unit(id, 2, 1))

function stories(matches, catalogs = []) {
    const acc = createRecapAccumulator()
    for (const [index, fields] of matches.entries()) {
        acc.add({
            matchId: String(index), at: at(index), setKey: early, queueId: 1100, patch: null,
            seconds: null, winSeconds: null, damage: null, traits: [], items: [], units: [],
            ...fields,
        })
    }
    const { summary, bySet } = acc.finish(catalogs)
    return { year: summary.analytics.stories, sets: new Map(bySet.map(row => [row.setKey, row.summary.analytics.stories])) }
}

test('bounce-back uses the next game in scope, excludes terminal losses and keeps the first best improvement', () => {
    const { year, sets } = stories([
        { placement: 7 },
        { placement: 4 },
        { placement: 8 },
        { placement: 1, setKey: late },
        { placement: 1 },
        { placement: 8 },
        { placement: 1, setKey: late },
        { placement: 1 },
        { placement: 7, setKey: late },
        { placement: 7 },
        { placement: 5 },
        { placement: 8 },
        { placement: 4, setKey: late },
        { placement: 8, setKey: late },
    ])
    assert.deepEqual(year.bounceBack, { chances: 6, topFour: 4, wins: 2, best: { from: 8, to: 1, at: at(3) } })
    assert.deepEqual(sets.get(early).bounceBack, { chances: 4, topFour: 3, wins: 2, best: { from: 8, to: 1, at: at(4) } })
    assert.deepEqual(sets.get(late).bounceBack, { chances: 1, topFour: 1, wins: 0, best: { from: 7, to: 4, at: at(12) } })
})

test('a sixth is not a bounce-back chance, a fifth is not a recovery, and a four-star is not a three-star', () => {
    const { year, sets } = stories([
        { placement: 6, setKey: null, units: [unit('a', 4)] },
        { placement: 1, setKey: null },
        { placement: 8, setKey: null },
        { placement: 5, setKey: null },
        { placement: 7, setKey: null },
    ])
    const expected = {
        bounceBack: { chances: 1, topFour: 0, wins: 0, best: null },
        variety: { classifiedGames: 0, distinctTrios: 0, signature: null, rare: null },
        memorableBoard: null,
    }
    assert.deepEqual(year, expected)
    assert.deepEqual(sets.get(null), expected)
})

test('variety separates identical trios across Sets and pools only non-signature trios used at most twice', () => {
    const signature = trio('a', 'b', 'c')
    const rare = trio('a', 'b', 'd')
    const alt = trio('a', 'b', 'f')
    const { year, sets } = stories([
        { placement: 4, units: alt },
        { placement: 2, units: signature },
        { placement: 1, units: signature, setKey: late },
        { placement: 5, units: signature },
        { placement: 6, units: signature },
        { placement: 3, units: rare },
        { placement: 7, units: rare },
        { placement: 6, units: alt },
        { placement: 7, units: alt },
        { placement: 5, units: signature, setKey: late },
        { placement: 4, units: trio('a', 'b', 'e'), setKey: late },
        { placement: 8, units: trio('a', 'b') },
    ])
    const units = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
    const earlySignature = { units, setKey: early, games: 3, avgPlacement: 13 / 3, topFour: 1 }
    assert.deepEqual(year.variety, {
        classifiedGames: 11, distinctTrios: 5, signature: earlySignature,
        rare: { games: 5, avgPlacement: 4, topFour: 3 },
    })
    assert.deepEqual(sets.get(early).variety, {
        classifiedGames: 8, distinctTrios: 3, signature: earlySignature,
        rare: { games: 2, avgPlacement: 5, topFour: 1 },
    })
    assert.deepEqual(sets.get(late).variety, {
        classifiedGames: 3, distinctTrios: 2, signature: { units, setKey: late, games: 2, avgPlacement: 3, topFour: 1 },
        rare: { games: 1, avgPlacement: 4, topFour: 1 },
    })
})

test('the only classified trio is a signature, not a rare comparison', () => {
    const { year } = stories([{ placement: 3, units: trio('x', 'y', 'z') }])
    assert.deepEqual(year.variety, {
        classifiedGames: 1, distinctTrios: 1,
        signature: { units: [{ id: 'x' }, { id: 'y' }, { id: 'z' }], setKey: early, games: 1, avgPlacement: 3, topFour: 1 },
        rare: null,
    })
})

test('the memorable board counts actual three-star copies, breaks ties by placement then time, and joins only known item IDs', () => {
    const ahri = 'tft_ahri', belveth = 'tft_belveth', component = 'tft_item_known'
    const lateUnits = [unit('late-a', 3, 2), unit('late-b', 3)]
    const catalogs = [{
        setKey: early,
        champions: [{ key: ahri, name: 'Ahri', iconPath: '/ahri.png' }, { key: belveth, name: 'Bel’Veth' }],
        traits: [], items: [{ key: component, name: 'Known Item', iconPath: '/item.png' }],
    }]
    const { year, sets } = stories([
        { placement: 1, units: [unit('a', 4), unit('b', 4), unit('c', 3)] },
        { placement: 5, units: [unit('a', 3), unit('b', 3)] },
        { placement: 1, units: [unit('late-a', 3)], setKey: late },
        {
            placement: 4,
            units: [unit(ahri, 3, 3), unit(belveth, 2, 3), unit(ahri, 3, 1), unit('unreported', 4, 3), unit('bare')],
            details: {
                level: null, lastRound: null, goldLeft: null,
                loadouts: [{ id: ahri, itemIds: ['ambiguous', 'ambiguous', 'ambiguous'] }, { id: belveth, itemIds: [component, 'unknown-item', component] }],
            },
        },
        { placement: 4, units: [unit('d', 3), unit('e', 3)] },
        { placement: 5, units: lateUnits, setKey: late },
    ], catalogs)
    const namedAhri = { id: ahri, name: 'Ahri', iconPath: '/ahri.png' }
    const namedItem = { id: component, name: 'Known Item', iconPath: '/item.png' }
    const winner = {
        at: at(3), setKey: early, placement: 4, threeStars: 2,
        units: [
            { ...namedAhri, tier: 3, equipped: 3 },
            { id: belveth, tier: 2, equipped: 3, name: 'Bel’Veth', items: [namedItem, { id: 'unknown-item' }, namedItem] },
            { ...namedAhri, tier: 3, equipped: 1 },
            unit('unreported', 4, 3),
            unit('bare'),
        ],
    }
    assert.deepEqual(year.memorableBoard, winner)
    assert.deepEqual(sets.get(early).memorableBoard, winner)
    assert.deepEqual(sets.get(late).memorableBoard, { at: at(5), setKey: late, placement: 5, threeStars: 2, units: lateUnits })
})
