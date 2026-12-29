import assert from 'node:assert/strict'
import test from 'node:test'
import { createRecapAccumulator } from '../convex/yearRecapAggregate.ts'

const minute = 60_000
const early = 'TFTSet16'
const late = 'TFTSet19'
const opening = Date.UTC(2026, 0, 1)

function match(at, placement, fields = {}) {
    return {
        matchId: String(at), at, placement, setKey: early, queueId: 1090, patch: null,
        seconds: null, winSeconds: null, damage: null, units: [], items: [], traits: [], ...fields,
    }
}

function habits(aggregate) {
    const { summary, bySet } = aggregate.finish([])
    return { year: summary.analytics.habits, sets: new Map(bySet.map(row => [row.setKey, row.summary.analytics.habits])) }
}

const ranked = (at, placement, setKey = early) => match(at, placement, { queueId: 1100, setKey })
const rankedWindow = (firstAt, lastAt, avgPlacement, topFour, wins) => ({ games: 20, avgPlacement, topFour, wins, firstAt, lastAt })

test('only standard Ranked enters the first and latest 20, which never overlap', () => {
    const aggregate = createRecapAccumulator()
    const at = index => opening + 2 * index * minute
    for (let index = 0; index < 39; index++) {
        const placement = index === 0 || index === 20 ? 1 : index < 20 ? 5 : 4
        aggregate.add(ranked(at(index), placement))
        if (index === 4) aggregate.add(match(at(index) + minute, 1))
        if (index === 23) aggregate.add(match(at(index) + minute, 1, { queueId: 1160 }))
    }

    const assertBothScopes = expected => {
        const { year, sets } = habits(aggregate)
        assert.deepEqual(year.rankedProgress, expected)
        assert.deepEqual(sets.get(early).rankedProgress, expected)
    }
    assertBothScopes({ totalRanked: 39, early: null, late: null })

    const first = rankedWindow(at(0), at(19), 4.8, 1, 1)
    aggregate.add(ranked(at(39), 8))
    assertBothScopes({ totalRanked: 40, early: first, late: rankedWindow(at(20), at(39), 4.05, 19, 1) })

    aggregate.add(ranked(at(40), 2))
    assertBothScopes({ totalRanked: 41, early: first, late: rankedWindow(at(21), at(40), 4.1, 19, 0) })
})

test('the year uses Ranked windows across Sets, while each Set uses only its own games', () => {
    const aggregate = createRecapAccumulator()
    const at = index => opening + index * minute
    for (let index = 0; index < 80; index++) {
        const placement = index < 20 ? 8 : index < 40 ? 5 : index < 60 ? 1 : 4
        aggregate.add(ranked(at(index), placement, index < 40 ? early : late))
    }
    const initial = rankedWindow(at(0), at(19), 8, 0, 0)
    const recent = rankedWindow(at(60), at(79), 4, 20, 0)
    const { year, sets } = habits(aggregate)
    assert.deepEqual(year.rankedProgress, { totalRanked: 80, early: initial, late: recent })
    assert.deepEqual(sets.get(early).rankedProgress, {
        totalRanked: 40, early: initial, late: rankedWindow(at(20), at(39), 5, 0, 0),
    })
    assert.deepEqual(sets.get(late).rankedProgress, {
        totalRanked: 40, early: rankedWindow(at(40), at(59), 1, 20, 20), late: recent,
    })
})

test('sessions cross midnight and Sets annually, split at 90 minutes, and exclude trailing outcomes', () => {
    const first = Date.UTC(2026, 6, 4, 23, 30)
    const second = first + 90 * minute - 1_000
    const third = second + 90 * minute
    const fourth = third + 10 * minute
    const fifth = fourth + 10 * minute
    const aggregate = createRecapAccumulator()
    for (const row of [
        match(first, 1, { seconds: 600 }),
        match(second, 3, { setKey: late, queueId: 1100, seconds: 1200 }),
        match(third, 2, { seconds: 300 }),
        match(fourth, 1, { queueId: 1160, seconds: 500 }),
        match(fifth, 2),
    ]) aggregate.add(row)

    const { year, sets } = habits(aggregate)
    assert.deepEqual(year.sessions, {
        count: 2, mostGames: 3,
        longest: { startedAt: first, lastMatchAt: second, games: 2, spanSeconds: 6599, estimatedEnd: true },
        afterWins: { observed: 2, continued: 2 }, afterNonWins: { observed: 2, continued: 1 },
    })
    assert.deepEqual(sets.get(early).sessions, {
        count: 2, mostGames: 3,
        longest: { startedAt: third, lastMatchAt: fifth, games: 3, spanSeconds: 1200, estimatedEnd: false },
        afterWins: { observed: 2, continued: 1 }, afterNonWins: { observed: 1, continued: 1 },
    })
    assert.deepEqual(sets.get(late).sessions, {
        count: 1, mostGames: 1,
        longest: { startedAt: second, lastMatchAt: second, games: 1, spanSeconds: 1200, estimatedEnd: true },
        afterWins: { observed: 0, continued: 0 }, afterNonWins: { observed: 0, continued: 0 },
    })
})

test('each finish only observes the open session; equal spans prefer more games then the earlier session', () => {
    const aggregate = createRecapAccumulator()
    const at = offset => opening + offset * minute
    aggregate.add(match(at(0), 2, { seconds: 3600 }))
    aggregate.add(match(at(100), 1, { seconds: 4200 }))
    const before = habits(aggregate).year.sessions
    assert.deepEqual(habits(aggregate).year.sessions, before)
    assert.deepEqual(before.longest, {
        startedAt: at(100), lastMatchAt: at(100), games: 1, spanSeconds: 4200, estimatedEnd: true,
    })
    assert.deepEqual(before.afterWins, { observed: 0, continued: 0 })

    aggregate.add(match(at(110), 2, { seconds: 3000 }))
    aggregate.add(match(at(220), 3, { seconds: 600 }))
    aggregate.add(match(at(230), 4, { seconds: 3000 }))
    assert.deepEqual(habits(aggregate).year.sessions, {
        count: 3, mostGames: 2,
        longest: { startedAt: at(100), lastMatchAt: at(110), games: 2, spanSeconds: 3600, estimatedEnd: true },
        afterWins: { observed: 1, continued: 1 }, afterNonWins: { observed: 3, continued: 1 },
    })
    assert.deepEqual(before.afterWins, { observed: 0, continued: 0 })
})
