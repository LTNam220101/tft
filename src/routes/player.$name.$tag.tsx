import { useMemo, useState } from "react";
import { ClientOnly, Link, createFileRoute } from "@tanstack/react-router";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useAction } from "convex/react";
import { ConvexError } from "convex/values";
import { api } from "../../convex/_generated/api";
import type { MatchEntry, MatchParticipant, PlayerAnalysisResult } from "../../convex/riot";
import type { MatchFilters, MatchSummary, UsageRow } from "~/playerStats";
import { PLAYER_REGIONS } from "~/playerRegions";
import { catalogLabel, filterMatches, mergeMatchPages, metadataValue, queueLabel, setLabel, summarizeMatches } from "~/playerStats";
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
const SELECT = "mt-1 block w-full min-w-0 rounded-lg border border-white/15 bg-[#191923] px-3 py-2.5 text-sm text-gray-100";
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
    if (cost === 5) return "border-amber-400";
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

function Placement({ place }: { place: number }) {
    return (
        <span className={`grid min-w-10 shrink-0 place-items-center rounded-lg px-2 py-1.5 text-sm font-bold tabular-nums ${place === 1 ? "bg-amber-400 text-gray-950" : "bg-white/10 text-gray-100"}`}>
            {place > 0 ? <><span className="sr-only">Placement </span>#{place}</> : <span aria-label="Placement unavailable">—</span>}
        </span>
    );
}

function MatchBoard({ player, isMe }: { player: MatchParticipant; isMe: boolean }) {
    const activeTraits = player.traits.filter(trait => trait.style > 0);
    return (
        <li className={`rounded-lg border p-3 ${isMe ? "border-amber-500/35 bg-amber-400/5" : "border-white/10 bg-black/15"}`}>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-gray-300">
                <Placement place={player.placement} />
                {isMe && <strong className="text-amber-300">Your board</strong>}
                {player.level > 0 && <span>Level {player.level}</span>}
                {player.lastRound > 0 && <span>Last round: {player.lastRound}</span>}
                <span>{player.goldLeft.toLocaleString()} gold left</span>
                <span>{player.damageDealt.toLocaleString()} damage to players</span>
            </div>
            <ul aria-label="Active traits" className="mt-3 flex flex-wrap gap-1.5 text-xs text-gray-200">
                {activeTraits.map(trait => {
                    const name = catalogLabel(trait.name, trait.displayName);
                    return (
                        <li key={trait.name} title={trait.name} className="flex min-w-0 max-w-full items-center gap-1.5 rounded bg-white/10 px-2 py-1">
                            <Portrait name={name} url={getImageUrl(trait.iconPath)} className="size-5 border-white/15 text-[10px]" />
                            <span className="wrap-anywhere">{name} ×{trait.numUnits}</span>
                        </li>
                    );
                })}
            </ul>
            {player.units.length ? (
                <ul aria-label="Final units" className="mt-3 grid grid-cols-1 gap-2 min-[400px]:grid-cols-2 sm:grid-cols-3 lg:grid-cols-4">
                    {player.units.map((unit, index) => {
                        const name = catalogLabel(unit.id, unit.name);
                        return (
                            <li key={`${unit.id}:${index}`} className="min-w-0 rounded-lg bg-white/5 p-2">
                                <div title={unit.id} className="flex items-center gap-2">
                                    <Portrait name={name} url={getImageUrl(unit.iconPath)} className={`size-8 text-xs ${costBorder(unit.cost)}`} />
                                    <span className="min-w-0 wrap-anywhere text-xs font-semibold text-gray-100">{name}{unit.tier > 0 && <span className="ml-1 whitespace-nowrap text-amber-300">{unit.tier}★</span>}</span>
                                </div>
                                {unit.items.length > 0 && (
                                    <ul aria-label="Equipped items" className="mt-2 flex flex-wrap gap-1">
                                        {unit.items.map((item, itemIndex) => {
                                            const itemName = catalogLabel(item.id, item.name);
                                            return (
                                                <li key={`${item.id}:${itemIndex}`} title={item.iconPath ? itemName : `${itemName} (${item.id})`} className="flex min-w-0 max-w-full items-center gap-1 text-[11px] text-gray-300">
                                                    <Portrait name={itemName} url={getImageUrl(item.iconPath)} className="size-6 border-white/15" />
                                                    <span className={item.iconPath ? "sr-only" : "wrap-anywhere"}>{itemName}</span>
                                                </li>
                                            );
                                        })}
                                    </ul>
                                )}
                            </li>
                        );
                    })}
                </ul>
            ) : <p className="mt-2 text-sm text-gray-400">No units reported on this board.</p>}
        </li>
    );
}

function MatchCard({ match }: { match: MatchEntry }) {
    const [open, setOpen] = useState(false);
    const { player } = match;
    return (
        <details className="group rounded-lg border border-white/10 open:bg-black/15" onToggle={event => setOpen(event.currentTarget.open)}>
            <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 rounded-lg px-3 py-3 hover:bg-white/5 [&::-webkit-details-marker]:hidden">
                <Placement place={player.placement} />
                <span className="min-w-0 flex-1 basis-28 text-sm">
                    <span className="block font-semibold text-gray-100">{queueLabel(match.queueId)}</span>
                    <span className="mt-0.5 block wrap-anywhere text-xs text-gray-400">
                        {setLabel(match.setKey)} · {match.patch ? `Game patch ${match.patch}` : "Unknown patch"}
                        {match.gameDateTime > 0 && <> · <time dateTime={new Date(match.gameDateTime).toISOString()}>{MATCH_DATE.format(match.gameDateTime)}</time></>}
                    </span>
                </span>
                <span className="ml-auto flex shrink-0 items-center gap-2 text-xs font-semibold text-amber-300">
                    <span className="group-open:hidden">Final boards</span>
                    <span className="hidden group-open:inline">Hide boards</span>
                    <span aria-hidden="true" className="text-base group-open:rotate-180">⌄</span>
                </span>
                {player.units.length > 0 && (
                    <span className="flex w-full flex-wrap gap-1" aria-label="Your final units">
                        {player.units.map((unit, index) => {
                            const name = catalogLabel(unit.id, unit.name);
                            return (
                                <span title={`${name}${unit.tier > 0 ? ` · ${unit.tier}★` : ""}`} key={`${unit.id}:${index}`}>
                                    <Portrait name={name} url={getImageUrl(unit.iconPath)} className={`size-7 text-xs sm:size-8 ${costBorder(unit.cost)}`} />
                                    <span className="sr-only">{name}</span>
                                </span>
                            );
                        })}
                    </span>
                )}
            </summary>
            {open && (
                <div className="px-3 pb-3">
                    <p className="mb-2 text-xs text-gray-400">Final boards from Riot · {match.participants.length} players reported</p>
                    <ul className="space-y-2">
                        {[...match.participants].sort((a, b) => (a.placement || Infinity) - (b.placement || Infinity)).map(participant => (
                            <MatchBoard key={participant.puuid} player={participant} isMe={participant.puuid === player.puuid} />
                        ))}
                    </ul>
                </div>
            )}
        </details>
    );
}

function SampleOverview({ summary }: { summary: MatchSummary }) {
    const { placement, games, firstPlaces } = summary;
    const topFour = placement?.topFour ?? null;
    return (
        <section className={`${PANEL} space-y-4 p-4`} aria-label="Placement statistics">
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                <div>
                    <h2 className="text-base font-semibold">Sample performance</h2>
                    <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-2 lg:grid-cols-3">
                        <div className="rounded-lg bg-white/5 p-3">
                            <dt className="text-xs text-gray-400">First places</dt>
                            <dd className="mt-1 text-lg font-bold tabular-nums">{firstPlaces}</dd>
                        </div>
                        {placement && (
                            <div className="rounded-lg bg-white/5 p-3">
                                <dt className="text-xs text-gray-400">Average place</dt>
                                <dd className="mt-1 text-lg font-bold tabular-nums">{placement.average.toFixed(2)}</dd>
                            </div>
                        )}
                        {placement && topFour !== null && (
                            <div className="rounded-lg bg-white/5 p-3">
                                <dt className="text-xs text-gray-400">Ranked top four</dt>
                                <dd className="mt-1 text-lg font-bold tabular-nums">{percentage(topFour, placement.games)}</dd>
                                <dd className="text-xs text-gray-400">{topFour} of {placement.games} placed games</dd>
                            </div>
                        )}
                    </dl>
                    {topFour === null && <p className="mt-3 text-xs text-gray-400">Top-four rate is only shown for a ranked-only sample with recorded placements.</p>}
                    {!placement && <p className="mt-1 text-xs text-gray-400">Placement averages are only compared within a single standard Ranked or Normal queue.</p>}
                    {placement && placement.games < games && <p className="mt-3 text-xs text-gray-400">Average and distribution use the {placement.games} games with a recorded placement.</p>}
                </div>
                <div>
                    {placement ? (
                        <>
                            <h3 className="text-sm font-semibold">Placement distribution</h3>
                            <ul className="mt-2 space-y-1">
                                {placement.distribution.map((count, index) => (
                                    <li key={index} className="flex items-center gap-2 text-xs tabular-nums text-gray-300">
                                        <span className="w-5">#{index + 1}</span>
                                        <span aria-hidden="true" className="h-2 flex-1 overflow-hidden rounded-full bg-white/10">
                                            <span className="block h-full rounded-full bg-amber-400" style={{ width: percentage(count, placement.games) }} />
                                        </span>
                                        <span className="min-w-6 text-right">{count}<span className="sr-only"> games</span></span>
                                    </li>
                                ))}
                            </ul>
                        </>
                    ) : (
                        <>
                            <h3 className="text-sm font-semibold">Games by mode</h3>
                            <ul className="mt-2 divide-y divide-white/10 text-sm text-gray-300">
                                {summary.queues.map(([queueId, count]) => (
                                    <li key={queueId ?? "unknown"} className="flex justify-between gap-3 py-1.5">
                                        <span>{queueLabel(queueId)}</span><span className="tabular-nums">{count}</span>
                                    </li>
                                ))}
                            </ul>
                        </>
                    )}
                </div>
            </div>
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
        <header className={`${PANEL} flex flex-wrap items-center justify-between gap-4 p-4`}>
            <div className="flex min-w-0 items-center gap-3">
                <Portrait name={account.gameName} url={summoner ? getSummonerIconUrl(summoner.profileIconId) : undefined} className="size-12 border-white/15 text-lg sm:size-16" />
                <div className="min-w-0">
                    <h1 className="wrap-anywhere text-2xl font-bold">{account.gameName}<span className="ml-1 text-base font-normal text-gray-400">#{account.tagLine}</span></h1>
                    <p className="mt-0.5 text-sm text-gray-400">{region}{summoner && ` · Level ${summoner.summonerLevel}`}</p>
                </div>
            </div>
            <div className="text-sm">
                <div className="text-xs font-semibold text-gray-400">Ranked standing · Riot</div>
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
    const [filters, setFilters] = useState<MatchFilters>({ queue: "ranked", set: "", patch: "" });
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
            <PlayerHeader data={pages[0]} platform={platform} />
            <section aria-label="Match sample filters" className={`${PANEL} space-y-3 p-4`}>
                <div role="status" aria-atomic="true">
                    <h2 className="text-base font-semibold">Observed match sample</h2>
                    <p className="mt-0.5 text-sm text-gray-300"><strong>{matches.length}</strong> selected of <strong>{sample.matches.length}</strong> unique matches loaded.</p>
                    {sample.skipped > 0 && <p className="mt-1 text-sm text-amber-300">Partial data: {sample.skipped} unavailable {sample.skipped === 1 ? "match" : "matches"} skipped.</p>}
                </div>
                <div className="grid gap-2 sm:grid-cols-3">
                    <label className="text-sm text-gray-300">Queue
                        <select className={SELECT} value={filters.queue} onChange={event => {
                            const queue = event.currentTarget.value === "all" ? "all" : "ranked";
                            setFilters(previous => ({ ...previous, queue }));
                        }}>
                            <option value="ranked">Ranked</option>
                            <option value="all">All queues</option>
                        </select>
                    </label>
                    <label className="text-sm text-gray-300">Set
                        <select className={SELECT} value={filters.set} onChange={event => {
                            const set = event.currentTarget.value;
                            setFilters(previous => ({ ...previous, set }));
                        }}>
                            <option value="">All sets</option>
                            {sample.sets.map(set => <option key={metadataValue(set)} value={metadataValue(set)}>{setLabel(set)}</option>)}
                        </select>
                    </label>
                    <label className="text-sm text-gray-300">Game patch
                        <select className={SELECT} value={filters.patch} onChange={event => {
                            const patch = event.currentTarget.value;
                            setFilters(previous => ({ ...previous, patch }));
                        }}>
                            <option value="">All patches</option>
                            {sample.patches.map(patch => <option key={metadataValue(patch)} value={metadataValue(patch)}>{patch ?? "Unknown patch"}</option>)}
                        </select>
                    </label>
                </div>
                {query.isFetchNextPageError && <p role="alert" className="text-sm text-red-300">{errorMessage(query.error, "Could not load older matches. Your current sample is unchanged.")}</p>}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    {query.hasNextPage && (
                        <button type="button" className={BUTTON} disabled={query.isFetchingNextPage}
                            onClick={() => { void query.fetchNextPage({ cancelRefetch: false }); }}>
                            {query.isFetchingNextPage ? "Loading older matches…" : query.isFetchNextPageError ? "Retry loading older matches" : "Load older matches"}
                        </button>
                    )}
                    <p className="text-xs text-gray-400">
                        {query.hasNextPage ? "Filters only affect matches already loaded." : "No more matches in this lookup (up to 100 recent match IDs)."}
                    </p>
                </div>
            </section>
            {matches.length ? (
                <>
                    <SampleOverview summary={summary} />
                    <section aria-label="Match and board details" className={`${PANEL} space-y-3 p-4`}>
                        <div role="group" aria-label="Detail view" className="flex flex-wrap gap-2">
                            {VIEWS.map(option => (
                                <button key={option} type="button" aria-pressed={view === option} onClick={() => setView(option)}
                                    className={`${BUTTON} aria-pressed:border-amber-400/50 aria-pressed:bg-amber-400/10 aria-pressed:text-amber-200`}>
                                    {option}
                                </button>
                            ))}
                        </div>
                        {view === "Matches" ? (
                            <div className="space-y-2">
                                {matches.map(match => <MatchCard key={match.id} match={match} />)}
                            </div>
                        ) : (
                            <UsageList view={view} rows={view === "Units" ? summary.units : view === "Traits" ? summary.traits : summary.items}
                                games={summary.games} comparePlacement={summary.placement !== null} />
                        )}
                    </section>
                </>
            ) : (
                <section className={`${PANEL} space-y-2 p-4`}>
                    <h2 className="text-base font-semibold">{sample.matches.length ? "No matches in this selection" : "No readable matches loaded"}</h2>
                    <p className="text-sm text-gray-400">{sample.matches.length ? "Try widening the filters to see more of the loaded sample." : "There is no match data to summarize for this sample."}</p>
                    {sample.matches.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                            {filters.queue === "ranked" && <button type="button" className={BUTTON} onClick={() => setFilters(previous => ({ ...previous, queue: "all" }))}>Show all queues</button>}
                            {(filters.set || filters.patch) && (
                                <button type="button" className={BUTTON} onClick={() => setFilters(previous => ({ ...previous, set: "", patch: "" }))}>Clear set and patch</button>
                            )}
                        </div>
                    )}
                </section>
            )}
        </>
    );
}

function PlayerComponent() {
    const { name, tag } = Route.useParams();
    const { platform } = Route.useSearch();
    return (
        <main className="min-h-screen bg-[#0a0a0f] px-3 py-6 text-gray-100 sm:px-4">
            <div className="mx-auto max-w-5xl space-y-4">
                <Link to="/stats" className="inline-block rounded py-1 text-sm font-semibold text-amber-300 hover:text-amber-200">← Player search</Link>
                <ClientOnly fallback={<ProfileLoading name={name} tag={tag} />}>
                    <ProfileDashboard key={JSON.stringify([name, tag, platform])} name={name} tag={tag} platform={platform} />
                </ClientOnly>
                <p className="px-1 text-xs leading-relaxed text-gray-400">
                    Sources: <a href="https://developer.riotgames.com/apis#tft-match-v1" className="underline hover:text-gray-200">Riot’s TFT Match API</a> and set catalogs from <a href="https://www.communitydragon.org/" className="underline hover:text-gray-200">CommunityDragon</a>. Catalog entries may be missing for older sets; game patch is the version Riot reported. These are final boards, not turn-by-turn or augment histories, and the sample is not a lifetime record.
                </p>
            </div>
        </main>
    );
}
