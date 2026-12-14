import type { RankPoint } from "../convex/rankHistoryModel";

const HOUR = 60 * 60 * 1000;
export const GAP_HOURS = 2;

const TIERS: ReadonlyArray<string> = ["IRON", "BRONZE", "SILVER", "GOLD", "PLATINUM", "EMERALD", "DIAMOND", "MASTER", "GRANDMASTER", "CHALLENGER"];
const DIVISIONS: ReadonlyArray<string> = ["IV", "III", "II", "I"];
const FIRST_APEX_TIER = TIERS.indexOf("MASTER");

type RankBand = { label: string; order: number; y: number };
export type AxisTick = { label: string; y: number };
export type ChartPoint = {
    observedAt: number;
    x: number;
    band: RankBand;
    lp: number | null;
    lpY: number | null;
    link: "steady" | "change" | null;
};

function bandFor(rank: RankPoint["rank"], bands: Map<string, RankBand>): RankBand {
    const tier = rank?.tier.toUpperCase() ?? "";
    const tierIndex = TIERS.indexOf(tier);
    const division = rank && tierIndex < FIRST_APEX_TIER ? rank.division.toUpperCase() : "";
    const name = tier.charAt(0) + tier.slice(1).toLowerCase();
    const label = rank ? (division ? `${name} ${division}` : name) : "Unranked";
    const existing = bands.get(label);
    if (existing) return existing;

    const order = rank ? (tierIndex + 1) * DIVISIONS.length + Math.max(0, DIVISIONS.indexOf(division)) : -1;
    const band = { label, order, y: 50 };
    bands.set(label, band);
    return band;
}

function lpAxis(maxLp: number): { max: number; ticks: Array<AxisTick> } {
    const interval = Math.max(100, maxLp) / 4;
    const magnitude = 10 ** Math.floor(Math.log10(interval));
    const multiplier = [1, 2, 2.5, 5, 10].find(value => value * magnitude >= interval) ?? 10;
    const step = multiplier * magnitude;
    const intervals = Math.ceil(Math.max(100, maxLp) / step);
    const max = intervals * step;
    const ticks = Array.from({ length: intervals + 1 }, (_, index) => ({
        label: String(max - index * step),
        y: index * 100 / intervals,
    }));
    return { max, ticks };
}

export function buildRankHistoryTimeline(snapshots: ReadonlyArray<RankPoint>) {
    if (snapshots.length === 0) return null;

    const sorted = snapshots.some((point, index) => index > 0 && point.observedAt < snapshots[index - 1].observedAt)
        ? [...snapshots].sort((a, b) => a.observedAt - b.observedAt)
        : snapshots;
    const start = sorted[0].observedAt;
    const end = sorted[sorted.length - 1].observedAt;
    const span = end - start;
    const times = span ? [start, start + span / 2, end] : [start];
    const timeTicks = times.map(observedAt => ({ observedAt, x: span ? (observedAt - start) * 100 / span : 50 }));
    const bands = new Map<string, RankBand>();
    const points: Array<ChartPoint> = [];
    let maxLp: number | null = null;
    for (const snapshot of sorted) {
        const { observedAt, rank } = snapshot;
        const band = bandFor(rank, bands);
        const lp = rank?.lp ?? null;
        if (lp !== null && (maxLp === null || maxLp < lp)) maxLp = lp;
        const prev = points.at(-1);
        const elapsed = prev ? observedAt - prev.observedAt : 0;
        const link = lp !== null && prev && prev.lp !== null && elapsed > 0 && elapsed <= GAP_HOURS * HOUR
            ? (prev.band === band ? "steady" : "change")
            : null;
        points.push({ observedAt, x: span ? (observedAt - start) * 100 / span : 50, band, lp, lpY: null, link });
    }
    const rankTicks = [...bands.values()].sort((a, b) => b.order - a.order);
    if (rankTicks.length > 1) {
        rankTicks.forEach((band, index) => { band.y = index * 100 / (rankTicks.length - 1); });
    }
    let lpTicks: Array<AxisTick> = [];
    if (maxLp !== null) {
        const axis = lpAxis(maxLp);
        lpTicks = axis.ticks;
        for (const point of points) {
            if (point.lp !== null) point.lpY = 100 - point.lp * 100 / axis.max;
        }
    }
    return { points, rankTicks, lpTicks, timeTicks };
}
