import assert from 'node:assert/strict'
import test from 'node:test'
import {
    VnRiotRateLimit,
    createVnRiotClient,
    discoverVnCandidates,
    fetchVnDetails,
    normalizeVnMatch,
} from '../convex/vnMetaRiot.ts'

const GAME_TIME = 1_797_000_001_000
const SCOPE = { setKey: 'TFTSet19', oldestGameAt: GAME_TIME - 1_000, newestGameAt: GAME_TIME + 1_000 }
const COHORTS = new Set(['iron-silver', 'gold-platinum'])
const noPause = async () => {}

function rankedMatch(id = 'VN2_100') {
    return {
        metadata: { match_id: id, participants: ['never store this PUUID'] },
        info: {
            game_datetime: GAME_TIME,
            game_version: 'TFT Unreal Version ?.?.?.?',
            tft_set_number: 19,
            queue_id: 1100,
            participants: Array.from({ length: 8 }, (_, i) => ({
                placement: 8 - i,
                puuid: `private-puuid-${i}`,
                riotIdGameName: `Player ${i}`,
                units: [{ character_id: 'DA_19_Nami', itemNames: ['TFT_Item_TearOfTheGoddess'] }],
                traits: [{ name: 'DA_19_Trait', style: 2, num_units: 3 }, { name: 'DA_19_Inactive' }],
            })),
        },
    }
}

test('projects a complete VN ranked lobby to eight anonymous boards, not just the seeded accounts', () => {
    const result = normalizeVnMatch('VN2_100', rankedMatch(), COHORTS, {
        ...SCOPE,
        resolveItemKey: id => id === 'tft_item_tearofthegoddess' ? 'da_component_tear' : id,
    })
    assert.deepEqual(result, {
        id: 'VN2_100',
        setKey: 'TFTSet19',
        gameDateTime: GAME_TIME,
        cohorts: [...COHORTS],
        boards: Array.from({ length: 8 }, (_, i) => ({
            placement: i + 1,
            units: [{ id: 'da_19_nami', items: ['da_component_tear'] }],
            traits: [{ id: 'da_19_trait', style: 2, numUnits: 3 }],
        })),
    })
})

test('excludes wrong-region, wrong-queue, wrong-set, expired and incomplete lobbies without retaining partial boards', () => {
    const excluded = [
        rankedMatch('SG2_100'),
        rankedMatch(),
        rankedMatch(),
        rankedMatch(),
        rankedMatch(),
        rankedMatch(),
        rankedMatch(),
    ]
    excluded[1].info.queue_id = 1090
    excluded[2].info.tft_set_number = 18
    excluded[3].info.game_datetime = SCOPE.oldestGameAt - 1
    excluded[4].info.participants.pop()
    excluded[5].info.participants[0].placement = 7
    excluded[6].info.participants[0].units = [{}]
    for (const data of excluded) {
        assert.equal(normalizeVnMatch(data.metadata.match_id, data, COHORTS, SCOPE), null)
    }
})

test('balances the request budget, attributes overlapping lobbies, and skips already inspected match details', async () => {
    const calls = []
    let ladderPages = 0
    const riot = createVnRiotClient('fixture-key', async raw => {
        const url = new URL(raw)
        calls.push(url)
        if (url.hostname.startsWith('vn2.')) {
            const entries = [0, 1].map(i => ({ puuid: `${ladderPages * 2 + i}` }))
            ladderPages++
            return Response.json(url.pathname.includes('/entries/') ? entries : { entries })
        }
        if (url.pathname.endsWith('/ids')) {
            const account = Number(url.pathname.split('/').at(-2))
            return Response.json(['VN2_100', 'VN2_101', 'VN2_102', 'SG2_123', ...[1, 2, 3, 4].map(i => `VN2_${200 + 4 * account + i}`)])
        }
        return Response.json(rankedMatch(url.pathname.split('/').at(-1)))
    }, noPause)
    const { candidates, seedCount } = await discoverVnCandidates(riot.get, 10, SCOPE.oldestGameAt, SCOPE.newestGameAt)
    assert.equal(seedCount, 12)
    assert.deepEqual(candidates.get('VN2_100'), new Set(['iron-silver', 'gold-platinum', 'emerald-plus']))
    const { matches } = await fetchVnDetails(riot.get, candidates, new Map([['VN2_101', {}]]), new Set(['VN2_102']), SCOPE)
    assert.equal(calls.length, 42)
    assert.equal(matches.length, 24)
    assert.ok(calls.some(url => url.pathname === '/tft/league/v1/challenger'))
    assert.ok(!calls.some(url => /\/(?:VN2_101|VN2_102|SG2_123)$/.test(url.pathname)))
    assert.deepEqual(new Set(matches.slice(1, 4).flatMap(match => match.cohorts)), new Set(['iron-silver', 'gold-platinum', 'emerald-plus']))
})

test('throws on a throttle mid-batch and will not make another request afterwards', async () => {
    const calls = []
    const riot = createVnRiotClient('fixture-key', async raw => {
        calls.push(raw)
        return calls.length === 1 ? Response.json(rankedMatch())
            : new Response(null, { status: 429, headers: { 'Retry-After': '137' } })
    }, noPause)
    const candidates = new Map(['VN2_100', 'VN2_101', 'VN2_102'].map(id => [id, COHORTS]))
    const isRateLimited = error => error instanceof VnRiotRateLimit && error.retryAfterMs === 137_000
    await assert.rejects(fetchVnDetails(riot.get, candidates, new Map(), new Set(), SCOPE), isRateLimited)
    await assert.rejects(riot.get('vn2', '/another-request'), isRateLimited)
    assert.deepEqual(calls.map(raw => new URL(raw).pathname), ['/tft/match/v1/matches/VN2_100', '/tft/match/v1/matches/VN2_101'])
})
