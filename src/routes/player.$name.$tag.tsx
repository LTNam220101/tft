import { useMemo, useRef, useState } from "react";
import { ClientOnly, Link, createFileRoute } from "@tanstack/react-router";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useAction } from "convex/react";
import { ConvexError } from "convex/values";
import { api } from "../../convex/_generated/api";
import type { MatchEntry, MatchParticipant, PlayerAnalysisResult } from "../../convex/riot";
import type { MatchFilters, MatchSummary, UsageRow } from "~/playerStats";
import { PlayerLookup } from "~/PlayerLookup";
import { Page } from "~/ui/primitives";
import { PLAYER_REGIONS } from "~/playerRegions";
import { RANKED_QUEUE, catalogLabel, filterMatches, mergeMatchPages, metadataValue, queueLabel, setLabel, summarizeMatches } from "~/playerStats";
import { getImageUrl, getSummonerIconUrl } from "~/utils";

export const Route = createFileRoute("/player/$name/$tag")({
    validateSearch: (search: Record<string, unknown>) => ({
        platform: PLAYER_REGIONS.find(region => region.value === search.platform)?.value ?? "vn2",
    }),
    head: ({ params }) => ({
        meta: [
            { title: `${params.name}#${params.tag} — TFT Profile | T-Flex-T` },
            { name: "description", content: "Recent TFT match history, placements, and final boards from Riot." },
            { name: "robots", content: "noindex" },
        ],
    }),
    component: PlayerComponent,
});

const PANEL = "rounded-xl border border-white/10 bg-[#12121a]";
const BUTTON = "rounded-lg border border-white/15 px-3 py-2 text-sm font-semibold text-gray-200 hover:bg-white/10 disabled:cursor-wait disabled:opacity-60";
const SELECT = "min-w-0 rounded-md border border-white/15 bg-[#191923] px-2.5 py-1.5 text-sm text-gray-100";
const CHIP = "rounded-md border border-white/10 px-3 py-1.5 text-sm font-semibold text-gray-300 hover:bg-white/5 aria-pressed:border-amber-400/50 aria-pressed:bg-amber-400/10 aria-pressed:text-amber-200";
const TAB = "border-b-2 border-transparent px-3 py-2 text-sm font-semibold text-gray-300 hover:text-white aria-pressed:border-amber-400 aria-pressed:text-amber-200";
const MATCH_DATE = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" });
const VIEWS = ["Matches", "Units", "Traits", "Items"] as const;
const FIRST_PAGE: { start: number; endTime?: number } = { start: 0 };
type View = (typeof VIEWS)[number];

function percentage(count: number, total: number) {
    return `${((count / total) * 100).toFixed(1)}%`;
}

function errorMessage(error: unknown, fallback: string) {
    return error instanceof ConvexError && typeof error.data === "string" ? error.data : fallback;
}

function costBorder(cost?: number) {
    if (cost === 2) return "border-green-500";
    if (cost === 3) return "border-blue-400";
    if (cost === 4) return "border-purple-400";
    if (cost === 5 || cost === 6) return "border-amber-400";
    if (cost === 7) return "border-rose-400";
    return "border-white/20";
}

function Portrait({ name, url, className = "" }: { name: string; url?: string; className?: string }) {
    return (
        <span aria-hidden="true" className={`relative inline-grid shrink-0 place-items-center overflow-hidden rounded border bg-[#232333] font-bold text-gray-300 ${className}`}>
            {name.charAt(0)}
            {url && (
                <img key={url} src={url} alt="" loading="lazy" className="absolute inset-0 size-full object-cover"
                    onError={event => { event.currentTarget.hidden = true; }} />
            )}
        </span>
    );
}

function placementTone(place: number) {
    if (place === 1) return "bg-amber-400 text-gray-950";
    if (place >= 2 && place <= 4) return "bg-amber-400/15 text-amber-200";
    return "bg-white/10 text-gray-200";
}

function Placement({ place }: { place: number }) {
    return (
        <span className={`grid min-w-9 shrink-0 place-items-center rounded-md px-1.5 py-1 text-sm font-bold tabular-nums ${placementTone(place)}`}>
            {place > 0 ? <><span className="sr-only">Placement </span>#{place}</> : <span aria-label="Placement unavailable">—</span>}
        </span>
    );
}

function FinalUnits({ units }: { units: MatchParticipant["units"] }) {
    if (!units.length) return <span className="text-xs text-gray-400">No final units reported</span>;
    return <span className="flex min-w-0 flex-wrap items-start gap-x-1.5 gap-y-2">
        <span className="sr-only">Final units:</span>
        {units.map((unit, index) => {
            const name = catalogLabel(unit.id, unit.name);
            const stars = Number.isInteger(unit.tier) && unit.tier >= 1 && unit.tier <= 4 ? unit.tier : 0;
            const label = stars ? `${name}, ${stars} ${stars === 1 ? "star" : "stars"}` : name;
            return <span key={`${unit.id}:${index}`} className="inline-flex w-11 shrink-0 flex-col items-center sm:w-12">
                <span className="relative flex" title={label}>
                    <Portrait name={name} url={getImageUrl(unit.iconPath)} className={`size-11 rounded-md border-2 text-sm sm:size-12 ${costBorder(unit.cost)}`} />
                    {stars > 0 && <span aria-hidden="true" className={`absolute inset-x-0 top-0 bg-black/75 text-center text-[10px] leading-3 ${stars >= 3 ? "text-amber-300" : "text-gray-100"}`}>
                        {"★".repeat(stars)}
                    </span>}
                    <span className="sr-only">{label}</span>
                </span>
                {unit.items.length > 0 && <span className="relative -mt-1 flex w-full flex-wrap justify-center gap-px">
                    {unit.items.map((item, itemIndex) => {
                        const itemName = catalogLabel(item.id, item.name);
                        return <span key={`${item.id}:${itemIndex}`} title={itemName} className="flex">
                            <Portrait name={itemName} url={getImageUrl(item.iconPath)} className="size-[13px] border-white/30 text-[8px] sm:size-3.5" />
                            <span className="sr-only">{itemName}</span>
                        </span>;
                    })}
                </span>}
            </span>;
        })}
    </span>;
}

function MatchBoard({ player, isMe }: { player: MatchParticipant; isMe: boolean }) {
    const activeTraits = player.traits.filter(trait => trait.style > 0);
    return (
        <li className={`grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-2 border-l-2 px-2.5 py-3 odd:bg-white/[.025] sm:px-3 lg:grid-cols-[auto_8rem_8rem_minmax(0,1fr)] lg:gap-3 ${isMe ? "border-amber-400 bg-amber-400/10 odd:bg-amber-400/10" : "border-transparent"}`}>
            <Placement place={player.placement} />
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-gray-400 lg:block">
                {isMe && <strong className="text-amber-300 lg:block">Your board</strong>}
                {player.level > 0 && <span className="font-semibold text-gray-200">Level {player.level}</span>}
                {player.lastRound > 0 && <span className="lg:block">Round {player.lastRound}</span>}
                <span className="lg:block">{player.goldLeft.toLocaleString()} gold left</span>
                <span className="lg:block">{player.damageDealt.toLocaleString()} player damage</span>
            </div>
            <ul aria-label="Active traits" className="col-span-full flex flex-wrap gap-1 lg:col-span-1">
                {activeTraits.map(trait => {
                    const name = catalogLabel(trait.name, trait.displayName);
                    const label = `${name} ×${trait.numUnits}`;
                    return <li key={trait.name} title={label} className="relative flex rounded bg-white/10">
                        <Portrait name={name} url={getImageUrl(trait.iconPath)} className="size-6 border-white/15 text-[10px]" />
                        <span className="sr-only">{label}</span>
                        <span aria-hidden="true" className="absolute right-0 bottom-0 rounded-tl bg-black/85 px-0.5 text-[9px] leading-tight text-gray-100">{trait.numUnits}</span>
                    </li>;
                })}
            </ul>
            <div className="col-span-full min-w-0 lg:col-span-1"><FinalUnits units={player.units} /></div>
        </li>
    );
}

function matchAnchor(id: string) {
    return `match-${id}`;
}

function MatchCard({ match }: { match: MatchEntry }) {
    const [open, setOpen] = useState(false);
    const dialog = useRef<HTMLDialogElement>(null);
    const { player } = match;
    const date = match.gameDateTime > 0 ? new Date(match.gameDateTime) : null;
    const patch = match.patch ? `Patch ${match.patch}` : "Unknown patch";
    const mode = queueLabel(match.queueId);
    const titleId = `${matchAnchor(match.id)}-title`;
    const unitsId = `${matchAnchor(match.id)}-units`;
    return (
        <article id={matchAnchor(match.id)} tabIndex={-1} className="scroll-mt-36 border-b border-white/10 last:border-b-0 focus-visible:outline focus-visible:outline-amber-400">
            <button type="button" aria-haspopup="dialog" aria-describedby={unitsId}
                aria-label={`${mode} match · ${player.placement > 0 ? `Placement ${player.placement} · ` : ""}${date ? MATCH_DATE.format(date) : patch} · View final boards`}
                className="grid w-full cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-2 px-3 py-2.5 text-left hover:bg-white/5 focus-visible:outline focus-visible:outline-amber-400 sm:gap-x-3 md:grid-cols-[auto_10rem_minmax(0,1fr)_auto]"
                onClick={() => { dialog.current?.showModal(); setOpen(true); }}>
                <Placement place={player.placement} />
                <span className="min-w-0">
                    <span className="block text-sm font-semibold text-gray-100">{mode}</span>
                    <span className="block wrap-anywhere text-xs text-gray-400">{setLabel(match.setKey)} · {patch}</span>
                    {date && <time className="block text-xs text-gray-400" dateTime={date.toISOString()}>{MATCH_DATE.format(date)}</time>}
                </span>
                <span id={unitsId} className="col-span-full row-start-2 min-w-0 md:col-span-1 md:col-start-3 md:row-start-1"><FinalUnits units={player.units} /></span>
                <span className="col-start-3 row-start-1 shrink-0 text-xs font-semibold text-amber-300 md:col-start-4">Final boards <span aria-hidden="true">↗</span></span>
            </button>
            <dialog ref={dialog} aria-labelledby={titleId} onClose={() => setOpen(false)}
                className="fixed inset-0 m-auto max-h-[88dvh] w-[calc(100%-1rem)] max-w-5xl overflow-y-auto overscroll-contain rounded-xl border border-white/15 bg-[#16161f] text-gray-100 shadow-2xl backdrop:bg-black/75 sm:w-[calc(100%-2rem)]">
                <header className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-white/10 bg-[#16161f] p-3 sm:px-4">
                    <div className="min-w-0">
                        <h3 id={titleId} className="text-base font-bold">{mode} · Final boards</h3>
                        <p className="mt-0.5 text-xs text-gray-400">
                            {setLabel(match.setKey)} · {patch}{date && <> · <time dateTime={date.toISOString()}>{MATCH_DATE.format(date)}</time></>}
                        </p>
                    </div>
                    <form method="dialog" className="shrink-0">
                        <button type="submit" aria-label="Close final boards" className="grid size-8 place-items-center rounded-md border border-white/15 text-xl leading-none text-gray-200 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-amber-400">×</button>
                    </form>
                </header>
                {open && <ol className="divide-y divide-white/10" aria-label="Lobby final boards">
                    {[...match.participants].sort((a, b) => (a.placement || Infinity) - (b.placement || Infinity)).map(participant => (
                        <MatchBoard key={participant.puuid} player={participant} isMe={participant.puuid === player.puuid} />
                    ))}
                </ol>}
            </dialog>
        </article>
    );
}

function Stat({ label, value, detail }: { label: string; value: string | number; detail?: string }) {
    return (
        <div className="rounded-md bg-white/5 px-3 py-2">
            <dt className="text-xs text-gray-400">{label}</dt>
            <dd className="text-xl font-bold tabular-nums">{value}</dd>
            {detail && <dd className="text-[11px] text-gray-400">{detail}</dd>}
        </div>
    );
}

function SampleOverview({ summary }: { summary: MatchSummary }) {
    const { placement, games, firstPlaces } = summary;
    const maxPlacementCount = placement ? Math.max(...placement.distribution) : 1;
    return (
        <section aria-labelledby="sample-performance">
            <h2 id="sample-performance" className="mb-2 text-sm font-semibold text-gray-200">Sample performance</h2>
            <dl className="grid grid-cols-2 gap-1.5 sm:grid-cols-[repeat(auto-fit,minmax(6.75rem,1fr))]">
                <Stat label="Games" value={games} />
                <Stat label="First places" value={firstPlaces} />
                {placement && <Stat label="Avg. placement" value={placement.average.toFixed(2)} />}
                {placement && placement.topFour !== null && (
                    <Stat label="Ranked top four" value={percentage(placement.topFour, placement.games)} detail={`${placement.topFour} of ${placement.games} placed`} />
                )}
            </dl>
            {games > 0 && (
                <>
                    {!placement && <p className="mt-2 text-xs text-gray-400">Placement comparisons need recorded placements from a single Ranked or Normal queue. Top-four rate is Ranked only.</p>}
                    {placement && placement.games < games && <p className="mt-2 text-xs text-gray-400">Placement statistics use the {placement.games} games with a recorded placement.</p>}
                    <details className="mt-2 text-xs text-gray-300">
                        <summary className="w-fit cursor-pointer py-0.5 font-semibold text-gray-300 hover:text-white">
                            {placement ? "Placement distribution" : "Games by mode"}
                        </summary>
                        {placement ? (
                            <ol aria-label="Games by placement" className="mt-2 grid grid-cols-8 gap-1.5 text-center tabular-nums">
                                {placement.distribution.map((count, index) => (
                                    <li key={index} className="min-w-0">
                                        <span className="sr-only">Placement {index + 1}: </span>
                                        <span>{count}<span className="sr-only"> games</span></span>
                                        <div aria-hidden="true" className="mt-1 flex h-12 items-end rounded-sm bg-white/5">
                                            <span className={`w-full rounded-sm ${index < 4 ? "bg-amber-400/80" : "bg-slate-400/70"}`}
                                                style={{ height: `${100 * count / maxPlacementCount}%` }} />
                                        </div>
                                        <span aria-hidden="true" className="text-gray-400">#{index + 1}</span>
                                    </li>
                                ))}
                            </ol>
                        ) : (
                            <ul className="mt-1 flex flex-wrap gap-1.5">
                                {summary.queues.map(([queueId, count]) => (
                                    <li key={queueId ?? "unknown"} className="rounded bg-white/5 px-2 py-1 tabular-nums">
                                        {queueLabel(queueId)} · {count}
                                    </li>
                                ))}
                            </ul>
                        )}
                    </details>
                </>
            )}
        </section>
    );
}

const placementY = (place: number) => 16 + (place - 1) * 18;

function RecentPlacements({ matches }: { matches: ReadonlyArray<MatchEntry> }) {
    const recent = matches.slice(0, 20).reverse();
    const points = recent.map(({ id, player, queueId }, index) => {
        const place = player.placement;
        if ((queueId !== RANKED_QUEUE && queueId !== 1090) || !Number.isInteger(place) || place < 1 || place > 8) return null;
        return { id, queueId, place, x: 38 + index * 342 / Math.max(1, recent.length - 1), y: placementY(place) };
    });
    return (
        <section aria-labelledby="recent-placements" className={`${PANEL} px-3 py-3 sm:px-4`}>
            <h2 id="recent-placements" className="text-sm font-semibold">Recent placements</h2>
            {points.some(Boolean) ? (
                <>
                    <p className="mt-1 text-xs text-gray-400">Last {recent.length} selected games, oldest to newest. Open a point to jump to its match.</p>
                    <svg viewBox="0 0 396 156" role="group" aria-label="Placement over time, first place at the top" className="mt-2 block h-auto w-full max-w-3xl overflow-visible">
                        <rect x="31" y="7" width="357" height="72" rx="4" className="fill-amber-400/10" />
                        {Array.from({ length: 8 }, (_, index) => {
                            const place = index + 1;
                            const y = placementY(place);
                            return <g key={place} aria-hidden="true" className="text-gray-400">
                                <line x1="31" x2="388" y1={y} y2={y} stroke="currentColor" strokeOpacity=".2" />
                                <text x="0" y={y + 4} fontSize="12" fill="currentColor">#{place}</text>
                            </g>;
                        })}
                        {points.map((point, index) => {
                            if (!point) return null;
                            const previous = points[index - 1];
                            const label = `Match ${recent.length - index} · ${queueLabel(point.queueId)} · Placement ${point.place}`;
                            return <g key={point.id}>
                                {previous?.queueId === point.queueId && <line aria-hidden="true" x1={previous.x} y1={previous.y} x2={point.x} y2={point.y}
                                    strokeWidth="2" className="stroke-amber-300/65" />}
                                <a href={`#${matchAnchor(point.id)}`} aria-label={label} className="group outline-none">
                                    <title>{label}</title>
                                    <circle cx={point.x} cy={point.y} r="9" fill="transparent" />
                                    <circle cx={point.x} cy={point.y} r="4" strokeWidth="2" className={`${point.place <= 4 ? "fill-amber-400" : "fill-slate-300"} stroke-[#12121a] group-hover:stroke-white group-focus-visible:stroke-white`} />
                                </a>
                            </g>;
                        })}
                    </svg>
                    {points.some(point => point === null) && <p className="text-xs text-gray-400">Gaps mark other modes or missing placements.</p>}
                </>
            ) : <p className="mt-1 text-xs text-gray-400">No Ranked or Normal placements in the recent sample.</p>}
        </section>
    );
}

function UsageList({ view, rows, games, comparePlacement }: { view: Exclude<View, "Matches">; rows: Array<UsageRow>; games: number; comparePlacement: boolean }) {
    const detail = view === "Units" ? "Units present" : view === "Traits" ? "Active traits" : "Equipped items";
    return (
        <>
            <p className="mb-3 text-sm text-gray-400">{detail} on your final boards, counted once per game per set. Usage is a share of the {games} selected games.</p>
            {rows.length ? (
                <ul aria-label={`${view} usage`} className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {rows.map(row => {
                        const name = catalogLabel(row.id, row.name);
                        return (
                            <li key={`${row.setKey}:${row.id}`} title={row.id} className="flex items-start gap-2.5 rounded-lg border border-white/10 px-3 py-2">
                                <Portrait name={name} url={getImageUrl(row.iconPath)} className={`size-9 text-xs ${costBorder(row.cost)}`} />
                                <div className="min-w-0 text-xs text-gray-400">
                                    <div className="wrap-anywhere text-sm font-semibold text-gray-100">{name}</div>
                                    <div>{setLabel(row.setKey)} · {row.games} {row.games === 1 ? "game" : "games"} ({percentage(row.games, games)})</div>
                                    {comparePlacement && row.placementGames > 0 && (
                                        <div className="mt-0.5 text-gray-300">Avg. place {(row.placementSum / row.placementGames).toFixed(2)} · {row.placementGames} with placement</div>
                                    )}
                                </div>
                            </li>
                        );
                    })}
                </ul>
            ) : <p className="text-sm text-gray-300">No {view.toLowerCase()} reported in the selected final boards.</p>}
        </>
    );
}

function PlayerHeader({ data, platform }: { data: PlayerAnalysisResult; platform: string }) {
    const { account, summoner, rankedTFT } = data;
    const region = PLAYER_REGIONS.find(entry => platform === entry.value)?.label ?? platform.toUpperCase();
    return (
        <header className="min-w-0">
            <div className="flex min-w-0 items-center gap-3">
                <Portrait name={account.gameName} url={summoner ? getSummonerIconUrl(summoner.profileIconId) : undefined} className="size-12 border-white/15 text-lg sm:size-16" />
                <div className="min-w-0">
                    <h1 className="wrap-anywhere text-2xl font-bold">{account.gameName}<span className="ml-1 text-base font-normal text-gray-400">#{account.tagLine}</span></h1>
                    <p className="mt-0.5 text-sm text-gray-400">{region}{summoner && ` · Level ${summoner.summonerLevel}`}</p>
                </div>
            </div>
            <div className="mt-3 border-t border-white/10 pt-2.5 text-sm">
                <div className="text-xs font-semibold text-gray-400">Current ranked standing · Riot</div>
                {rankedTFT ? (
                    <>
                        <div className="mt-0.5 font-semibold text-amber-300"><span className="capitalize">{rankedTFT.tier.toLowerCase()}</span> {rankedTFT.rank} · {rankedTFT.leaguePoints} LP</div>
                        <div className="text-xs text-gray-400">{rankedTFT.wins}W / {rankedTFT.losses}L (not filtered)</div>
                    </>
                ) : <div className="mt-0.5 text-gray-300">Ranked standing not available</div>}
            </div>
        </header>
    );
}

function ProfileLoading({ name, tag }: { name: string; tag: string }) {
    return (
        <section role="status" className={`${PANEL} p-4`}>
            <h1 className="wrap-anywhere text-xl font-bold">{name}#{tag}</h1>
            <p className="mt-1 text-sm text-gray-400">Loading TFT profile and recent matches…</p>
        </section>
    );
}

function ProfileDashboard({ name, tag, platform }: { name: string; tag: string; platform: string }) {
    const analyze = useAction(api.riot.getPlayerAnalysis);
    const [filters, setFilters] = useState<MatchFilters>({ queue: RANKED_QUEUE, set: "", patch: "" });
    const [view, setView] = useState<View>("Matches");
    const query = useInfiniteQuery({
        queryKey: ["riot-player-analysis", name, tag, platform],
        queryFn: ({ pageParam }) => analyze({ gameName: name, tagLine: tag, platform, ...pageParam }),
        initialPageParam: FIRST_PAGE,
        getNextPageParam: (last, pages) => last.nextStart === null ? undefined : { start: last.nextStart, endTime: pages[0].endTime },
        staleTime: Infinity,
        retry: false,
        retryOnMount: false,
    });
    const pages = query.data?.pages;
    const sample = useMemo(() => pages ? mergeMatchPages(pages) : null, [pages]);
    const matches = useMemo(() => sample ? filterMatches(sample.matches, filters) : null, [sample, filters]);
    const summary = useMemo(() => matches ? summarizeMatches(matches) : null, [matches]);

    if (!sample || !matches || !summary || !pages) {
        return query.isError ? (
            <section className={`${PANEL} space-y-3 p-4`}>
                <div role="alert">
                    <h1 className="wrap-anywhere text-xl font-bold">Could not load {name}#{tag}</h1>
                    <p className="mt-1 text-sm text-red-300">{errorMessage(query.error, "Could not reach the TFT profile service. Try again shortly.")}</p>
                </div>
                <button type="button" className={BUTTON} onClick={() => { void query.refetch(); }}>Retry</button>
            </section>
        ) : <ProfileLoading name={name} tag={tag} />;
    }

    return (
        <>
            <section aria-label="Match sample filters" className={PANEL}>
                <div role="group" aria-label="Set" className="flex flex-wrap gap-1.5 px-3 py-2.5">
                    <button type="button" className={CHIP} aria-pressed={!filters.set} onClick={() => setFilters(previous => ({ ...previous, set: "" }))}>
                        All sets
                    </button>
                    {sample.sets.map(set => {
                        const value = metadataValue(set);
                        return (
                            <button key={value} type="button" className={CHIP} aria-pressed={filters.set === value}
                                onClick={() => setFilters(previous => ({ ...previous, set: value }))}>{setLabel(set)}</button>
                        );
                    })}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-x-4 border-t border-white/10 px-2">
                    <div role="group" aria-label="Queue" className="flex flex-wrap gap-x-1">
                        <button type="button" className={TAB} aria-pressed={filters.queue === "all"}
                            onClick={() => setFilters(previous => ({ ...previous, queue: "all" }))}>All queues</button>
                        <button type="button" className={TAB} aria-pressed={filters.queue === RANKED_QUEUE}
                            onClick={() => setFilters(previous => ({ ...previous, queue: RANKED_QUEUE }))}>{queueLabel(RANKED_QUEUE)}</button>
                        {sample.queues.map(queue => queue !== RANKED_QUEUE && (
                            <button key={queue ?? "unknown"} type="button" className={TAB} aria-pressed={filters.queue === queue}
                                onClick={() => setFilters(previous => ({ ...previous, queue }))}>{queueLabel(queue)}</button>
                        ))}
                    </div>
                    {sample.patches.some(patch => patch !== null) && (
                        <label className="flex min-w-0 items-center gap-2 px-1 py-1.5 text-xs text-gray-400">Game patch
                            <select className={SELECT} value={filters.patch} onChange={event => {
                                const patch = event.currentTarget.value;
                                setFilters(previous => ({ ...previous, patch }));
                            }}>
                                <option value="">All patches</option>
                                {sample.patches.map(patch => <option key={metadataValue(patch)} value={metadataValue(patch)}>{patch ?? "Unknown patch"}</option>)}
                            </select>
                        </label>
                    )}
                </div>
            </section>
            <div className={`${PANEL} grid gap-4 p-3 sm:p-4 lg:grid-cols-[minmax(15rem,1fr)_minmax(0,2fr)] lg:gap-5`}>
                <PlayerHeader data={pages[0]} platform={platform} />
                <SampleOverview summary={summary} />
            </div>
            {matches.length ? (
                <>
                    {view === "Matches" && <RecentPlacements matches={matches} />}
                    <section aria-label="Match and board details" className={PANEL}>
                        <div role="group" aria-label="Detail view" className="flex flex-wrap gap-x-1 border-b border-white/10 px-2">
                            {VIEWS.map(option => (
                                <button key={option} type="button" aria-pressed={view === option} onClick={() => setView(option)} className={TAB}>
                                    {option}
                                </button>
                            ))}
                        </div>
                        {view === "Matches" ? (
                            <div>
                                {matches.map(match => <MatchCard key={match.id} match={match} />)}
                            </div>
                        ) : (
                            <div className="p-3">
                                <UsageList view={view} rows={view === "Units" ? summary.units : view === "Traits" ? summary.traits : summary.items}
                                    games={summary.games} comparePlacement={summary.placement !== null} />
                            </div>
                        )}
                    </section>
                </>
            ) : (
                <section className={`${PANEL} space-y-2 p-3 sm:p-4`}>
                    <h2 className="text-base font-semibold">{sample.matches.length ? "No matches in this selection" : "No readable matches loaded"}</h2>
                    <p className="text-sm text-gray-400">{sample.matches.length ? "Try widening the filters to see more of the loaded sample." : "There is no match data to summarize for this sample."}</p>
                    {sample.matches.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                            {filters.queue !== "all" && <button type="button" className={BUTTON} onClick={() => setFilters(previous => ({ ...previous, queue: "all" }))}>Show all queues</button>}
                            {(filters.set || filters.patch) && (
                                <button type="button" className={BUTTON} onClick={() => setFilters(previous => ({ ...previous, set: "", patch: "" }))}>Clear set and patch</button>
                            )}
                        </div>
                    )}
                </section>
            )}
            <section aria-label="Match sample coverage" className={`${PANEL} space-y-2 p-3`}>
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                    <div role="status" aria-atomic="true">
                        <p className="text-sm text-gray-300"><strong>{matches.length}</strong> selected of <strong>{sample.matches.length}</strong> unique matches loaded.</p>
                        {sample.skipped > 0 && <p className="mt-0.5 text-xs text-amber-300">Partial data: {sample.skipped} unavailable {sample.skipped === 1 ? "match" : "matches"} skipped.</p>}
                    </div>
                    {query.hasNextPage && (
                        <button type="button" className={BUTTON} disabled={query.isFetchingNextPage}
                            onClick={() => { void query.fetchNextPage({ cancelRefetch: false }); }}>
                            {query.isFetchingNextPage ? "Loading older matches…" : query.isFetchNextPageError ? "Retry loading older matches" : "Load older matches"}
                        </button>
                    )}
                </div>
                {query.isFetchNextPageError && <p role="alert" className="text-sm text-red-300">{errorMessage(query.error, "Could not load older matches. Your current sample is unchanged.")}</p>}
                <p className="text-xs text-gray-400">
                    {query.hasNextPage ? "Filters only affect matches already loaded." : "No more matches in this lookup (up to 100 recent match IDs)."}
                </p>
            </section>
        </>
    );
}

function PlayerComponent() {
    const { name, tag } = Route.useParams();
    const { platform } = Route.useSearch();
    return (
        <Page className="space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <PlayerLookup key={platform} initialPlatform={platform} />
                <Link to="/recap/2026/$platform/$name/$tag" params={{ platform, name, tag }} className="tf-button">2026 Recap</Link>
            </div>
            <ClientOnly fallback={<ProfileLoading name={name} tag={tag} />}>
                <ProfileDashboard key={JSON.stringify([name, tag, platform])} name={name} tag={tag} platform={platform} />
            </ClientOnly>
            <p className="px-1 text-xs leading-relaxed text-gray-400">
                Sources: <a href="https://developer.riotgames.com/apis#tft-match-v1" className="underline hover:text-gray-200">Riot’s TFT Match API</a> and set catalogs from <a href="https://www.communitydragon.org/" className="underline hover:text-gray-200">CommunityDragon</a>. Catalog entries may be missing for older sets; game patch is the version Riot reported. These are final boards, not turn-by-turn or augment histories, and the sample is not a lifetime record.
            </p>
        </Page>
    );
}
