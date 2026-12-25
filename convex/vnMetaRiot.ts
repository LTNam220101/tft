import type { MetaBoard, MetaMatch, SampleCohort } from './vnMetaModel'

export const VN_META_INTERVAL_HOURS = 12
export const VN_META_INTERVAL_MS = VN_META_INTERVAL_HOURS * 60 * 60 * 1000
export const VN_META_MAX_DETAILS = 24

const SEEDS_PER_PAGE = 2
const IDS_PER_SEED = 8
const REQUEST_GAP_MS = 150
const REQUEST_TIMEOUT_MS = 8_000
const MAX_MATCH_BYTES = 24 * 1024
const VN_MATCH_ID = /^VN2_\d+$/
const GAME_KEY = /^[a-z\d_]+$/i
const DIVISIONS = ['I', 'II', 'III', 'IV']
const COHORTS: Array<SampleCohort> = ['iron-silver', 'gold-platinum', 'emerald-plus']

function entryPaths(tiers: Array<string>) {
    return tiers.flatMap(tier => DIVISIONS.map(division => `/tft/league/v1/entries/${tier}/${division}?page=1`))
}

const ladders: Record<SampleCohort, Array<string>> = {
    'iron-silver': entryPaths(['IRON', 'BRONZE', 'SILVER']),
    'gold-platinum': entryPaths(['GOLD', 'PLATINUM']),
    'emerald-plus': [
        ...entryPaths(['EMERALD', 'DIAMOND']),
        '/tft/league/v1/master',
        '/tft/league/v1/grandmaster',
        '/tft/league/v1/challenger',
    ],
}

type RiotGet = <T>(host: 'vn2' | 'sea', path: string, allowNotFound?: boolean) => Promise<T | null>

export class VnRiotRateLimit extends Error {
    readonly retryAfterMs: number

    constructor(retryAfterMs: number) {
        super('Riot rate limited the VN meta collection.')
        this.retryAfterMs = retryAfterMs
    }
}

export function createVnRiotClient(
    apiKey: string,
    send: typeof fetch = fetch,
    pause = () => new Promise<void>(resolve => setTimeout(resolve, REQUEST_GAP_MS)),
) {
    let requests = 0
    let rateLimit: VnRiotRateLimit | undefined
    const get: RiotGet = async <T>(host: 'vn2' | 'sea', path: string, allowNotFound = false) => {
        if (rateLimit) throw rateLimit
        if (requests > 0) await pause()
        requests++
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
        try {
            let response: Response
            try {
                response = await send(`https://${host}.api.riotgames.com${path}`, {
                    headers: { 'X-Riot-Token': apiKey },
                    redirect: 'error',
                    signal: controller.signal,
                })
            } catch {
                // Fetch errors may contain the request URL and its PUUID.
                throw new Error(`Could not reach Riot's ${host} API.`)
            }
            if (response.status === 429) {
                const retryAfter = response.headers.get('Retry-After')
                const delay = retryAfter && /^\d+$/.test(retryAfter)
                    ? Number(retryAfter) * 1000
                    : retryAfter ? Date.parse(retryAfter) - Date.now() : 0
                rateLimit = new VnRiotRateLimit(Number.isSafeInteger(delay) ? Math.max(0, delay) : 0)
                throw rateLimit
            }
            if (response.status === 404 && allowNotFound) return null
            if (!response.ok) throw new Error(`Riot's ${host} API returned HTTP ${response.status}.`)
            try {
                const data = await response.json() as T | null
                if (data !== null) return data
            } catch {
                // Do not surface upstream response bodies in logs.
            }
            throw new Error(`Riot's ${host} API returned unreadable data.`)
        } finally {
            clearTimeout(timer)
        }
    }
    return { get, requestCount: () => requests }
}

type LadderEntry = { puuid?: string }
type RiotLeague = Array<LadderEntry> | { entries?: Array<LadderEntry> }

export async function discoverVnCandidates(get: RiotGet, slot: number, oldestGameAt: number, newestGameAt: number) {
    const usedSeeds = new Set<string>()
    const histories = new Map<SampleCohort, Array<Array<string>>>()
    const query = `startTime=${Math.floor(oldestGameAt / 1000)}&endTime=${Math.ceil(newestGameAt / 1000)}&count=${IDS_PER_SEED}`
    for (const cohort of COHORTS) {
        const sources = ladders[cohort]
        const cohortHistories: Array<Array<string>> = []
        histories.set(cohort, cohortHistories)
        for (const offset of [0, Math.floor(sources.length / 2)]) {
            const index = slot + offset
            const league = await get<RiotLeague>('vn2', sources[index % sources.length])
            const entries = Array.isArray(league) ? league : league?.entries
            if (!Array.isArray(entries)) throw new Error('Riot returned an unreadable VN TFT ladder.')
            const start = Math.floor(index / sources.length) * SEEDS_PER_PAGE
            for (let i = 0; i < entries.length && i < SEEDS_PER_PAGE; i++) {
                const puuid = entries[(start + i) % entries.length]?.puuid
                if (!puuid || usedSeeds.has(puuid)) continue
                usedSeeds.add(puuid)
                const ids = await get<Array<string>>('sea', `/tft/match/v1/matches/by-puuid/${encodeURIComponent(puuid)}/ids?${query}`, true)
                if (ids === null) continue
                if (!Array.isArray(ids)) throw new Error('Riot returned an unreadable VN TFT match history.')
                cohortHistories.push(ids)
            }
        }
    }

    // Newest IDs from each account first, interleaved across all three bands so the detail cap
    // does not get spent entirely on the first band. A lobby can receive multiple source labels.
    const candidates = new Map<string, Set<SampleCohort>>()
    for (let historyIndex = 0; historyIndex < IDS_PER_SEED; historyIndex++) {
        for (let seed = 0; seed < 2 * SEEDS_PER_PAGE; seed++) {
            for (const cohort of COHORTS) {
                const id = histories.get(cohort)?.[seed]?.[historyIndex]
                if (typeof id !== 'string' || !VN_MATCH_ID.test(id)) continue
                let cohorts = candidates.get(id)
                if (!cohorts) candidates.set(id, cohorts = new Set())
                cohorts.add(cohort)
            }
        }
    }
    return { candidates, seedCount: usedSeeds.size }
}

type RiotUnit = { character_id?: string; itemNames?: Array<string> }
type RiotTrait = { name?: string; style?: number; num_units?: number }
type RiotParticipant = { placement?: number; units?: Array<RiotUnit | null>; traits?: Array<RiotTrait | null> }
type RiotMatch = {
    metadata?: { match_id?: string }
    info?: {
        game_datetime?: number
        queue_id?: number
        queueId?: number
        tft_set_core_name?: string
        tft_set_number?: number
        participants?: Array<RiotParticipant | null>
    }
}

type MatchScope = {
    setKey: string
    oldestGameAt: number
    newestGameAt: number
    resolveItemKey?: (id: string) => string
}

function gameKey(value: string | undefined): string | undefined {
    return typeof value === 'string' && value.length <= 128 && GAME_KEY.test(value) ? value.toLowerCase() : undefined
}

export function normalizeVnMatch(id: string, data: RiotMatch, cohorts: Set<SampleCohort>, scope: MatchScope): MetaMatch | null {
    const info = data.info
    if (!VN_MATCH_ID.test(id) || data.metadata?.match_id !== id || !info || (info.queue_id || info.queueId) !== 1100) return null
    const core = /^tftset([1-9]\d*)$/i.exec(info.tft_set_core_name?.trim() ?? '')
    const setKey = `TFTSet${core?.[1] ?? info.tft_set_number}`
    const gameDateTime = info.game_datetime
    if (setKey !== scope.setKey || typeof gameDateTime !== 'number' || !Number.isSafeInteger(gameDateTime) ||
        gameDateTime < scope.oldestGameAt || gameDateTime > scope.newestGameAt ||
        !Array.isArray(info.participants) || info.participants.length !== 8) return null

    const boards = new Array<MetaBoard>(8)
    for (const player of info.participants) {
        if (!player) return null
        const placement = player.placement
        if (typeof placement !== 'number' || !Number.isInteger(placement) || placement < 1 || placement > 8 || boards[placement - 1]) return null
        const units: MetaBoard['units'] = []
        for (const unit of player.units ?? []) {
            if (!unit) continue
            const unitId = gameKey(unit.character_id)
            if (!unitId) continue
            const items: Array<string> = []
            for (const item of unit.itemNames ?? []) {
                const itemId = gameKey(item)
                if (itemId) items.push(scope.resolveItemKey?.(itemId) ?? itemId)
            }
            units.push({ id: unitId, items })
        }
        if (!units.length) return null
        const traits: MetaBoard['traits'] = []
        for (const trait of player.traits ?? []) {
            if (!trait) continue
            const traitId = gameKey(trait.name)
            const { style = 0, num_units: numUnits = 0 } = trait
            if (traitId && Number.isInteger(style) && style > 0 && Number.isInteger(numUnits) && numUnits >= 0) {
                traits.push({ id: traitId, style, numUnits })
            }
        }
        boards[placement - 1] = { placement, units, traits }
    }
    const match = { id, setKey, gameDateTime, cohorts: [...cohorts], boards }
    // Hard bound for a normalized record before it enters the retained aggregation pool.
    return JSON.stringify(match).length <= MAX_MATCH_BYTES ? match : null
}

export async function fetchVnDetails(
    get: RiotGet,
    candidates: Map<string, Set<SampleCohort>>,
    existing: ReadonlyMap<string, MetaMatch>,
    ignoredIds: ReadonlySet<string>,
    scope: MatchScope,
) {
    const matches: Array<MetaMatch> = []
    const rejectedIds: Array<string> = []
    let detailRequests = 0
    for (const [id, cohorts] of candidates) {
        if (existing.has(id) || ignoredIds.has(id)) continue
        if (detailRequests === VN_META_MAX_DETAILS) break
        detailRequests++
        const data = await get<RiotMatch>('sea', `/tft/match/v1/matches/${id}`, true)
        if (!data) continue // A not-yet-readable detail can still appear in a later run.
        const match = normalizeVnMatch(id, data, cohorts, scope)
        if (match) matches.push(match)
        else rejectedIds.push(id)
    }
    return { matches, rejectedIds }
}
