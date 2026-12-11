import { ConvexError } from "convex/values";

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
    gold_left?: number;
    units?: Array<RiotMatchUnit>;
    traits?: Array<{ name: string; num_units?: number; style?: number }>;
};
type RiotMatchInfo = {
    game_datetime?: number;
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
function createRiotClient(apiKey: string, fetchRiot: typeof fetch) {
    const options: RequestInit = { headers: { "X-Riot-Token": apiKey }, redirect: "error" };
    return async function get<T>(host: string, path: string, policy: RequestOptions): Promise<T | null> {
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
                    throw new ConvexError("The Riot API key is invalid, expired, or lacks access.");
                case 429:
                    throw new ConvexError("Riot rate limit reached. Please try again later.");
                case 404:
                    if (policy.notFound === null) return null;
                    throw new ConvexError(policy.notFound);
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
    if (!Object.prototype.hasOwnProperty.call(matchRegions, platform)) {
        throw new ConvexError("Choose a supported TFT platform.");
    }
    const matchRegion = matchRegions[platform];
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
    const accountRegion = matchRegion === "sea" ? "asia" : matchRegion;
    const account = await get<RiotAccount>(accountRegion,
        `/riot/account/v1/accounts/by-riot-id/${encodeURIComponent(name)}/${encodeURIComponent(tag)}`,
        { notFound: "No player found for that Riot ID." });
    if (!account?.puuid) throw new ConvexError("Riot did not return a player for that Riot ID.");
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
        get<Array<RiotLeagueEntry>>(platform, `/tft/league/v1/by-puuid/${puuid}`, optional),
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
            patch: /^(?:version\s+)?(\d+\.\d+)(?:[.\s]|$)/i.exec(info.game_version?.trim() ?? "")?.[1] ?? null,
            queueId: positiveInteger(info.queue_id) ? info.queue_id : positiveInteger(info.queueId) ? info.queueId : null,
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
