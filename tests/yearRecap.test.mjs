import assert from 'node:assert/strict'
import test from 'node:test'
import { createYearRecapRiot, riotRateLimitDelay } from '../convex/riotPlayer.ts'
import { createRecapAccumulator } from '../convex/yearRecapAggregate.ts'
import { RECAP_END, RECAP_PAGE_SIZE, RECAP_START } from '../convex/yearRecapModel.ts'

const puuid = 'test/puuid'
const first = Date.parse('2026-01-01T00:00:00Z')
const last = Date.parse('2026-12-31T23:59:59.999Z')

function board({ at = first, placement = 5, units = [], ...rest } = {}) {
    return { info: {
        game_datetime: at, game_version: 'Version 16.5.85 (Public)', tft_set_core_name: 'TFTSet16', queue_id: 1100, game_length: 2300.75,
        participants: [
            { puuid: 'other', placement: 1, units: [{ character_id: 'not-ours', tier: 3 }] },
            { puuid, placement, units, time_eliminated: 1517.25, ...rest },
        ],
    } }
}

function fixture() {
    const calls = []
    const details = {
        start: board({ units: [
            { character_id: 'TFT16_Ahri', tier: 3, itemNames: ['TFT_Item_HextechGunblade', 'TFT_Item_Deathblade', 'TFT_Item_Deathblade'], items: [17] },
            { character_id: 'TFT16_Ahri', tier: 1, items: [17] },
        ], traits: [{ name: 'TFT16_Arcana', style: 2 }, { name: 'TFT16_Unlit', style: 0 }], total_damage_to_players: 72,
            level: 8, last_round: 29, gold_left: 0 }),
        end: board({ at: last, placement: 1, time_eliminated: undefined }),
        old: board({ at: first - 1 }),
        future: board({ at: last + 1 }),
        invalid: board({ placement: 0 }),
        wrongPlayer: board({ puuid: 'not-the-player' }),
    }
    const riot = createYearRecapRiot('fixture-key', 'vn2', async input => {
        const url = new URL(input)
        calls.push(url)
        if (url.pathname.startsWith('/riot/account/')) return Response.json({ puuid })
        if (url.pathname.endsWith('/ids')) {
            const offset = Number(url.searchParams.get('start'))
            return Response.json(offset ? ['end'] : Array.from({ length: RECAP_PAGE_SIZE }, (_, i) => `M${i}`))
        }
        const id = url.pathname.split('/').at(-1)
        if (id === 'limited') return new Response(null, { status: 429, headers: { 'Retry-After': '120' } })
        return id in details ? Response.json(details[id]) : new Response(null, { status: 404 })
    })
    return { riot, calls }
}

test('list requests preserve the year window and routing past the first page', async () => {
    const { riot, calls } = fixture()
    assert.equal(await riot.resolve('A Player', 'VN2'), puuid)
    assert.equal(calls[0].hostname, 'asia.api.riotgames.com')
    assert.match(calls[0].pathname, /A%20Player\/VN2$/)
    assert.equal((await riot.list(puuid, 0, RECAP_PAGE_SIZE, RECAP_START, RECAP_END)).length, RECAP_PAGE_SIZE)
    assert.deepEqual(await riot.list(puuid, RECAP_PAGE_SIZE, RECAP_PAGE_SIZE, RECAP_START, RECAP_END), ['end'])
    for (const [page, call] of calls.slice(1).entries()) {
        assert.equal(call.hostname, 'sea.api.riotgames.com')
        assert.match(call.pathname, /by-puuid\/test%2Fpuuid\/ids$/)
        assert.equal(call.searchParams.get('start'), String(page * RECAP_PAGE_SIZE))
        assert.equal(call.searchParams.get('startTime'), String(first / 1000))
        assert.equal(call.searchParams.get('endTime'), String((last + 1) / 1000))
    }
})

test('recap uses only the requested player and the half-open UTC year', async () => {
    const { riot } = fixture()
    const match = id => riot.match(puuid, id, RECAP_START, RECAP_END)
    assert.deepEqual(await match('start'), {
        matchId: 'start', at: first, placement: 5, seconds: 1517.25, winSeconds: null, damage: 72,
        setKey: 'TFTSet16', queueId: 1100, patch: '16.5', traits: ['tft16_arcana'],
        units: [{ id: 'tft16_ahri', tier: 3, equipped: 3 }, { id: 'tft16_ahri', tier: 1, equipped: 1 }],
        items: ['tft_item_hextechgunblade', 'tft_item_deathblade', '17'],
        details: { loadouts: [{ id: 'tft16_ahri', itemIds: ['tft_item_hextechgunblade', 'tft_item_deathblade', 'tft_item_deathblade'] }],
            level: 8, lastRound: 29, goldLeft: 0 },
    })
    assert.equal((await match('end')).winSeconds, 2300.75)
    for (const id of ['old', 'future']) assert.equal(await match(id), 'outside')
    for (const id of ['not-found', 'invalid', 'wrongPlayer']) assert.equal(await match(id), null)
    await assert.rejects(match('limited'), error => riotRateLimitDelay(error, first) === 120_000)
})

const core = [
    { id: 'tft16_ahri', tier: 3, equipped: 2 },
    { id: 'tft16_teemo', tier: 2, equipped: 3 },
    { id: 'tft16_poppy', tier: 2, equipped: 1 },
    { id: 'tft16_ahri', tier: 1, equipped: 1 },
]
const secondCore = core.map((unit, i) => i === 2 ? { ...unit, id: 'tft16_zoe' } : unit)

function loadMatch(at, placement, overrides = {}) {
    return {
        matchId: String(at), at, placement, queueId: 1100, setKey: 'TFTSet16', patch: '16.5',
        seconds: 1400, winSeconds: placement === 1 ? 1500 : null, damage: null, units: core,
        traits: ['tft16_arcana', 'tft16_arcana'], items: ['tft_item_hextechgunblade'], ...overrides,
    }
}

test('aggregates activity, streaks and distinct final-board units with catalog labels', () => {
    const acc = createRecapAccumulator()
    acc.add(loadMatch(first, 1, { damage: 56 }))
    acc.add(loadMatch(first + 3_600_000, 1, { winSeconds: 1440 }))
    acc.add(loadMatch(first + 86_400_000, 8, { seconds: null, damage: 71 }))
    acc.add(loadMatch(last - 60_000, 6, { units: secondCore, setKey: 'TFTSet19', queueId: 1160 }))
    acc.add(loadMatch(last, 4, { units: secondCore, queueId: 1160 }))
    const { summary: report } = acc.finish([{
        setKey: 'TFTSet16', champions: [{ key: 'TFT16_Ahri', name: 'Ahri', iconPath: '/ahri.png' }], items: [], traits: [],
    }])
    assert.deepEqual(report.placements, [2, 0, 0, 1, 0, 1, 0, 1])
    assert.deepEqual(report.months, [3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2])
    assert.equal(report.activeDays, 3)
    assert.deepEqual(report.busiestDay, { date: '2026-01-01', games: 2 })
    assert.deepEqual(report.queues, [{ queueId: 1100, games: 3 }, { queueId: 1160, games: 2 }])
    assert.equal(report.topFour, 3)
    assert.equal(report.durationSeconds, 5600)
    assert.equal(report.timedGames, 4)
    assert.equal(report.winStreak, 2)
    assert.equal(report.bottomFourStreak, 2)
    assert.deepEqual(report.fastestWin, { at: first + 3_600_000, seconds: 1440 })
    assert.deepEqual(report.mostDamage, { at: first + 86_400_000, damage: 71, placement: 8 })
    assert.deepEqual(report.units[0], { id: 'tft16_ahri', name: 'Ahri', iconPath: '/ahri.png', setKey: 'TFTSet16', games: 4, avgPlacement: 3.5, threeStars: 4 })
    assert.equal(report.traits[0].games, 4)
    assert.equal(report.signatureComp.games, 3)
    assert.equal(report.bestComp.avgPlacement, 10 / 3)
    assert.deepEqual(report.bestComp.units.map(unit => unit.id), ['tft16_ahri', 'tft16_poppy', 'tft16_teemo'])
})

test('empty histories and one-off comps cannot acquire fictional records', () => {
    const acc = createRecapAccumulator()
    const { summary: empty, bySet } = acc.finish([])
    assert.deepEqual(bySet, [])
    assert.equal(empty.firstGameAt, null)
    assert.equal(empty.busiestDay, null)
    assert.deepEqual(empty.units, [])
    acc.add(loadMatch(first, 1, { seconds: null, winSeconds: null }))
    const { summary: single } = acc.finish([])
    assert.equal(single.wins, 1)
    assert.equal(single.fastestWin, null)
    assert.equal(single.signatureComp.games, 1)
    assert.equal(single.bestComp, null)
})

test('whole-year and per-set summaries use the same matches without mixing their stats', () => {
    const acc = createRecapAccumulator()
    acc.add(loadMatch(first, 1))
    acc.add(loadMatch(first + 3_600_000, 8, { setKey: 'TFTSet19', queueId: 1160, units: secondCore, seconds: null }))
    acc.add(loadMatch(first + 7_200_000, 1))
    acc.add(loadMatch(last, 4, { setKey: null, units: [] }))
    const { summary, bySet } = acc.finish([])
    assert.deepEqual(bySet.map(set => set.setKey), ['TFTSet16', 'TFTSet19', null])
    const [early, late, unknown] = bySet.map(set => set.summary)
    assert.equal(summary.games, 4)
    assert.equal(summary.activeDays, 2)
    assert.equal(summary.winStreak, 1)
    assert.deepEqual([early.games, early.wins, early.winStreak, early.durationSeconds], [2, 2, 2, 2800])
    assert.deepEqual(late.placements, [0, 0, 0, 0, 0, 0, 0, 1])
    assert.deepEqual(late.queues, [{ queueId: 1160, games: 1 }])
    assert.equal(late.timedGames, 0)
    assert.equal(early.signatureComp.setKey, 'TFTSet16')
    assert.equal(late.signatureComp.setKey, 'TFTSet19')
    assert.equal(unknown.months[11], 1)
    assert.equal(unknown.signatureComp, null)
})
