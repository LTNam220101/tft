import { useRef, useState } from "react";
import { useHydrated } from "@tanstack/react-router";
import { RECAP_RANKED_WINDOW, RECAP_SESSION_GAP_MINUTES } from "../../convex/yearRecapModel";
import { RecapFrame, RecapSearchLink, recapRegion, recapUrl } from "./RecapFrame";
import { RecapIcon } from "./RecapIcon";
import type { ReactNode } from "react";
import type { PublicRecap, RecapSummary } from "../../convex/yearRecapModel";
import { catalogLabel, queueLabel, setLabel } from "~/playerStats";
import { Button, PageHeader, Panel } from "~/ui/primitives";

type Favorite = RecapSummary["units"][number];
type Comp = RecapSummary["signatureComp"];
type CarryStats = Pick<NonNullable<RecapSummary["carry"]>["units"][number], "setKey" | "games" | "avgPlacement" | "topFour">;
type Analytics = NonNullable<RecapSummary["analytics"]>;
type Stories = NonNullable<Analytics["stories"]>;
type Habits = NonNullable<Analytics["habits"]>;
type RankedWindowStats = NonNullable<Habits["rankedProgress"]["early"]>;
type EfficiencyStats = Omit<Analytics["efficiency"]["units"][number], "unit">;

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const HOURS = Array.from({ length: 24 }, (_, hour) => `${String(hour).padStart(2, "0")}:00`);
const PLACES = ["1st", "2nd", "3rd", "4th", "5th", "6th", "7th", "8th"];
const COUNTS = new Intl.NumberFormat("en");
const RATES = new Intl.NumberFormat("en", { style: "percent", maximumFractionDigits: 1 });
const AVERAGES = new Intl.NumberFormat("en", { maximumFractionDigits: 2, minimumFractionDigits: 1 });
const DATE = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" });
const DATETIME = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "medium", timeZone: "UTC" });
const SECTIONS = {
    placements: "Placements",
    "bounce-back": "Bounce-back",
    activity: "Activity",
    "play-sessions": "Play sessions",
    queues: "Queues & sets",
    "best-ranked-set": "Best Ranked set",
    "ranked-progress": "Ranked progress",
    boards: "Final boards",
    variety: "Comfort comp vs experimentation",
    "memorable-board": "Memorable board",
    effectiveness: "Units & trio results",
    carry: "Carry & builds",
    "build-comparison": "Build comparison",
    endgame: "Endgame playstyle",
    coverage: "Yearly data coverage",
};

function count(value: number) {
    return COUNTS.format(value);
}

function games(value: number) {
    return `${count(value)} ${value === 1 ? "game" : "games"}`;
}

function place(value: number) {
    return PLACES[value - 1] ?? `Place ${count(value)}`;
}

function duration(seconds: number) {
    const total = Math.round(seconds);
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor(total / 60) % 60;
    if (hours) return `${count(hours)}h ${minutes}m`;
    return minutes ? `${minutes}m ${total % 60}s` : `${total}s`;
}

function RecapDate({ at, time = false }: { at: number; time?: boolean }) {
    return <time dateTime={new Date(at).toISOString()}>{time ? `${DATETIME.format(at)} UTC` : DATE.format(at)}</time>;
}

function RecapNav() {
    return <nav className="tf-panel recap-nav" aria-label="Recap sections">
        <ul role="list">
            {Object.entries(SECTIONS).map(([id, label]) => <li key={id}>
                <a className="tf-nav-link" href={`#${id}`}>{label}</a>
            </li>)}
        </ul>
    </nav>;
}

function Chapter({ id, children }: { id: keyof typeof SECTIONS; children: ReactNode }) {
    return <section className="recap-chapter" id={id} tabIndex={-1} aria-labelledby={`${id}-title`}>
        <h2 id={`${id}-title`}>{SECTIONS[id]}</h2>
        {children}
    </section>;
}

function Metric({ label, value, detail }: { label: string; value: ReactNode; detail?: ReactNode }) {
    return <div className="tf-panel recap-metric">
        <dt>{label}</dt>
        <dd className="recap-metric-value">{value}</dd>
        {detail && <dd className="recap-caption">{detail}</dd>}
    </div>;
}

function BarChart({ labels, values, label, ladder = false, covered = labels.length }: {
    labels: ReadonlyArray<string>; values: ReadonlyArray<number>; label: string; ladder?: boolean; covered?: number;
}) {
    const max = Math.max(1, ...values);
    return <ol className={`recap-bars${ladder ? " recap-bars--ladder" : ""}`} role="list" aria-label={label}>
        {labels.map((text, index) => {
            const value = values[index];
            const outside = index >= covered;
            return <li key={text} data-top={ladder && index < 4} data-outside={outside}>
                <div className="recap-bar-track" aria-hidden="true"><div style={{ height: `${(value / max) * 100}%` }} /></div>
                <span className="recap-bar-label">
                    {ladder ? text : <><span aria-hidden="true">{text.slice(0, 3)}</span><span className="sr-only">{text}</span></>}
                </span>
                {outside ? <span className="recap-bar-value"><span aria-hidden="true">—</span><span className="sr-only">After snapshot cutoff</span></span>
                    : <span className="recap-bar-value">{count(value)}<span className="sr-only"> {value === 1 ? "game" : "games"}</span></span>}
            </li>;
        })}
    </ol>;
}

function Placements({ summary }: { summary: RecapSummary }) {
    const { games: total, wins, topFour, placementTotal, placements, winStreak, bottomFourStreak, fastestWin, mostDamage } = summary;
    const records = summary.analytics?.records;
    return <Chapter id="placements">
        <dl className="recap-metrics">
            <Metric label="Games recorded" value={count(total)} />
            <Metric label="Top-four rate" value={RATES.format(topFour / total)} detail={games(topFour)} />
            <Metric label="Wins" value={count(wins)} detail={`${RATES.format(wins / total)} of games`} />
            <Metric label="Average place" value={AVERAGES.format(placementTotal / total)} />
        </dl>
        <Panel>
            <h3>Placement distribution</h3>
            <BarChart labels={PLACES} values={placements} label="Games by placement" ladder />
            <p className="recap-caption">“Top four” means 1st–4th place as reported by Riot, across all included queues, including Double Up.</p>
        </Panel>
        <h3>Match highlights</h3>
        <dl className="recap-metrics">
            <Metric label="Longest win streak" value={games(winStreak)} />
            <Metric label="Longest bottom-four streak" value={games(bottomFourStreak)} />
            {records && <>
                <Metric label="Longest top-four streak" value={games(records.topFourStreak)} />
                <Metric label="Longest play-day streak" value={`${count(records.playDayStreak)} ${records.playDayStreak === 1 ? "day" : "days"}`} detail="Consecutive play dates in Vietnam (UTC+7)" />
                {records.longestGame && <Metric label="Longest recorded game" value={duration(records.longestGame.seconds)} detail={<>Time played · <RecapDate at={records.longestGame.at} /></>} />}
            </>}
            {fastestWin && <Metric label="Fastest win" value={duration(fastestWin.seconds)} detail={<RecapDate at={fastestWin.at} />} />}
            {mostDamage && <Metric label="Most damage to players" value={count(mostDamage.damage)} detail={<>Place {mostDamage.placement} · <RecapDate at={mostDamage.at} /></>} />}
        </dl>
        <p className="recap-caption">Placement streaks count consecutive recorded games in the selected scope.</p>
        {!records && <p className="recap-caption">Top-four and play-day streaks and the longest game are unavailable in this snapshot.</p>}
    </Chapter>;
}

function BounceBack({ stats }: { stats?: Stories["bounceBack"] }) {
    return <Chapter id="bounce-back">
        {!stats ? <p className="recap-caption">Bounce-back stats are unavailable in this snapshot.</p>
            : !stats.chances ? <p className="recap-caption">No recorded 7th- or 8th-place finish was followed by another recorded game in this scope.</p>
            : <>
                <p className="recap-caption">How you placed in the next recorded game in this scope after finishing 7th or 8th.</p>
                <dl className="recap-metrics">
                    <Metric label="Top-four rate" value={RATES.format(stats.topFour / stats.chances)}
                        detail={`${count(stats.topFour)} of ${games(stats.chances)}`} />
                    <Metric label="Wins" value={count(stats.wins)}
                        detail={`${RATES.format(stats.wins / stats.chances)} of ${games(stats.chances)}`} />
                </dl>
                <Panel>
                    <h3>Biggest recovery</h3>
                    {stats.best ? <>
                        <p className="recap-metric-value">{place(stats.best.from)} to {place(stats.best.to)}</p>
                        <p className="recap-caption">Recovery match: <RecapDate at={stats.best.at} /></p>
                    </> : <p className="recap-caption">None of these next games ended in the top four.</p>}
                </Panel>
            </>}
    </Chapter>;
}

function MonthlyPerformance({ monthly }: { monthly: Analytics["monthly"] }) {
    return <Panel>
        <h3>Monthly performance</h3>
        <p className="recap-caption">Months with recorded games, grouped by match date in UTC.</p>
        <table className="recap-monthly">
            <caption className="sr-only">Monthly performance in UTC</caption>
            <thead><tr>
                <th scope="col">Month</th>
                <th scope="col">Games</th>
                <th scope="col">Avg. place</th>
                <th scope="col">Top-four rate</th>
                <th scope="col">Win rate</th>
            </tr></thead>
            <tbody>
                {monthly.map(row => <tr key={row.month}>
                    <th scope="row">{MONTHS[row.month]}</th>
                    <td>{count(row.games)}</td>
                    <td>{AVERAGES.format(row.placementTotal / row.games)}</td>
                    <td>{RATES.format(row.topFour / row.games)}</td>
                    <td>{RATES.format(row.wins / row.games)}</td>
                </tr>)}
            </tbody>
        </table>
    </Panel>;
}

function VietnamHeatmap({ heatmap }: { heatmap: Analytics["heatmap"] }) {
    let peak = 0;
    let peakSlot = 0;
    let otherPeakSlots = 0;
    for (let slot = 0; slot < heatmap.length; slot++) {
        const value = heatmap[slot];
        if (value > peak) {
            peak = value;
            peakSlot = slot;
            otherPeakSlots = 0;
        } else if (value === peak) {
            otherPeakSlots++;
        }
    }

    return <Panel>
        <h3>Vietnam playtime heatmap</h3>
        <p className="recap-caption">Game counts by weekday and hour in Vietnam (UTC+7). Brighter cells mean more games, and bold counts mark the peak. Scroll sideways if needed to see all 24 hours.</p>
        <p className="recap-heatmap-peak">
            <strong>Busiest: {WEEKDAYS[Math.floor(peakSlot / HOURS.length)]} at {HOURS[peakSlot % HOURS.length]}</strong>
            {" · "}{games(peak)}
            {otherPeakSlots > 0 && ` · Tied with ${count(otherPeakSlots)} other ${otherPeakSlots === 1 ? "slot" : "slots"}`}
        </p>
        <div className="recap-heatmap-scroll" role="region" aria-label="Scrollable Vietnam playtime table" tabIndex={0}>
            <table className="recap-heatmap">
                <caption className="sr-only">Game counts by weekday and hour in Vietnam (UTC+7)</caption>
                <thead><tr>
                    <th scope="col">Day</th>
                    {HOURS.map(hour => <th scope="col" key={hour}>{hour}</th>)}
                </tr></thead>
                <tbody>
                    {WEEKDAYS.map((day, weekday) => <tr key={day}>
                        <th scope="row"><span aria-hidden="true">{day.slice(0, 3)}</span><span className="sr-only">{day}</span></th>
                        {HOURS.map((hour, hourIndex) => {
                            const value = heatmap[weekday * HOURS.length + hourIndex];
                            return <td key={hour} data-intensity={value === peak ? "peak" : Math.ceil(value * 4 / peak)}>{count(value)}</td>;
                        })}
                    </tr>)}
                </tbody>
            </table>
        </div>
    </Panel>;
}

function Activity({ summary, lastIncludedAt }: { summary: RecapSummary; lastIncludedAt: number }) {
    const { durationSeconds, timedGames, activeDays, busiestDay, firstGameAt, lastGameAt, months, analytics } = summary;
    const cutoff = new Date(lastIncludedAt);
    const cutoffYear = cutoff.getUTCFullYear();
    const covered = cutoffYear === 2026 ? cutoff.getUTCMonth() + 1 : cutoffYear > 2026 ? MONTHS.length : 0;
    return <Chapter id="activity">
        <dl className="recap-metrics">
            <Metric label="Days played" value={count(activeDays)} />
            {timedGames > 0 && <Metric label="Recorded playtime" value={duration(durationSeconds)} detail={`${games(timedGames)} with durations`} />}
            {busiestDay && <Metric label="Busiest day" value={games(busiestDay.games)} detail={<RecapDate at={Date.parse(busiestDay.date)} />} />}
        </dl>
        <Panel>
            <h3>Matches by month</h3>
            <BarChart label="Games by month in UTC" labels={MONTHS} values={months} covered={covered} />
            <p className="recap-caption">Months and days use UTC.{covered < MONTHS.length && " A dash means the month falls after this snapshot's cutoff."}</p>
        </Panel>
        {analytics ? <>
            <MonthlyPerformance monthly={analytics.monthly} />
            <VietnamHeatmap heatmap={analytics.heatmap} />
        </> : <p className="recap-caption">Monthly performance and the Vietnam playtime heatmap are unavailable in this snapshot.</p>}
        {(firstGameAt !== null || lastGameAt !== null) && <p className="recap-caption recap-bookends">
            {firstGameAt !== null && <span>First recorded match: <RecapDate at={firstGameAt} /></span>}
            {lastGameAt !== null && <span>Last recorded match: <RecapDate at={lastGameAt} /></span>}
        </p>}
    </Chapter>;
}

function SessionOutcome({ label, stats }: { label: string; stats: Habits["sessions"]["afterWins"] }) {
    const { observed, continued } = stats;
    const ended = observed - continued;
    return <Panel className="recap-habit-panel">
        <h4>{label}</h4>
        {observed > 0 ? <>
            <p className="recap-caption">Based on {games(observed)} with a next recorded match.</p>
            <dl className="recap-habit-breakdown">
                <div><dt>Kept playing</dt><dd>{count(continued)} · {RATES.format(continued / observed)}</dd></div>
                <div><dt>Session ended</dt><dd>{count(ended)} · {RATES.format(ended / observed)}</dd></div>
            </dl>
        </> : <p className="recap-caption">No games in this group had a next recorded match in this scope.</p>}
    </Panel>;
}

function PlaySessions({ stats, total, setKey }: { stats?: Habits["sessions"]; total: number; setKey?: string | null }) {
    if (!stats) return <Chapter id="play-sessions">
        <Panel><p className="recap-caption">Play session stats are unavailable in this snapshot.</p></Panel>
    </Chapter>;

    const { count: sessions, mostGames, longest, afterWins, afterNonWins } = stats;
    return <Chapter id="play-sessions">
        <p className="recap-caption">
            Includes all recorded queues {setKey === undefined ? "in 2026, across sets" : `in ${setLabel(setKey)}`}.
            {" "}A gap of {RECAP_SESSION_GAP_MINUTES} minutes or more between recorded match starts begins a new session.
        </p>
        <dl className="recap-metrics">
            <Metric label="Sessions" value={count(sessions)} />
            {sessions > 0 && <>
                <Metric label="Avg. games per session" value={AVERAGES.format(total / sessions)} />
                <Metric label="Most games in one session" value={count(mostGames)} />
            </>}
        </dl>
        {longest && <Panel className="recap-habit-panel">
            <h3>Longest recorded session span</h3>
            <p className="recap-metric-value">{longest.estimatedEnd ? `About ${duration(longest.spanSeconds)}`
                : longest.spanSeconds > 0 ? `At least ${duration(longest.spanSeconds)}` : "Duration unknown"}</p>
            <p className="recap-caption">
                {games(longest.games)} · First start: <RecapDate at={longest.startedAt} time />
                {longest.games > 1 && <> · Last start: <RecapDate at={longest.lastMatchAt} time /></>}
            </p>
            <p className="recap-caption">
                {longest.estimatedEnd ? "The end is estimated using your time played in the last match."
                    : "The last match has no recorded time played, so the span only covers the recorded starts."}
                {" "}A session can include breaks; this is not continuous playtime.
            </p>
        </Panel>}
        <h3>One more game?</h3>
        <p className="recap-caption">
            “Session ended” means the next recorded match started {RECAP_SESSION_GAP_MINUTES} minutes or more later.
            The last recorded match in this scope is left out because there’s no next start to compare.
        </p>
        <div className="recap-split-grid">
            <SessionOutcome label="After a win (1st place)" stats={afterWins} />
            <SessionOutcome label="After a non-win" stats={afterNonWins} />
        </div>
    </Chapter>;
}

function Splits<TRow extends { games: number }>({ rows, getKey, getLabel, total }: {
    rows: ReadonlyArray<TRow>;
    getKey: (row: TRow) => string;
    getLabel: (row: TRow) => string;
    total: number;
}) {
    if (!rows.length) return <p className="recap-caption">No breakdown reported.</p>;
    return <ul className="recap-splits" role="list">
        {rows.map(row => <li key={getKey(row)}>
            <div><span>{getLabel(row)}</span><span>{games(row.games)}</span></div>
            <div className="recap-split-track" aria-hidden="true"><div style={{ width: `${(row.games / total) * 100}%` }} /></div>
        </li>)}
    </ul>;
}

function QueuesAndSets({ summary }: { summary: RecapSummary }) {
    const { games: total, queues, sets, patches } = summary;
    return <Chapter id="queues">
        <div className="recap-split-grid">
            <Panel>
                <h3>Queues</h3>
                <Splits rows={queues} getKey={row => String(row.queueId)} getLabel={row => queueLabel(row.queueId)} total={total} />
            </Panel>
            <Panel>
                <h3>Sets</h3>
                <Splits rows={sets} getKey={row => String(row.setKey)} getLabel={row => setLabel(row.setKey)} total={total} />
            </Panel>
        </div>
        {patches.length > 0 && <details className="tf-panel recap-details">
            <summary>Patch breakdown</summary>
            <Splits rows={patches} getKey={row => String(row.patch)} getLabel={row => row.patch ?? "Unknown patch"} total={total} />
        </details>}
    </Chapter>;
}

function BestRankedSet({ summary, yearly }: { summary: RecapSummary; yearly: boolean }) {
    const comparisons = summary.analytics?.comparisons;
    return <Chapter id="best-ranked-set">
        <Panel className="recap-comparison-panel">
            <p className="recap-caption">Standard Ranked TFT games only. Other queues, including Double Up, are excluded.</p>
            {!comparisons ? <p className="recap-caption">Ranked set stats are unavailable in this snapshot.</p>
                : !comparisons.rankedSets.length ? <p className="recap-caption">No standard Ranked TFT games were recorded in this scope.</p>
                : <>
                    {yearly && <p className="recap-caption">
                        Sets are sorted by highest top-four rate, then highest win rate, better average placement and more games. Only known sets with at least 10 Ranked games qualify for Best set.
                        {comparisons.bestSetKey === null && " No set qualified in this snapshot."}
                    </p>}
                    <p className="recap-caption recap-ranked-scroll-note">Scroll sideways if needed to see every column.</p>
                    <div className="recap-ranked-scroll" role="region" aria-label="Scrollable Ranked TFT results table" tabIndex={0}>
                        <table className="recap-ranked-table">
                            <caption className="sr-only">{yearly ? "Yearly Ranked TFT results by set" : "Ranked TFT results for the selected set"}</caption>
                            <thead><tr>
                                <th scope="col">Set</th>
                                <th scope="col">Games</th>
                                <th scope="col">Avg. place</th>
                                <th scope="col">Top-four rate</th>
                                <th scope="col">Win rate</th>
                            </tr></thead>
                            <tbody>
                                {comparisons.rankedSets.map(row => {
                                    const best = yearly && row.setKey !== null && row.setKey === comparisons.bestSetKey;
                                    return <tr key={row.setKey ?? "unknown"} data-best={best ? "" : undefined}>
                                        <th scope="row">
                                            {setLabel(row.setKey)}
                                            {best && <strong className="recap-ranked-winner">Best set</strong>}
                                        </th>
                                        <td>{count(row.games)}</td>
                                        <td>{AVERAGES.format(row.avgPlacement)}</td>
                                        <td>{RATES.format(row.topFour / row.games)}</td>
                                        <td>{RATES.format(row.wins / row.games)}</td>
                                    </tr>;
                                })}
                            </tbody>
                        </table>
                    </div>
                </>}
        </Panel>
    </Chapter>;
}

function RankedWindow({ label, stats }: { label: string; stats: RankedWindowStats }) {
    return <Panel className="recap-habit-panel">
        <h3>{label} {games(stats.games)}</h3>
        <p className="recap-caption"><RecapDate at={stats.firstAt} /> – <RecapDate at={stats.lastAt} /> (UTC)</p>
        <dl className="recap-habit-breakdown">
            <div><dt>Avg. placement</dt><dd>{AVERAGES.format(stats.avgPlacement)}</dd></div>
            <div><dt>Top-four finishes</dt><dd>{count(stats.topFour)} · {RATES.format(stats.topFour / stats.games)}</dd></div>
            <div><dt>Wins</dt><dd>{count(stats.wins)} · {RATES.format(stats.wins / stats.games)}</dd></div>
        </dl>
    </Panel>;
}

function RankedProgress({ stats, setKey }: { stats?: Habits["rankedProgress"]; setKey?: string | null }) {
    return <Chapter id="ranked-progress">
        <p className="recap-caption">
            Standard Ranked TFT only {setKey === undefined ? "in 2026" : `in ${setLabel(setKey)}`}. Other queues, including Double Up, are excluded.
        </p>
        {!stats ? <Panel><p className="recap-caption">Ranked progress stats are unavailable in this snapshot.</p></Panel>
            : stats.early === null ? <Panel className="recap-habit-panel">
                <p>{games(stats.totalRanked)} recorded in standard Ranked.</p>
                <p className="recap-caption">At least {RECAP_RANKED_WINDOW * 2} are needed to compare the first and latest {RECAP_RANKED_WINDOW} without overlap.</p>
            </Panel> : <>
                <div className="recap-split-grid">
                    <RankedWindow label="First" stats={stats.early} />
                    <RankedWindow label="Latest" stats={stats.late} />
                </div>
                <p className="recap-caption">
                    The two windows don’t overlap. {count(stats.totalRanked)} standard Ranked games were recorded in this scope.
                    {setKey === undefined && " The windows may cover different sets or patches; the results describe the two periods."}
                </p>
            </>}
    </Chapter>;
}

function Favorites({ label, rows, kind }: { label: string; rows: ReadonlyArray<Favorite>; kind: "unit" | "trait" | "item" }) {
    return <Panel>
        <h3>{label}</h3>
        {rows.length ? <ol className="recap-roster" role="list">
            {rows.map(row => <li key={JSON.stringify([row.setKey, row.id])}>
                <RecapIcon kind={kind} id={row.id} name={row.name} iconPath={row.iconPath} setKey={row.setKey} />
                <div>
                    <strong>{catalogLabel(row.id, row.name)}</strong>
                    <p className="recap-caption">{setLabel(row.setKey)} · {games(row.games)} · Avg. place {AVERAGES.format(row.avgPlacement)}</p>
                    {row.threeStars !== undefined && row.threeStars > 0 && <p className="recap-caption">3-star in {games(row.threeStars)}</p>}
                </div>
            </li>)}
        </ol> : <p className="recap-caption">No {label.toLowerCase()} reported on the recorded final boards.</p>}
    </Panel>;
}

function TrioUnits({ comp }: { comp: NonNullable<Comp> }) {
    return <ul className="recap-trio" role="list" aria-label="Trio units">
        {comp.units.map(unit => <li key={unit.id}>
            <RecapIcon kind="unit" {...unit} setKey={comp.setKey} />
            <span>{catalogLabel(unit.id, unit.name)}</span>
        </li>)}
    </ul>;
}

function Trio({ label, comp, empty }: { label: string; comp: Comp; empty: string }) {
    return <Panel>
        <h3>{label}</h3>
        {comp ? <>
            <TrioUnits comp={comp} />
            <p className="recap-caption">{setLabel(comp.setKey)} · {games(comp.games)} · Avg. place {AVERAGES.format(comp.avgPlacement)}</p>
        </> : <p className="recap-caption">{empty}</p>}
    </Panel>;
}

function FinalBoards({ summary }: { summary: RecapSummary }) {
    const showLegacySignature = !summary.analytics?.stories;
    return <Chapter id="boards">
        <p className="recap-caption">Your most common units, traits, and items from the boards Riot recorded at the end of each game.</p>
        <div className="recap-split-grid recap-split-grid--favorites">
            <Favorites kind="unit" label="Units" rows={summary.units} />
            <Favorites kind="trait" label="Traits" rows={summary.traits} />
            <Favorites kind="item" label="Items" rows={summary.items} />
        </div>
        <div className={showLegacySignature ? "recap-split-grid" : undefined}>
            {showLegacySignature && <Trio label="Signature trio" comp={summary.signatureComp} empty="No final board reported three distinct equipped units." />}
            <Trio label="Best-performing trio" comp={summary.bestComp} empty="No equipped trio appeared in at least three recorded games." />
        </div>
        <p className="recap-caption">Estimated comps group games by the three most-equipped distinct units on the final board in the same set, not by a complete lineup. Best-performing trios need at least three games and are ranked by average placement.</p>
    </Chapter>;
}

function TrioResults({ row }: { row: NonNullable<Stories["variety"]["rare"]> }) {
    return <p className="recap-caption">
        Avg. place {AVERAGES.format(row.avgPlacement)} · Top four: {RATES.format(row.topFour / row.games)} ({count(row.topFour)} of {games(row.games)})
    </p>;
}

function CompVariety({ stats, total }: { stats?: Stories["variety"]; total: number }) {
    return <Chapter id="variety">
        {!stats ? <p className="recap-caption">Comp variety stats are unavailable in this snapshot.</p>
            : !stats.signature ? <p className="recap-caption">{count(stats.classifiedGames)} of {games(total)} could be classified: no recorded final board reported three distinct equipped units.</p>
            : <>
                <p className="recap-caption">
                    {count(stats.distinctTrios)} distinct {stats.distinctTrios === 1 ? "trio" : "trios"} across {count(stats.classifiedGames)} of {games(total)}.
                    {" "}Each trio is the three most-equipped distinct units on a final board, counted separately for each TFT set.
                </p>
                <div className="recap-split-grid">
                    <Panel>
                        <h3>Signature trio</h3>
                        <TrioUnits comp={stats.signature} />
                        <p className="recap-caption">
                            {setLabel(stats.signature.setKey)} · {games(stats.signature.games)} · {RATES.format(stats.signature.games / stats.classifiedGames)} of classified games
                        </p>
                        <TrioResults row={stats.signature} />
                    </Panel>
                    <Panel>
                        <h3>Other trios seen at most twice</h3>
                        {stats.rare ? <>
                            <p className="recap-caption">{games(stats.rare.games)} across those trios, excluding your signature trio.</p>
                            <TrioResults row={stats.rare} />
                        </> : <p className="recap-caption">No other estimated trio appeared just once or twice in this scope.</p>}
                    </Panel>
                </div>
            </>}
    </Chapter>;
}

function MemorableBoard({ stories }: { stories?: Stories }) {
    const board = stories?.memorableBoard;
    return <Chapter id="memorable-board">
        {!stories ? <p className="recap-caption">Memorable board stats are unavailable in this snapshot.</p>
            : !board ? <p className="recap-caption">No 3-star units were reported on the recorded final rosters in this scope.</p>
            : <Panel>
                <h3>{count(board.threeStars)} 3-star {board.threeStars === 1 ? "unit" : "units"}</h3>
                <p className="recap-caption">{place(board.placement)} · {setLabel(board.setKey)} · <RecapDate at={board.at} /></p>
                <p className="recap-caption">Your recorded final roster with the most 3-star units. This isn’t a replay and doesn’t show tile positions.</p>
                <ul className="recap-board" role="list" aria-label="Final roster">
                    {board.units.map(({ tier, equipped, items, ...unit }, index) => <li className="recap-board-unit" key={`${unit.id}:${index}`}>
                        <RecapIcon kind="unit" {...unit} setKey={board.setKey} />
                        <div>
                            <strong>{catalogLabel(unit.id, unit.name)}</strong>
                            <p className="recap-board-tier" data-tier={tier}>{count(tier)}-star</p>
                        </div>
                        {items?.length ? <ul className="recap-build-items recap-board-equipment" role="list" aria-label="Items">
                            {items.map((item, itemIndex) => <li key={`${item.id}:${itemIndex}`}>
                                <RecapIcon kind="item" {...item} setKey={board.setKey} />
                                <span>{catalogLabel(item.id, item.name)}</span>
                            </li>)}
                        </ul> : equipped > 0 && <p className="recap-caption recap-board-equipment">
                            {count(equipped)} equipped {equipped === 1 ? "item" : "items"} · Item details unavailable
                        </p>}
                    </li>)}
                </ul>
            </Panel>}
    </Chapter>;
}

function EffectivenessResult({ row, showSet }: { row: EfficiencyStats; showSet: boolean }) {
    return <>
        <p className="recap-caption">{showSet && `${setLabel(row.setKey)} · `}{games(row.games)} · Avg. place {AVERAGES.format(row.avgPlacement)}</p>
        <p className="recap-caption">Top four: {count(row.topFour)} ({RATES.format(row.topFour / row.games)}) · Wins: {count(row.wins)} ({RATES.format(row.wins / row.games)})</p>
    </>;
}

function Effectiveness({ summary, showSet }: { summary: RecapSummary; showSet: boolean }) {
    const efficiency = summary.analytics?.efficiency;
    return <Chapter id="effectiveness">
        {efficiency ? <>
            <p className="recap-caption">Up to five units and five estimated trios, each ranked by highest top-four rate, then better average placement, then more games. Results describe games where they appeared, not their individual impact.</p>
            <div className="recap-split-grid">
                <Panel>
                    <h3>Best-performing units</h3>
                    <p className="recap-caption recap-ranking-note">At least five games with the unit on the final board. Multiple copies count once per game.</p>
                    {efficiency.units.length ? <ol className="recap-roster recap-roster--ranked" role="list">
                        {efficiency.units.map((row, index) => <li key={JSON.stringify([row.setKey, row.unit.id])}>
                            <span className="recap-rank" aria-hidden="true">{index + 1}.</span>
                            <RecapIcon kind="unit" {...row.unit} setKey={row.setKey} />
                            <div>
                                <strong>{catalogLabel(row.unit.id, row.unit.name)}</strong>
                                <EffectivenessResult row={row} showSet={showSet} />
                            </div>
                        </li>)}
                    </ol> : <p className="recap-caption">No unit met the five-game minimum.</p>}
                </Panel>
                <Panel>
                    <h3>Best-performing estimated trios</h3>
                    <p className="recap-caption recap-ranking-note">At least three games with the same three most-equipped distinct units on the final board in the same TFT set. A trio is not a full lineup.</p>
                    {efficiency.trios.length ? <ol className="recap-roster recap-roster--ranked" role="list">
                        {efficiency.trios.map((row, index) => <li key={JSON.stringify([row.setKey, row.units.map(unit => unit.id)])}>
                            <span className="recap-rank" aria-hidden="true">{index + 1}.</span>
                            <div>
                                <ul className="recap-build-items" role="list" aria-label="Trio units">
                                    {row.units.map(unit => <li key={unit.id}>
                                        <RecapIcon kind="unit" {...unit} setKey={row.setKey} />
                                        <strong>{catalogLabel(unit.id, unit.name)}</strong>
                                    </li>)}
                                </ul>
                                <EffectivenessResult row={row} showSet={showSet} />
                            </div>
                        </li>)}
                    </ol> : <p className="recap-caption">No estimated trio met the three-game minimum.</p>}
                </Panel>
            </div>
        </> : <Panel><p className="recap-caption">Unit and trio effectiveness rankings are unavailable in this snapshot.</p></Panel>}
    </Chapter>;
}

function CarryResult({ row, showSet }: { row: CarryStats; showSet: boolean }) {
    return <p className="recap-caption">
        {showSet && `${setLabel(row.setKey)} · `}{games(row.games)} · Avg. place {AVERAGES.format(row.avgPlacement)} · Top four: {count(row.topFour)} ({RATES.format(row.topFour / row.games)})
    </p>;
}

function CarryAndBuilds({ summary, showSet }: { summary: RecapSummary; showSet: boolean }) {
    const { carry } = summary;
    if (!carry) return <Chapter id="carry">
        <Panel><p className="recap-caption">No final-board loadout data is available (0 of {games(summary.games)}).</p></Panel>
    </Chapter>;

    return <Chapter id="carry">
        <p className="recap-caption">Final-board loadout data: {count(carry.gamesWithBoards)} of {games(summary.games)}.</p>
        {carry.units.length ? <>
            <p className="recap-caption">Fully equipped means at least three items on the final board. Builds group the same unit and exact item combination. Results describe games where they appeared, not how much damage they dealt.</p>
            <div className="recap-split-grid">
                <Panel>
                    <h3>Most-played fully equipped units</h3>
                    <ol className="recap-roster" role="list">
                        {carry.units.map(row => <li key={JSON.stringify([row.setKey, row.id])}>
                            <RecapIcon kind="unit" id={row.id} name={row.name} iconPath={row.iconPath} setKey={row.setKey} />
                            <div>
                                <strong>{catalogLabel(row.id, row.name)}</strong>
                                <CarryResult row={row} showSet={showSet} />
                            </div>
                        </li>)}
                    </ol>
                </Panel>
                <Panel>
                    <h3>Most common exact builds</h3>
                    <ol className="recap-roster recap-roster--builds" role="list">
                        {carry.builds.map(row => <li key={JSON.stringify([row.setKey, row.unit.id, row.items.map(item => item.id)])}>
                            <RecapIcon kind="unit" {...row.unit} setKey={row.setKey} />
                            <div>
                                <strong>{catalogLabel(row.unit.id, row.unit.name)}</strong>
                                <CarryResult row={row} showSet={showSet} />
                                <ul className="recap-build-items" role="list" aria-label="Items">
                                    {row.items.map((item, index) => <li key={index}>
                                        <RecapIcon kind="item" {...item} setKey={row.setKey} />
                                        <span>{catalogLabel(item.id, item.name)}</span>
                                    </li>)}
                                </ul>
                            </div>
                        </li>)}
                    </ol>
                </Panel>
            </div>
        </> : <Panel><p className="recap-caption">No recorded final board in this scope had a unit with at least three items.</p></Panel>}
    </Chapter>;
}

function BuildComparison({ summary, showSet }: { summary: RecapSummary; showSet: boolean }) {
    const pairs = summary.analytics?.comparisons?.builds;
    return <Chapter id="build-comparison">
        {!pairs ? <Panel><p className="recap-caption">Build comparisons are unavailable in this snapshot.</p></Panel>
            : <>
                <p className="recap-caption">
                    Up to five pairs of the two most-used exact builds for the same fully equipped unit in the same known set, ordered by combined game count. Each build needs at least three games.
                </p>
                <p className="recap-caption">
                    A match counts once per build and can count for both if different copies used both builds. These results describe recorded final boards; they don’t show that a build caused a better finish.
                </p>
                {pairs.length ? pairs.map(({ unit, setKey, builds }) => <Panel key={JSON.stringify([setKey, unit.id])} className="recap-comparison-panel">
                    <div className="recap-build-pair-heading">
                        <RecapIcon kind="unit" {...unit} setKey={setKey} />
                        <div>
                            <h3>{catalogLabel(unit.id, unit.name)}</h3>
                            {showSet && <p className="recap-caption">{setLabel(setKey)}</p>}
                        </div>
                    </div>
                    <ol className="recap-build-choices" role="list">
                        {builds.map((build, index) => <li key={JSON.stringify(build.items.map(item => item.id))}>
                            <h4>{index === 0 ? "Most used" : "Second most used"}</h4>
                            <ul className="recap-build-items" role="list" aria-label="Exact items">
                                {build.items.map((item, itemIndex) => <li key={`${item.id}:${itemIndex}`}>
                                    <RecapIcon kind="item" {...item} setKey={setKey} />
                                    <span>{catalogLabel(item.id, item.name)}</span>
                                </li>)}
                            </ul>
                            <dl className="recap-build-outcome">
                                <div><dt>Games</dt><dd>{count(build.games)}</dd></div>
                                <div><dt>Avg. place</dt><dd>{AVERAGES.format(build.avgPlacement)}</dd></div>
                                <div><dt>Top-four rate</dt><dd>{RATES.format(build.topFour / build.games)}</dd></div>
                            </dl>
                        </li>)}
                    </ol>
                </Panel>) : <Panel><p className="recap-caption">No unit in a known set had two exact builds that each appeared in at least three games in this scope.</p></Panel>}
            </>}
    </Chapter>;
}

function EndgamePlaystyle({ summary }: { summary: RecapSummary }) {
    const { endgame } = summary;
    if (!endgame) return <Chapter id="endgame">
        <Panel><p className="recap-caption">Final levels, elimination rounds, and gold left in non-wins are unavailable in this scope.</p></Panel>
    </Chapter>;

    const { levels, eliminationRounds, goldOnLoss } = endgame;
    const levelGames = levels.reduce((total, row) => total + row.games, 0);
    let roundGames = 0;
    let mostCommonRoundGames = 0;
    for (const row of eliminationRounds) {
        roundGames += row.games;
        mostCommonRoundGames = Math.max(mostCommonRoundGames, row.games);
    }
    const mostCommonRounds = eliminationRounds.filter(row => row.games === mostCommonRoundGames);
    return <Chapter id="endgame">
        <div className="recap-split-grid">
            <Panel>
                <h3>Final level</h3>
                {levelGames ? <>
                    <Splits rows={levels} getKey={row => String(row.level)} getLabel={row => `Level ${count(row.level)}`} total={levelGames} />
                    <p className="recap-caption recap-level-sample">Based on {games(levelGames)} with a reported final level.</p>
                </> : <p className="recap-caption">No final levels reported.</p>}
            </Panel>
            <Panel>
                <h3>Non-win finishes</h3>
                <div className="recap-finish">
                    <div>
                        <h4>Most common elimination {mostCommonRounds.length > 1 ? "rounds" : "round"}</h4>
                        {roundGames ? <>
                            <p className="recap-round">{mostCommonRounds.map(row => count(row.round)).join(", ")}</p>
                            <p className="recap-caption">{games(mostCommonRoundGames)}{mostCommonRounds.length > 1 && " per round"} · {games(roundGames)} with a reported Riot round number</p>
                        </> : <p className="recap-caption">No elimination rounds reported for non-wins.</p>}
                    </div>
                    <div>
                        <h4>Gold left</h4>
                        {goldOnLoss ? <>
                            <dl className="recap-facts recap-gold">
                                <div><dt>Average</dt><dd>{AVERAGES.format(goldOnLoss.total / goldOnLoss.games)}</dd></div>
                                <div><dt>Highest</dt><dd>{count(goldOnLoss.max)}</dd></div>
                            </dl>
                            <p className="recap-caption">Based on {games(goldOnLoss.games)} with reported gold.</p>
                        </> : <p className="recap-caption">No non-wins included a reported gold amount.</p>}
                    </div>
                </div>
            </Panel>
        </div>
    </Chapter>;
}

function ShareLink({ url }: { url: string }) {
    const input = useRef<HTMLInputElement>(null);
    const [status, setStatus] = useState("");

    return <Panel id="recap-share" className="recap-share" tabIndex={-1} aria-labelledby="recap-share-title">
        <h2 id="recap-share-title">Share recap</h2>
        <label htmlFor="recap-share-url">Public share link</label>
        <div className="recap-share-row">
            <input className="tf-input" id="recap-share-url" ref={input} type="url" readOnly value={url} onFocus={event => event.currentTarget.select()} />
            <Button type="button" onClick={async () => {
                try {
                    await navigator.clipboard.writeText(url);
                    setStatus("Link copied.");
                } catch {
                    input.current?.focus();
                    input.current?.select();
                    setStatus("Use your device’s copy command to copy the selected link.");
                }
            }}>Copy link</Button>
        </div>
        <p className="recap-caption" role="status">{status}</p>
        <p className="recap-caption">This recap is unlisted, not private. Anyone with the link can view it.</p>
    </Panel>;
}

function Coverage({ snapshot }: { snapshot: PublicRecap }) {
    const { through, generatedAt, skipped, summary } = snapshot;
    return <Chapter id="coverage">
        <Panel className="recap-coverage">
            <dl className="recap-facts">
                <div><dt>Readable matches included</dt><dd>{count(summary.games)}</dd></div>
                <div><dt>Unavailable matches skipped</dt><dd>{count(skipped)}</dd></div>
                <div><dt>Match cutoff (exclusive)</dt><dd><RecapDate at={through} time /></dd></div>
                <div><dt>Snapshot generated</dt><dd><RecapDate at={generatedAt} time /></dd></div>
            </dl>
            <p className="recap-caption">The snapshot covers the 2026 matches we could retrieve from <a href="https://developer.riotgames.com/apis#tft-match-v1">Riot’s TFT Match API</a>, including matches saved during earlier runs. Riot’s match history may be incomplete. Dates and cutoff use UTC.</p>
            <p className="recap-caption">Final boards aren’t replays: they don’t include everything you played or built during a game. Display names and images come from <a href="https://www.communitydragon.org/">CommunityDragon</a> when available.</p>
        </Panel>
    </Chapter>;
}

export function RecapStory({ snapshot }: { snapshot: PublicRecap }) {
    const hydrated = useHydrated();
    const { platform, name, tag, through, bySet } = snapshot;
    const [scope, setScope] = useState<string | null>("year");
    const selected = bySet?.find(set => set.setKey === scope);
    const summary = selected?.summary ?? snapshot.summary;
    const stories = summary.analytics?.stories;
    const habits = summary.analytics?.habits;
    const lastIncludedAt = through - 1;
    const hasGames = summary.games > 0;
    const url = recapUrl(snapshot, hydrated ? window.location.origin : undefined);
    return <RecapFrame>
        <PageHeader eyebrow="Teamfight Tactics · 2026 Recap"
            title={<>{name}<span className="recap-tag">#{tag}</span></>}
            description={<>{recapRegion(platform)?.label ?? platform.toUpperCase()} · Through <RecapDate at={lastIncludedAt} /></>}
            actions={<>
                <RecapSearchLink />
                <a className="tf-button tf-button--primary" href="#recap-share">Share recap</a>
            </>} />
        <div className="recap-dashboard">
            {hasGames && <RecapNav />}
            <div className="recap-story">
                {bySet && bySet.length > 0 && <Panel className="recap-scope" aria-labelledby="recap-scope-title">
                    <h2 id="recap-scope-title">Statistics scope</h2>
                    <div className="tf-segment" role="group" aria-labelledby="recap-scope-title">
                        <button type="button" className="tf-segment-item" aria-pressed={!selected}
                            onClick={() => setScope("year")}>All 2026</button>
                        {bySet.map(({ setKey }) => <button key={setKey ?? "unknown"} type="button" className="tf-segment-item"
                            aria-pressed={selected !== undefined && selected.setKey === setKey}
                            onClick={() => setScope(setKey)}>{setLabel(setKey)}</button>)}
                    </div>
                    <p className="recap-caption" role="status">
                        {selected ? setLabel(selected.setKey) : "All 2026"} · {games(summary.games)}
                    </p>
                </Panel>}
                {hasGames ? <>
                    <Placements summary={summary} />
                    <BounceBack stats={stories?.bounceBack} />
                    <Activity summary={summary} lastIncludedAt={lastIncludedAt} />
                    <PlaySessions stats={habits?.sessions} total={summary.games} setKey={selected?.setKey} />
                    <QueuesAndSets summary={summary} />
                    <BestRankedSet summary={summary} yearly={!selected} />
                    <RankedProgress stats={habits?.rankedProgress} setKey={selected?.setKey} />
                    <FinalBoards summary={summary} />
                    <CompVariety stats={stories?.variety} total={summary.games} />
                    <MemorableBoard stories={stories} />
                    <Effectiveness summary={summary} showSet={!selected} />
                    <CarryAndBuilds summary={summary} showSet={!selected} />
                    <BuildComparison summary={summary} showSet={!selected} />
                    <EndgamePlaystyle summary={summary} />
                </> : <Panel className="recap-zero">
                    <h2>No readable 2026 matches</h2>
                    <p className="recap-caption">This recap was published, but no readable match results fell within its 2026 window. That does not necessarily mean no games were played.</p>
                </Panel>}
                <Coverage snapshot={snapshot} />
                <ShareLink key={url} url={url} />
            </div>
        </div>
    </RecapFrame>;
}
