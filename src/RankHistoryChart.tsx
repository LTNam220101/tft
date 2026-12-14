import { useMemo } from "react";
import { GAP_HOURS, buildRankHistoryTimeline } from "./rankHistoryChartModel";
import type { RankPoint } from "../convex/rankHistoryModel";
import type { AxisTick, ChartPoint } from "./rankHistoryChartModel";

const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const CLOCK = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
const STAMP = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "medium", timeZone: "UTC" });
const RECENT_COUNT = 12;

type TimelineProps = {
    kind: "rank" | "lp";
    points: ReadonlyArray<ChartPoint>;
    ticks: ReadonlyArray<AxisTick>;
    timeTicks: ReadonlyArray<{ observedAt: number; x: number }>;
    labels: ReadonlyArray<string>;
};

function Timeline({ kind, points, ticks, timeTicks, labels }: TimelineProps) {
    const isRank = kind === "rank";
    const title = isRank ? "Rank over time" : "League Points (LP) over time";
    const height = isRank ? Math.max(76, (ticks.length - 1) * 25) : 112;
    let steadyPath = "";
    let changePath = "";
    for (let i = 1; i < points.length; i++) {
        const point = points[i];
        if (!point.link || (!isRank && point.link === "change")) continue;
        const prev = points[i - 1];
        const segment = `M${prev.x} ${isRank ? prev.band.y : prev.lpY}L${point.x} ${isRank ? point.band.y : point.lpY}`;
        if (point.link === "change") changePath += segment;
        else steadyPath += segment;
    }

    return (
        <figure className="min-w-0 rounded-lg border border-white/10 bg-white/[.025] px-3 py-3 sm:px-4">
            <figcaption>
                <span className="block text-sm font-semibold text-gray-100">{title}</span>
                <span className="block text-xs text-gray-400">
                    {isRank
                        ? "Only observed ranks are shown. Dashed lines link different ranks without showing when the change happened. Gray dots mark confirmed unranked snapshots."
                        : "Lines never cross tier or division changes. Unranked snapshots have no LP."}
                </span>
            </figcaption>
            <div role="img" aria-label={`${title}. Time runs left to right. Higher ${isRank ? "ranks" : "LP values"} are at the top. See the recent snapshot table below.`} className="mt-4">
                <div aria-hidden="true" className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-start">
                    <div className="relative mr-1" style={{ height }}>
                        {ticks.map(tick => (
                            <span key={tick.label} className="absolute right-0 -translate-y-1/2 text-right text-xs whitespace-nowrap text-gray-300 tabular-nums" style={{ top: `${tick.y}%` }}>
                                {tick.label}
                            </span>
                        ))}
                    </div>
                    <div className="relative mx-2" style={{ height }}>
                        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full overflow-visible fill-none">
                            {ticks.map(tick => (
                                <line key={tick.label} x1="0" x2="100" y1={tick.y} y2={tick.y} vectorEffect="non-scaling-stroke" className="stroke-white/15" />
                            ))}
                            {steadyPath && <path d={steadyPath} vectorEffect="non-scaling-stroke" strokeWidth="1.5" className={isRank ? "stroke-amber-300/70" : "stroke-sky-300/70"} />}
                            {changePath && <path d={changePath} vectorEffect="non-scaling-stroke" strokeWidth="1.5" strokeDasharray="3 3" className="stroke-amber-300/60" />}
                        </svg>
                        {points.map((point, index) => {
                            const y = isRank ? point.band.y : point.lpY;
                            if (y === null) return null;
                            const color = point.lp === null ? "bg-gray-400" : isRank ? "bg-amber-300" : "bg-sky-300";
                            return (
                                <span key={`${point.observedAt}:${index}`} title={labels[index]}
                                    className={`absolute size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full hover:z-10 hover:ring-2 hover:ring-white ${color}`}
                                    style={{ left: `${point.x}%`, top: `${y}%` }} />
                            );
                        })}
                    </div>
                    <div className="relative col-start-2 mx-2 mt-3 h-8 text-xs leading-tight whitespace-nowrap text-gray-400 tabular-nums">
                        {timeTicks.map(({ observedAt, x }) => (
                            <time key={observedAt} dateTime={new Date(observedAt).toISOString()} style={{ left: `${x}%` }}
                                className={`absolute ${x === 0 ? "" : x === 100 ? "-translate-x-full text-right" : `-translate-x-1/2 text-center ${timeTicks.length > 1 ? "hidden sm:block" : ""}`}`}>
                                {DAY.format(observedAt)}<br />{CLOCK.format(observedAt)}
                            </time>
                        ))}
                    </div>
                </div>
            </div>
        </figure>
    );
}

export function RankHistoryChart({ points }: { points: ReadonlyArray<RankPoint> }) {
    const chart = useMemo(() => {
        const timeline = buildRankHistoryTimeline(points);
        if (!timeline) return null;
        const labels = timeline.points.map(point => `${STAMP.format(point.observedAt)} UTC · ${point.band.label}${point.lp === null ? "" : ` · ${point.lp} LP`}`);
        return { ...timeline, labels };
    }, [points]);
    if (!chart) return <p className="text-sm text-gray-400">No rank snapshots were recorded in this period.</p>;
    const recentCount = Math.min(chart.points.length, RECENT_COUNT);

    return (
        <div className="space-y-3">
            <p className="text-xs text-gray-400">
                {chart.points.length === 1 ? "One snapshot recorded. " : "Each dot is a measured snapshot. "}
                Lines break at unranked snapshots or gaps over {GAP_HOURS} hours. Times are in UTC.
            </p>
            <Timeline kind="rank" points={chart.points} ticks={chart.rankTicks} timeTicks={chart.timeTicks} labels={chart.labels} />
            {chart.lpTicks.length > 0 ? (
                <Timeline kind="lp" points={chart.points} ticks={chart.lpTicks} timeTicks={chart.timeTicks} labels={chart.labels} />
            ) : (
                <p className="text-sm text-gray-400">No ranked LP snapshots in this period.</p>
            )}
            <details className="rounded-lg border border-white/10 px-3 py-2 sm:px-4">
                <summary className="w-fit cursor-pointer text-sm font-medium text-gray-200 hover:text-white">
                    Recent snapshots ({recentCount})
                </summary>
                <table className="mt-2 w-full border-collapse text-left text-xs text-gray-300">
                    <caption className="sr-only">Most recent measured ranks and League Points</caption>
                    <thead className="text-gray-400">
                        <tr>
                            <th scope="col" className="pb-1 pr-2 font-medium">Observed (UTC)</th>
                            <th scope="col" className="pb-1 pr-2 font-medium">Rank</th>
                            <th scope="col" className="pb-1 text-right font-medium">LP</th>
                        </tr>
                    </thead>
                    <tbody>
                        {Array.from({ length: recentCount }, (_, index) => {
                            const row = chart.points[chart.points.length - 1 - index];
                            return (
                                <tr key={`${row.observedAt}:${index}`} className="border-t border-white/10">
                                    <td className="py-1.5 pr-2"><time dateTime={new Date(row.observedAt).toISOString()}>{STAMP.format(row.observedAt)}</time></td>
                                    <td className="py-1.5 pr-2">{row.band.label}</td>
                                    <td className="py-1.5 text-right tabular-nums">
                                        {row.lp ?? <><span aria-hidden="true">—</span><span className="sr-only">Not applicable</span></>}
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </details>
        </div>
    );
}
