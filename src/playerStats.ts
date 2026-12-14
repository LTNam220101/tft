import type { MatchEntry, PlayerAnalysisResult } from "../convex/riot";

const NORMAL_QUEUE = 1090;
export const RANKED_QUEUE = 1100;
const QUEUE_NAMES: Partial<Record<number, string>> = {
    [NORMAL_QUEUE]: "Normal",
    [RANKED_QUEUE]: "Ranked",
    1110: "Tutorial",
    1111: "TFT test",
    1130: "Hyper Roll",
    1150: "Double Up (legacy)",
    1160: "Double Up",
    1210: "Choncc’s Treasure",
};

export function queueLabel(queueId: number | null) {
    return queueId === null ? "Unknown mode" : QUEUE_NAMES[queueId] ?? `Queue ${queueId}`;
}

export function setLabel(setKey: string | null) {
    return setKey?.replace(/^TFTSet(?=\d)/i, "Set ") ?? "Unknown set";
}

export function catalogLabel(id: string, name?: string) {
    if (name && name.toLowerCase() !== id.toLowerCase()) return name;
    return id.replace(/^tft(?:set)?\d*[_-]/i, "")
        .replace(/^(item|trait)[_-]/i, "")
        .replace(/([a-z\d])([A-Z])/g, "$1 $2")
        .replace(/([A-Z])([A-Z][a-z])/g, "$1 $2")
        .replace(/[_-]+/g, " ")
        .replace(/\b[a-z]/g, char => char.toUpperCase()) || id;
}

export interface MatchFilters {
    queue: number | null | "all";
    set: string;
    patch: string;
}

export function mergeMatchPages(pages: ReadonlyArray<PlayerAnalysisResult>) {
    const ids = new Set<string>();
    const sets = new Set<string | null>();
    const patches = new Set<string | null>();
    const queues = new Set<number | null>();
    const matches: Array<MatchEntry> = [];
    let skipped = 0;
    for (const page of pages) {
        skipped += page.skipped;
        for (const match of page.matches) {
            if (ids.has(match.id)) continue;
            ids.add(match.id);
            sets.add(match.setKey);
            patches.add(match.patch);
            queues.add(match.queueId);
            matches.push(match);
        }
    }
    const sortMetadata = (values: Set<string | null>) => [...values].sort((a, b) =>
        a === null ? 1 : b === null ? -1 : b.localeCompare(a, "en", { numeric: true }));
    return {
        matches, skipped, sets: sortMetadata(sets), patches: sortMetadata(patches),
        queues: [...queues].sort((a, b) => (a ?? Infinity) - (b ?? Infinity)),
    };
}

export const metadataValue = (value: string | null) => value ?? "unknown";

export function filterMatches(matches: Array<MatchEntry>, filters: MatchFilters) {
    if (filters.queue === "all" && !filters.set && !filters.patch) return matches;
    return matches.filter(match =>
        (filters.queue === "all" || match.queueId === filters.queue) &&
        (!filters.set || filters.set === metadataValue(match.setKey)) &&
        (!filters.patch || filters.patch === metadataValue(match.patch)));
}

interface UsageEntry {
    id: string;
    name?: string;
    iconPath?: string;
    cost?: number;
}

export interface UsageRow extends UsageEntry {
    setKey: string | null;
    games: number;
    placementGames: number;
    placementSum: number;
}

export interface MatchSummary {
    games: number;
    firstPlaces: number;
    placement: {
        games: number;
        average: number;
        topFour: number | null;
        distribution: Array<number>;
    } | null;
    queues: Array<[number | null, number]>;
    units: Array<UsageRow>;
    traits: Array<UsageRow>;
    items: Array<UsageRow>;
}

type UsageAccumulator = Map<string, UsageRow & { lastMatchId: string }>;

function recordUsage(entries: UsageAccumulator, entry: UsageEntry, match: MatchEntry, placement: number | null) {
    const key = `${match.setKey ?? ""}:${entry.id.toLowerCase()}`;
    const row = entries.get(key);
    if (row) {
        row.name ??= entry.name;
        row.iconPath ??= entry.iconPath;
        row.cost ??= entry.cost;
        if (row.lastMatchId === match.id) return;
        row.lastMatchId = match.id;
        row.games++;
        if (placement !== null) {
            row.placementGames++;
            row.placementSum += placement;
        }
    } else {
        entries.set(key, {
            id: entry.id,
            name: entry.name,
            iconPath: entry.iconPath,
            cost: entry.cost,
            setKey: match.setKey,
            games: 1,
            placementGames: placement === null ? 0 : 1,
            placementSum: placement ?? 0,
            lastMatchId: match.id,
        });
    }
}

function sortUsage(entries: UsageAccumulator): Array<UsageRow> {
    return [...entries.values()].sort((a, b) => b.games - a.games || a.id.localeCompare(b.id));
}

export function summarizeMatches(matches: ReadonlyArray<MatchEntry>): MatchSummary {
    const queueId = matches[0]?.queueId;
    const comparable = (queueId === RANKED_QUEUE || queueId === NORMAL_QUEUE) && matches.every(match => match.queueId === queueId);
    const placements = Array<number>(8).fill(0);
    const queues = new Map<number | null, number>();
    const units: UsageAccumulator = new Map();
    const traits: UsageAccumulator = new Map();
    const items: UsageAccumulator = new Map();
    let placementGames = 0;
    let placementSum = 0;
    let topFour = 0;
    let firstPlaces = 0;

    for (const match of matches) {
        queues.set(match.queueId, (queues.get(match.queueId) ?? 0) + 1);
        const { placement, units: boardUnits, traits: boardTraits } = match.player;
        const scoredPlacement = comparable && Number.isInteger(placement) && placement >= 1 && placement <= 8 ? placement : null;
        if (placement === 1) firstPlaces++;
        if (scoredPlacement !== null) {
            placements[scoredPlacement - 1]++;
            placementGames++;
            placementSum += scoredPlacement;
            if (scoredPlacement <= 4) topFour++;
        }
        for (const unit of boardUnits) {
            recordUsage(units, unit, match, scoredPlacement);
            for (const item of unit.items) recordUsage(items, item, match, scoredPlacement);
        }
        for (const trait of boardTraits) {
            if (trait.style <= 0) continue;
            recordUsage(traits, {
                id: trait.name,
                name: trait.displayName.toLowerCase() === trait.name.toLowerCase() ? undefined : trait.displayName,
                iconPath: trait.iconPath,
            }, match, scoredPlacement);
        }
    }

    return {
        games: matches.length,
        firstPlaces,
        placement: placementGames ? {
            games: placementGames,
            average: placementSum / placementGames,
            topFour: queueId === RANKED_QUEUE ? topFour : null,
            distribution: placements,
        } : null,
        queues: [...queues.entries()].sort((a, b) => b[1] - a[1]),
        units: sortUsage(units),
        traits: sortUsage(traits),
        items: sortUsage(items),
    };
}
