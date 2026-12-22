import { ConvexError } from "convex/values";
import type { RankPoint, TrackedIdentity } from "./rankHistoryModel";
import type { RecapMatch } from "./yearRecapModel";

// Account-V1 accepts any account on its three clusters; Match-V1 uses the platform's cluster.
const matchRegions: Record<string, string> = {
    vn2: "sea", sg2: "sea", ph2: "sea", tw2: "sea", th2: "sea", oc1: "sea",
    kr: "asia", jp1: "asia",
    na1: "americas", br1: "americas", la1: "americas", la2: "americas",
    euw1: "europe", eun1: "europe", tr1: "europe", ru: "europe", me1: "europe",
};
const PAGE_SIZE = 20;
const MAX_MATCHES = 100;
const DETAIL_CONCURRENCY = 4;

type RiotAccount = { puuid: string; gameName: string; tagLine: string };
type RiotSummoner = { profileIconId: number; summonerLevel: number };
type RankedTFT = { tier: string; rank: string; leaguePoints: number; wins: number; losses: number };
type RiotLeagueEntry = RankedTFT & { queueType: string };

type RiotMatchUnit = {
    character_id: string;
    tier?: number;
    itemNames?: Array<string>;
    items?: Array<number>;
};
type RiotMatchParticipant = {
    puuid: string;
    placement?: number;
    level?: number;
    last_round?: number;
    total_damage_to_players?: number;
    time_eliminated?: number;
    gold_left?: number;
    units?: Array<RiotMatchUnit>;
    traits?: Array<{ name: string; num_units?: number; style?: number }>;
};
type RiotMatchInfo = {
    game_datetime?: number;
    game_length?: number;
    game_version?: string;
    tft_set_core_name?: string;
    tft_set_number?: number;
    queue_id?: number;
    queueId?: number;
    participants: Array<RiotMatchParticipant>;
};

type MatchItem = { id: string; name?: string; iconPath?: string };
export interface MatchUnit {
    id: string;
    tier: number;
    cost?: number;
    name?: string;
    iconPath?: string;
    items: Array<MatchItem>;
}

export interface MatchTrait {
    name: string;
    displayName: string;
    style: number;
    numUnits: number;
    iconPath?: string;
}

export interface MatchParticipant {
    puuid: string;
    placement: number;
    level: number;
    lastRound: number;
    goldLeft: number;
    damageDealt: number;
    units: Array<MatchUnit>;
    traits: Array<MatchTrait>;
}

export interface MatchEntry {
    id: string;
    gameDateTime: number;
    setKey: string | null;
    patch: string | null;
    queueId: number | null;
    player: MatchParticipant;
    participants: Array<MatchParticipant>;
}

export interface PlayerAnalysisResult {
    account: RiotAccount;
    summoner: RiotSummoner | null;
    rankedTFT: RankedTFT | null;
    matches: Array<MatchEntry>;
    nextStart: number | null;
    endTime: number;
    skipped: number;
}

type CatalogRow = { key?: string; name?: string; iconPath?: string };
type CatalogItem = CatalogRow & { nameId?: string; isComponent?: boolean };
export type MatchCatalog = {
    setKey: string;
    champions: Array<CatalogRow & { cost?: number }>;
    traits: Array<CatalogRow>;
    items: Array<CatalogItem>;
};

type RequestOptions = { optional: true } | { notFound: string | null };
type RiotGet = <T>(host: string, path: string, policy: RequestOptions) => Promise<T | null>;

export class RiotResponseError extends ConvexError<string> {
    readonly status: number;
    readonly retryAfter: string | null;

    constructor(message: string, status: number, retryAfter: string | null = null) {
        super(message);
        this.status = status;
        this.retryAfter = retryAfter;
    }
}

function createRiotClient(apiKey: string, fetchRiot: typeof fetch, timeoutMs?: number): RiotGet {
    const baseOptions: RequestInit = { headers: { "X-Riot-Token": apiKey }, redirect: "error" };
    async function request<T>(host: string, path: string, policy: RequestOptions, options: RequestInit): Promise<T | null> {
        let response: Response;
        try {
            response = await fetchRiot(`https://${host}.api.riotgames.com${path}`, options);
        } catch {
            if ("optional" in policy) return null;
            throw new ConvexError("Could not reach Riot. Please try again later.");
        }
        if (!response.ok) {
            if ("optional" in policy) return null;
            switch (response.status) {
                case 401:
                case 403:
                    throw new RiotResponseError("The Riot API key is invalid, expired, or lacks access.", response.status);
                case 429:
                    throw new RiotResponseError("Riot rate limit reached. Please try again later.", 429, response.headers.get("Retry-After"));
                case 404:
                    if (policy.notFound === null) return null;
                    throw new RiotResponseError(policy.notFound, 404);
                default:
                    throw new ConvexError("Riot could not provide the requested TFT data. Please try again later.");
            }
        }
        try {
            const data = await response.json() as T;
            if (data === null) throw new Error("Empty Riot response");
            return data;
        } catch {
            if ("optional" in policy) return null;
            throw new ConvexError("Riot returned unreadable TFT data. Please try again later.");
        }
    }
    return async function get<T>(host: string, path: string, policy: RequestOptions): Promise<T | null> {
        if (timeoutMs === undefined) return request<T>(host, path, policy, baseOptions);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
            return await request<T>(host, path, policy, { ...baseOptions, signal: controller.signal });
        } finally {
            clearTimeout(timer);
        }
    };
}

export function isTftPlatform(platform: string): boolean {
    return Object.prototype.hasOwnProperty.call(matchRegions, platform);
}

function riotMatchRegion(platform: string): string {
    if (!isTftPlatform(platform)) {
        throw new ConvexError("Choose a supported TFT platform.");
    }
    return matchRegions[platform];
}

async function resolveRiotAccount(get: RiotGet, matchRegion: string, name: string, tag: string): Promise<RiotAccount> {
    const accountRegion = matchRegion === "sea" ? "asia" : matchRegion;
    const account = await get<RiotAccount>(accountRegion,
        `/riot/account/v1/accounts/by-riot-id/${encodeURIComponent(name)}/${encodeURIComponent(tag)}`,
        { notFound: "No player found for that Riot ID." });
    if (!account?.puuid) throw new ConvexError("Riot did not return a player for that Riot ID.");
    return account;
}

function getRiotTftLeagues(get: RiotGet, platform: string, encodedPuuid: string, policy: RequestOptions) {
    return get<Array<RiotLeagueEntry>>(platform, `/tft/league/v1/by-puuid/${encodedPuuid}`, policy);
}

const RANK_REQUEST_TIMEOUT_MS = 8_000;
const MIN_RIOT_RETRY_MS = 60_000;
const RANK_TIER = /^(IRON|BRONZE|SILVER|GOLD|PLATINUM|EMERALD|DIAMOND|MASTER|GRANDMASTER|CHALLENGER)$/;
const RANK_DIVISION = /^(I|II|III|IV)$/;

function decodeTftRank(input: unknown): RankPoint["rank"] {
    const unreadable = () => new ConvexError("Riot returned unreadable TFT rank data. Please try again later.");
    if (!Array.isArray(input)) throw unreadable();
    let rank: RankPoint["rank"] = null;
    for (const entry of input) {
        if (!entry || typeof entry.queueType !== "string" || !entry.queueType) throw unreadable();
        if (entry.queueType !== "RANKED_TFT") continue;
        const { tier, rank: division, leaguePoints: lp } = entry;
        if (rank || typeof tier !== "string" || !RANK_TIER.test(tier) || typeof division !== "string" ||
            !RANK_DIVISION.test(division) || !Number.isSafeInteger(lp) || lp < 0) throw unreadable();
        rank = { tier, division, lp };
    }
    // Only a successful, well-formed list without the standard ranked queue confirms unranked.
    return rank;
}

export function riotRateLimitDelay(error: unknown, now: number): number | undefined {
    if (!(error instanceof RiotResponseError) || error.status !== 429) return undefined;
    const header = error.retryAfter?.trim();
    const delay = header && /^\d+$/.test(header) ? Number(header) * 1000 : header ? Date.parse(header) - now : 0;
    return Math.max(MIN_RIOT_RETRY_MS, Number.isSafeInteger(now + delay) ? delay : 0);
}

export function createRankHistoryRiot(apiKey: string, send: typeof fetch = fetch) {
    const get = createRiotClient(apiKey, send, RANK_REQUEST_TIMEOUT_MS);
    return {
        async resolve(gameName: string, tagLine: string, platform: string): Promise<TrackedIdentity> {
            const account = await resolveRiotAccount(get, riotMatchRegion(platform), gameName, tagLine);
            if (typeof account.puuid !== "string" || typeof account.gameName !== "string" || !account.gameName.trim() ||
                typeof account.tagLine !== "string" || !account.tagLine.trim()) {
                throw new ConvexError("Riot returned an incomplete Riot ID. Please try again later.");
            }
            return { puuid: account.puuid, name: account.gameName, tag: account.tagLine, platform };
        },
        async rank(platform: string, puuid: string): Promise<RankPoint["rank"]> {
            const entries = await getRiotTftLeagues(get, platform, encodeURIComponent(puuid), {
                notFound: "Riot could not find that TFT player on this platform. Check the selected platform.",
            });
            return decodeTftRank(entries);
        },
    };
}

function positiveInteger(value?: number): value is number {
    return value !== undefined && Number.isSafeInteger(value) && value > 0;
}

function getSetKey(info: RiotMatchInfo): string | null {
    const core = /^tftset([1-9][0-9]*)$/i.exec(info.tft_set_core_name?.trim() ?? "");
    if (core) return `TFTSet${core[1]}`;
    return positiveInteger(info.tft_set_number) ? `TFTSet${info.tft_set_number}` : null;
}

function matchPatch(info: RiotMatchInfo) {
    return /^(?:version\s+)?(\d+\.\d+)(?:[.\s]|$)/i.exec(info.game_version?.trim() ?? "")?.[1] ?? null;
}

function matchQueue(info: RiotMatchInfo) {
    return positiveInteger(info.queue_id) ? info.queue_id : positiveInteger(info.queueId) ? info.queueId : null;
}

function finiteNumber(value: unknown, min: number) {
    return typeof value === "number" && Number.isFinite(value) && value >= min ? value : null;
}

function nonNegativeInteger(value: number | undefined) {
    return value === 0 || positiveInteger(value) ? value : null;
}

export function createYearRecapRiot(apiKey: string, platform: string, send: typeof fetch = fetch) {
    const region = riotMatchRegion(platform);
    const get = createRiotClient(apiKey, send, 8_000);
    return {
        async resolve(name: string, tag: string) {
            const { puuid } = await resolveRiotAccount(get, region, name, tag);
            if (typeof puuid !== "string") throw new ConvexError("Riot returned an incomplete account.");
            return puuid;
        },
        async list(puuid: string, start: number, count: number, startTime: number, endTime: number): Promise<Array<string>> {
            const ids = await get<Array<string>>(region,
                `/tft/match/v1/matches/by-puuid/${encodeURIComponent(puuid)}/ids?start=${start}&count=${count}&startTime=${startTime}&endTime=${endTime}`,
                { notFound: "Riot could not find TFT history on this platform. Check the selected server." });
            if (!Array.isArray(ids) || ids.length > count || ids.some(id => typeof id !== "string" || !id)) {
                throw new ConvexError("Riot returned unreadable TFT match history.");
            }
            return ids;
        },
        async match(puuid: string, matchId: string, startTime: number, endTime: number): Promise<RecapMatch | "outside" | null> {
            const match = await get<{ info?: RiotMatchInfo }>(region,
                `/tft/match/v1/matches/${encodeURIComponent(matchId)}`, { notFound: null });
            const info = match?.info;
            if (!info || !positiveInteger(info.game_datetime)) return null;
            const at = info.game_datetime;
            if (at < startTime * 1000 || at >= endTime * 1000) return "outside";

            const player = Array.isArray(info.participants) ? info.participants.find(pt => pt.puuid === puuid) : undefined;
            const placement = player?.placement;
            if (!player || !positiveInteger(placement) || placement > 8) return null;

            const units: RecapMatch["units"] = [];
            const items = new Set<string>();
            const loadouts = player.units ? new Array<{ id: string; itemIds: Array<string> }>() : null;
            for (const unit of player.units ?? []) {
                if (!unit.character_id) continue;
                const id = unit.character_id.toLowerCase();
                const equipped = unit.itemNames?.length ? unit.itemNames : unit.items ?? [];
                const itemIds = equipped.length >= 3 ? new Array<string>() : null;
                for (const item of equipped) {
                    const itemId = typeof item === "number" ? String(item) : item.toLowerCase();
                    if (!itemId) continue;
                    items.add(itemId);
                    if (itemId !== "0") itemIds?.push(itemId);
                }
                units.push({ id, tier: unit.tier ?? 0, equipped: equipped.length });
                if (itemIds && itemIds.length >= 3) loadouts?.push({ id, itemIds });
            }
            const winSeconds = placement === 1 ? finiteNumber(info.game_length, 1) : null;
            return {
                matchId, at, placement, units, items: [...items], winSeconds,
                traits: (player.traits ?? []).filter(trait => trait.name && (trait.style ?? 0) > 0).map(trait => trait.name.toLowerCase()),
                seconds: finiteNumber(player.time_eliminated, 1) ?? winSeconds,
                damage: finiteNumber(player.total_damage_to_players, 0),
                setKey: getSetKey(info),
                queueId: matchQueue(info),
                patch: matchPatch(info),
                details: {
                    loadouts,
                    level: positiveInteger(player.level) ? player.level : null,
                    lastRound: positiveInteger(player.last_round) ? player.last_round : null,
                    goldLeft: nonNegativeInteger(player.gold_left),
                },
            };
        },
    };
}

function indexByKey<T extends CatalogRow>(rows: Array<T>) {
    const index = new Map<string, T>();
    for (const row of rows) {
        if (row.key) index.set(row.key.toLowerCase(), row);
    }
    return index;
}

// Equivalent identifiers used by the seeder for component, artifact, and radiant items.
export function itemAlias(id: string, isComponent = true): string | undefined {
    const artifact = /^(?:da_artifact_|tft_item_artifact_|tft(?:4|9)_item_ornn)(.+)$/.exec(id);
    if (artifact) return `artifact:${artifact[1]}`;
    const radiant = /^(?:da_|tft5_item_)(.+)radiant$/.exec(id);
    if (radiant) return `radiant:${radiant[1]}`;
    const component = /^da_component_(.+)$/.exec(id) ?? (isComponent ? /^tft_item_(.+)$/.exec(id) : null);
    if (component) return `component:${component[1]}`;
}

type CatalogIndex = {
    champions: Map<string, CatalogRow & { cost?: number }>;
    traits: Map<string, CatalogRow>;
    getItem: (id: string) => CatalogItem | null | undefined;
};

export function createCatalogIndex(catalog: MatchCatalog): CatalogIndex {
    const itemKeys = indexByKey(catalog.items);
    const itemNames = new Map<string, CatalogItem>();
    const itemAliases = new Map<string, CatalogItem | null>();
    for (const item of catalog.items) {
        const nameId = item.nameId?.toLowerCase();
        if (nameId) itemNames.set(nameId, item);
        const id = nameId ?? item.key?.toLowerCase();
        if (!id) continue;
        const alias = itemAlias(id, item.isComponent === true);
        if (!alias) continue;
        // Conflicting seeded aliases cannot tell us which item Riot meant.
        itemAliases.set(alias, itemAliases.has(alias) ? null : item);
    }
    return {
        champions: indexByKey(catalog.champions),
        traits: indexByKey(catalog.traits),
        getItem(id: string) {
            const key = id.toLowerCase();
            const exact = itemNames.get(key) ?? itemKeys.get(key);
            if (exact) return exact;
            const alias = itemAlias(key);
            return alias ? itemAliases.get(alias) : undefined;
        },
    };
}

function enrichParticipant(pt: RiotMatchParticipant, catalog?: CatalogIndex): MatchParticipant {
    return {
        puuid: pt.puuid,
        placement: pt.placement ?? 0,
        level: pt.level ?? 0,
        lastRound: pt.last_round ?? 0,
        goldLeft: pt.gold_left ?? 0,
        damageDealt: pt.total_damage_to_players ?? 0,
        units: (pt.units ?? []).map(unit => {
            const champ = catalog?.champions.get(unit.character_id.toLowerCase());
            // Legacy IDs carry no catalog key. Keep them visible rather than guessing the item.
            const items = unit.itemNames?.length ? unit.itemNames.map(id => {
                const item = catalog?.getItem(id);
                return { id, name: item?.name, iconPath: item?.iconPath };
            }) : (unit.items ?? []).map(id => ({ id: String(id) }));
            return { id: unit.character_id, tier: unit.tier ?? 0, cost: champ?.cost, name: champ?.name, iconPath: champ?.iconPath, items };
        }),
        traits: (pt.traits ?? []).map(trait => {
            const seeded = catalog?.traits.get(trait.name.toLowerCase());
            return { name: trait.name, displayName: seeded?.name ?? trait.name, style: trait.style ?? 0, numUnits: trait.num_units ?? 0, iconPath: seeded?.iconPath };
        }),
    };
}

type AnalysisArgs = {
    gameName: string;
    tagLine: string;
    platform?: string;
    start?: number;
    endTime?: number;
};

type RiotAdapter = {
    apiKey: string;
    fetch: typeof fetch;
    nowSeconds: number;
    loadCatalogs: (setKeys: Array<string>) => Promise<Array<MatchCatalog>>;
};

export async function loadPlayerAnalysis(
    { gameName, tagLine, platform = "vn2", start = 0, endTime }: AnalysisArgs,
    adapter: RiotAdapter,
): Promise<PlayerAnalysisResult> {
    const matchRegion = riotMatchRegion(platform);
    const name = gameName.trim();
    const tag = tagLine.trim();
    if (!name || !tag) throw new ConvexError("Enter both parts of the Riot ID.");
    if (!Number.isInteger(start) || start < 0 || start >= MAX_MATCHES || start % PAGE_SIZE !== 0) {
        throw new ConvexError("Invalid TFT match history page.");
    }
    const anchor = endTime ?? adapter.nowSeconds;
    if ((start > 0 && endTime === undefined) || !positiveInteger(anchor) || anchor > adapter.nowSeconds) {
        throw new ConvexError("Invalid TFT match history timestamp. Start from the first page.");
    }
    if (!adapter.apiKey) throw new ConvexError("The Riot API key is not configured.");

    const get = createRiotClient(adapter.apiKey, adapter.fetch);
    const account = await resolveRiotAccount(get, matchRegion, name, tag);
    const puuid = encodeURIComponent(account.puuid);
    const nextOffset = start + PAGE_SIZE;
    const count = nextOffset < MAX_MATCHES ? PAGE_SIZE + 1 : PAGE_SIZE;
    const ids = await get<Array<string>>(matchRegion,
        `/tft/match/v1/matches/by-puuid/${puuid}/ids?start=${start}&count=${count}&endTime=${anchor}`,
        { notFound: "Riot could not find TFT match history for that player on this platform." });
    if (!Array.isArray(ids)) throw new ConvexError("Riot returned unreadable TFT match history. Please try again later.");

    const pageLength = Math.min(ids.length, PAGE_SIZE);
    const loaded: Array<{ id: string; setKey: string | null; info: RiotMatchInfo }> = [];
    const setKeys = new Set<string>();
    for (let offset = 0; offset < pageLength; offset += DETAIL_CONCURRENCY) {
        const batch = [];
        for (let i = offset; i < Math.min(offset + DETAIL_CONCURRENCY, pageLength); i++) {
            const id = ids[i];
            batch.push(get<{ info?: RiotMatchInfo }>(matchRegion,
                `/tft/match/v1/matches/${encodeURIComponent(id)}`, { notFound: null }).then(match => {
                if (match === null) return null;
                const { info } = match;
                if (!info || !Array.isArray(info.participants) || !info.participants.some(pt => pt.puuid === account.puuid)) {
                    throw new ConvexError("Riot returned incomplete TFT match details. Please try again later.");
                }
                return { id, setKey: getSetKey(info), info };
            }));
        }
        for (const match of await Promise.all(batch)) {
            if (!match) continue;
            loaded.push(match);
            if (match.setKey) setKeys.add(match.setKey);
        }
    }

    // Let match history use the Riot request budget before attempting optional metadata.
    const optional = { optional: true } as const;
    const metadata = start === 0 ? Promise.all([
        get<RiotSummoner>(platform, `/tft/summoner/v1/summoners/by-puuid/${puuid}`, optional),
        getRiotTftLeagues(get, platform, puuid, optional),
    ]) : null;
    const catalogs = new Map<string, CatalogIndex>();
    if (setKeys.size) {
        for (const catalog of await adapter.loadCatalogs([...setKeys])) {
            catalogs.set(catalog.setKey, createCatalogIndex(catalog));
        }
    }
    const matches = loaded.map(({ id, info, setKey }): MatchEntry => {
        const catalog = setKey ? catalogs.get(setKey) : undefined;
        const participants = info.participants.map(pt => enrichParticipant(pt, catalog))
            .sort((a, b) => a.placement - b.placement);
        return {
            id,
            gameDateTime: info.game_datetime ?? 0,
            setKey,
            patch: matchPatch(info),
            queueId: matchQueue(info),
            player: participants.find(pt => pt.puuid === account.puuid)!,
            participants,
        };
    });
    const [summoner, leagues] = metadata ? await metadata : [null, null] as const;
    const ranked = Array.isArray(leagues) ? leagues.find(entry => entry.queueType === "RANKED_TFT") : null;
    return {
        account: { puuid: account.puuid, gameName: account.gameName, tagLine: account.tagLine },
        summoner: summoner && { profileIconId: summoner.profileIconId, summonerLevel: summoner.summonerLevel },
        rankedTFT: ranked ? { tier: ranked.tier, rank: ranked.rank, leaguePoints: ranked.leaguePoints, wins: ranked.wins, losses: ranked.losses } : null,
        matches,
        nextStart: nextOffset < MAX_MATCHES && ids.length > pageLength ? nextOffset : null,
        endTime: anchor,
        skipped: pageLength - matches.length,
    };
}
