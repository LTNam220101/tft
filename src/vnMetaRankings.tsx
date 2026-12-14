import { useMemo, useState } from "react";
import { useQuery } from "convex/react";
import { api } from "../convex/_generated/api";
import { itemAlias } from "../convex/riotPlayer";
import type { KeyboardEvent } from "react";
import type { MetaRow, MetaSnapshot } from "../convex/vnMetaModel";
import { getImageUrl } from "~/utils";

const VIEWS = [
    { id: "comps", label: "Comps" },
    { id: "units", label: "Units" },
    { id: "traits", label: "Traits" },
    { id: "items", label: "Items" },
] as const;
const SORTS = [
    { id: "pick", label: "Pick rate" },
    { id: "top4", label: "Top 4 rate" },
    { id: "win", label: "Win rate" },
    { id: "placement", label: "Avg. place" },
] as const;
const FIELD = "mt-1 block w-full min-w-0 rounded-md border border-white/15 bg-[#101018] px-2 py-1.5 text-base text-gray-100 focus-visible:outline-2 focus-visible:outline-amber-400 sm:text-sm";
const COUNT = new Intl.NumberFormat("en");
const PAGE_SIZE = 25;
const MIN_SAMPLE = 20;
const ROW = "gap-2 px-2.5 sm:px-3 md:grid-cols-[minmax(0,1fr)_minmax(22rem,1fr)] md:items-center md:gap-4";
const METRIC_GRID = "grid grid-cols-5 gap-x-1 text-right sm:gap-x-3";
const METRICS = [
    { label: "Pick rate", short: "Pick", value: (row: MetaRow, boards: number) => formatMetric("pick", row, boards) },
    { label: "Top 4 rate", short: "Top 4", value: (row: MetaRow, boards: number) => formatMetric("top4", row, boards) },
    { label: "Win rate", short: "Win", value: (row: MetaRow, boards: number) => formatMetric("win", row, boards) },
    { label: "Avg. place", short: "Avg.", value: (row: MetaRow, boards: number) => formatMetric("placement", row, boards) },
    { label: "Sampled boards", short: "Boards", value: (row: MetaRow) => COUNT.format(row.games), count: true },
] as const;
const EMPTY_ROWS: ReadonlyArray<MetaRow> = [];

type View = (typeof VIEWS)[number]["id"];
type Sort = (typeof SORTS)[number]["id"];
type CatalogEntry = { key?: string; name?: string; iconPath?: string };
type CatalogIndex = Map<string, CatalogEntry>;

function indexCatalog(rows?: ReadonlyArray<CatalogEntry>) {
    const index: CatalogIndex = new Map();
    for (const row of rows ?? []) {
        if (row.key) index.set(row.key.toLowerCase(), row);
    }
    return index;
}

function makeItemLookup(rows?: ReadonlyArray<CatalogEntry & { nameId?: string; isComponent?: boolean }>) {
    const exact = indexCatalog(rows);
    const aliases = new Map<string, CatalogEntry | null>();
    for (const row of rows ?? []) {
        const nameId = row.nameId?.toLowerCase();
        if (nameId) exact.set(nameId, row);
        const id = nameId ?? row.key?.toLowerCase();
        const alias = id && itemAlias(id, row.isComponent === true);
        if (alias) aliases.set(alias, aliases.has(alias) ? null : row);
    }
    return (id: string) => {
        const asset = exact.get(id);
        if (asset) return asset;
        const alias = itemAlias(id);
        return alias ? aliases.get(alias) ?? undefined : undefined;
    };
}

function compareRows(a: MetaRow, b: MetaRow, sort: Sort, ascending: boolean) {
    let comparison: number;
    switch (sort) {
        case "pick": comparison = a.games - b.games; break;
        case "top4": comparison = a.top4 * b.games - b.top4 * a.games; break;
        case "win": comparison = a.wins * b.games - b.wins * a.games; break;
        case "placement": comparison = a.placementSum * b.games - b.placementSum * a.games; break;
    }
    return (ascending ? comparison : -comparison) || (b.games - a.games) || a.id.localeCompare(b.id);
}

function metricValue(sort: Sort, row: MetaRow, boards: number) {
    switch (sort) {
        case "pick": return row.games / boards;
        case "top4": return row.top4 / row.games;
        case "win": return row.wins / row.games;
        case "placement": return row.placementSum / row.games;
    }
}

function formatMetric(sort: Sort, row: MetaRow, boards: number) {
    const value = metricValue(sort, row, boards);
    return sort === "placement" ? value.toFixed(2) : `${(100 * value).toFixed(1)}%`;
}

function Icon({ name, path, portrait = false }: { name: string; path?: string; portrait?: boolean }) {
    return <span aria-hidden="true" className={`${portrait ? "size-7 text-xs" : "size-8 text-sm"} relative inline-grid shrink-0 place-items-center overflow-hidden rounded border border-white/15 bg-[#252534] font-bold text-gray-300`}>
        {name.charAt(0)}
        {path && <img key={path} src={getImageUrl(path)} alt="" loading="lazy" className={`absolute inset-0 size-full bg-[#252534] ${portrait ? "object-cover" : "object-contain"}`} onError={event => { event.currentTarget.hidden = true; }} />}
    </span>;
}

function compTitle(row: MetaRow, champions: CatalogIndex, traits: CatalogIndex) {
    const names = (row.traitIds ?? []).map(id => traits.get(id)?.name || id);
    const separator = row.id.indexOf(":");
    if (separator >= 0) {
        const unit = row.id.slice(separator + 1);
        names.push(champions.get(unit)?.name || unit);
    }
    return names.join(" · ") || "Observed comp";
}

function LineupPortraits({ ids, champions, label }: { ids: ReadonlyArray<string>; champions: CatalogIndex; label: string }) {
    return <ul role="list" className="mt-1.5 flex flex-wrap gap-1" aria-label={label}>
        {ids.map((id, index) => {
            const asset = champions.get(id);
            const name = asset?.name || id;
            return <li key={`${id}:${index}`} title={name} className="flex">
                <Icon name={name} path={asset?.iconPath} portrait />
                <span className="sr-only">{name}</span>
            </li>;
        })}
    </ul>;
}

function RankingMetrics({ row, boards }: { row: MetaRow; boards: number }) {
    return <dl className={METRIC_GRID}>
        {METRICS.map(metric => {
            const small = "count" in metric && row.games < MIN_SAMPLE;
            return <div key={metric.label}>
                <dt className="text-[11px] text-gray-400 md:sr-only">
                    <span aria-hidden="true">{metric.short}</span>
                    <span className="sr-only">{metric.label}</span>
                </dt>
                <dd className={`text-xs font-semibold tabular-nums sm:text-sm ${small ? "text-amber-200" : "text-gray-100"}`}>
                    {metric.value(row, boards)}
                    {small && <><span aria-hidden="true">*</span><span className="sr-only"> (small sample)</span></>}
                </dd>
            </div>;
        })}
    </dl>;
}

function RankingList({ view, ranked, boards, champions, traits, getAsset }: {
    view: View;
    ranked: ReadonlyArray<MetaRow>;
    boards: number;
    champions: CatalogIndex;
    traits: CatalogIndex;
    getAsset: (id: string) => CatalogEntry | undefined;
}) {
    const [shown, setShown] = useState(PAGE_SIZE);
    return <>
        <div className="rounded-lg border border-white/10 bg-[#16161f]">
            <div aria-hidden="true" className={`${ROW} hidden border-b border-white/10 bg-white/[0.03] py-2 text-xs font-semibold text-gray-400 md:grid`}>
                <span className="pl-8">{VIEWS.find(tab => tab.id === view)?.label}</span>
                <div className={METRIC_GRID}>
                    {METRICS.map(metric => <span key={metric.label}>{"count" in metric ? metric.short : metric.label}</span>)}
                </div>
            </div>
            <ol role="list" className="divide-y divide-white/10" aria-label="Ranked sample results">
                {ranked.slice(0, shown).map((row, index) => {
                    const asset = view === "comps" ? undefined : getAsset(row.id);
                    const title = view === "comps" ? compTitle(row, champions, traits) : asset?.name || row.id;
                    const lineup = view === "comps" ? row.lineup ?? row.coreUnits : undefined;
                    return <li key={row.id} className={`${ROW} grid py-2.5 hover:bg-white/[0.03]`}>
                        <div className="flex min-w-0 items-center gap-2">
                            <span aria-hidden="true" className="w-6 shrink-0 text-center text-xs font-semibold tabular-nums text-gray-400">{index + 1}</span>
                            {view !== "comps" && <Icon name={title} path={asset?.iconPath} />}
                            <div className="min-w-0">
                                <h3 className="text-sm font-semibold wrap-anywhere">{title}</h3>
                                {!!lineup?.length && <LineupPortraits ids={lineup} champions={champions}
                                    label={row.lineup ? "Example final board" : "Core units only (older snapshot)"} />}
                            </div>
                        </div>
                        <RankingMetrics row={row} boards={boards} />
                    </li>;
                })}
            </ol>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-400">
            <p role="status">Showing {COUNT.format(Math.min(shown, ranked.length))} of {COUNT.format(ranked.length)}</p>
            {shown < ranked.length && <button type="button" onClick={() => setShown(count => count + PAGE_SIZE)}
                className="rounded-md border border-white/15 px-3 py-1.5 text-sm font-semibold text-gray-200 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-amber-300">Show more</button>}
        </div>
    </>;
}

function RankingChart({ ranked, boards, sort, titleFor }: {
    ranked: ReadonlyArray<MetaRow>;
    boards: number;
    sort: Sort;
    titleFor: (row: MetaRow) => string;
}) {
    const rows = ranked.slice(0, 10);
    const metric = SORTS.find(option => option.id === sort)?.label;
    const max = sort === "placement" ? 8 : 1;
    return <section aria-label={`${metric} chart`} className="rounded-lg border border-white/10 bg-[#16161f] p-3 sm:p-4">
        <h3 className="text-sm font-bold">{metric} · first {rows.length} results</h3>
        <p className="mt-1 text-xs text-gray-400">{sort === "placement" ? "Scale: 0–8 · lower is better." : "Scale: 0–100%."} * Fewer than {MIN_SAMPLE} boards.</p>
        <ol className="mt-3 space-y-3">
            {rows.map(row => <li key={row.id} className="min-w-0">
                <div className="mb-1 flex justify-between gap-2 text-xs sm:text-sm">
                    <span className="min-w-0 wrap-anywhere">{titleFor(row)}{row.games < MIN_SAMPLE && <span className="text-amber-300"> *</span>}</span>
                    <span className="shrink-0 font-semibold tabular-nums">{formatMetric(sort, row, boards)} <span className="font-normal text-gray-400">· {COUNT.format(row.games)} boards</span></span>
                </div>
                <div aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-white/10">
                    <div className="h-full rounded-full bg-amber-400" style={{ width: `${100 * metricValue(sort, row, boards) / max}%` }} />
                </div>
            </li>)}
        </ol>
    </section>;
}

export function VnMetaRankings({ snapshot }: { snapshot?: MetaSnapshot | null }) {
    const [view, setView] = useState<View>("comps");
    const [sort, setSort] = useState<Sort>("pick");
    const [ascending, setAscending] = useState(false);
    const [search, setSearch] = useState("");
    const [showChart, setShowChart] = useState(false);
    const shownRows = snapshot?.[view];
    const args = snapshot && shownRows?.length ? { setKey: snapshot.setKey } : "skip" as const;
    const needsChampions = view === "comps" || view === "units";
    const needsTraits = view === "comps" || view === "traits";
    const champions = useQuery(api.queries.listChampions, needsChampions ? args : "skip");
    const traits = useQuery(api.queries.getTraits, needsTraits ? args : "skip");
    const items = useQuery(api.queries.getItems, view === "items" ? args : "skip");
    const championById = useMemo(() => indexCatalog(champions), [champions]);
    const traitById = useMemo(() => indexCatalog(traits), [traits]);
    const findItem = useMemo(() => makeItemLookup(items), [items]);
    const entityCatalog = view === "traits" ? traitById : championById;
    const getAsset = view === "items" ? findItem : (id: string) => entityCatalog.get(id);
    const ranked = useMemo(() => shownRows?.length ? [...shownRows].sort((a, b) => compareRows(a, b, sort, ascending)) : EMPTY_ROWS, [shownRows, sort, ascending]);
    const term = search.trim().toLowerCase();
    const filtered = term ? ranked.filter(row => {
        if (view !== "comps") return (getAsset(row.id)?.name || row.id).toLowerCase().includes(term);
        return compTitle(row, championById, traitById).toLowerCase().includes(term) ||
            (row.lineup ?? row.coreUnits)?.some(id => (championById.get(id)?.name || id).toLowerCase().includes(term));
    }) : ranked;
    const loadingCatalog = (needsChampions && champions === undefined) || (needsTraits && traits === undefined) || (view === "items" && items === undefined);

    function handleTabKeys(event: KeyboardEvent<HTMLDivElement>) {
        const current = VIEWS.findIndex(tab => tab.id === view);
        let next: number;
        switch (event.key) {
            case "ArrowLeft": next = (current + VIEWS.length - 1) % VIEWS.length; break;
            case "ArrowRight": next = (current + 1) % VIEWS.length; break;
            case "Home": next = 0; break;
            case "End": next = VIEWS.length - 1; break;
            default: return;
        }
        event.preventDefault();
        setView(VIEWS[next].id);
        event.currentTarget.querySelectorAll<HTMLButtonElement>("[role=tab]")[next].focus();
    }

    if (!snapshot?.boards) return null;
    return <section aria-labelledby="vn-rankings-title" className="space-y-2">
        <h2 id="vn-rankings-title" className="sr-only">Sample rankings</h2>
        <div className="flex flex-wrap items-center justify-between gap-2">
            <div role="tablist" aria-label="Ranking views" onKeyDown={handleTabKeys} className="grid grid-cols-4 gap-1 rounded-lg border border-white/10 bg-[#16161f] p-1 sm:flex">
                {VIEWS.map(tab => <button key={tab.id} type="button" role="tab" id={`vn-meta-tab-${tab.id}`}
                    aria-selected={view === tab.id} aria-controls={`vn-meta-panel-${tab.id}`} tabIndex={view === tab.id ? 0 : -1} onClick={() => setView(tab.id)}
                    className="rounded-md px-2 py-2 text-sm font-bold text-gray-300 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-amber-300 aria-selected:bg-amber-400 aria-selected:text-gray-950 aria-selected:hover:bg-amber-300 aria-selected:focus-visible:outline-white sm:px-6">
                    {tab.label}
                </button>)}
            </div>
            <div role="group" aria-label="Ranking display" className="flex gap-1 rounded-lg border border-white/10 bg-[#16161f] p-1">
                {[{ label: "List", chart: false }, { label: "Chart", chart: true }].map(option => (
                    <button key={option.label} type="button" aria-pressed={showChart === option.chart} onClick={() => setShowChart(option.chart)}
                        className="rounded-md px-3 py-1.5 text-sm font-semibold text-gray-300 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-amber-300 aria-pressed:bg-amber-400/15 aria-pressed:text-amber-200">
                        {option.label}
                    </button>
                ))}
            </div>
        </div>
        {VIEWS.map(tab => <section key={tab.id} role="tabpanel" id={`vn-meta-panel-${tab.id}`} aria-labelledby={`vn-meta-tab-${tab.id}`} hidden={view !== tab.id}>
            {view === tab.id && <div className="space-y-2">
                <div className="grid grid-cols-2 items-end gap-2 sm:grid-cols-[minmax(0,1fr)_9rem_9rem]">
                    <label className="col-span-2 min-w-0 text-xs font-semibold text-gray-400 sm:col-span-1">
                        Search {tab.label.toLowerCase()}
                        <input type="search" name="rankingSearch" className={FIELD} value={search}
                            placeholder={view === "comps" ? "Comp name or unit" : "Search by name"}
                            onChange={event => setSearch(event.currentTarget.value)} />
                    </label>
                    <label className="min-w-0 text-xs font-semibold text-gray-400">
                        Sort by
                        <select name="sort" className={FIELD} value={sort} onChange={event => {
                            const selected = SORTS.find(option => option.id === event.currentTarget.value);
                            if (selected) {
                                setSort(selected.id);
                                setAscending(selected.id === "placement");
                            }
                        }}>
                            {SORTS.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
                        </select>
                    </label>
                    <label className="min-w-0 text-xs font-semibold text-gray-400">
                        Sort order
                        <select name="order" className={FIELD} value={ascending ? "asc" : "desc"} onChange={event => setAscending(event.currentTarget.value === "asc")}>
                            <option value="desc">High to low</option>
                            <option value="asc">Low to high</option>
                        </select>
                    </label>
                </div>
                {ranked.length === 0 ? <p role="status" className="rounded-lg border border-white/10 bg-[#16161f] p-3 text-sm text-gray-300">No {tab.label.toLowerCase()} could be ranked in this sample.</p>
                    : loadingCatalog ? <p role="status" className="rounded-lg border border-white/10 bg-[#16161f] p-3 text-sm text-gray-300">Loading set names and icons…</p>
                    : filtered.length === 0 ? <p role="status" className="rounded-lg border border-white/10 bg-[#16161f] p-3 text-sm text-gray-300">No {tab.label.toLowerCase()} match this search.</p>
                    : showChart ? <RankingChart ranked={filtered} boards={snapshot.boards} sort={sort}
                        titleFor={row => view === "comps" ? compTitle(row, championById, traitById) : getAsset(row.id)?.name || row.id} />
                    : <RankingList key={`${snapshot.setKey}:${snapshot.window}:${snapshot.cohort}:${view}:${sort}:${ascending}:${term}`}
                        view={view} ranked={filtered} boards={snapshot.boards} champions={championById} traits={traitById} getAsset={getAsset} />}
                <p className="text-xs leading-relaxed text-gray-400">
                    Lists contain the most frequently observed entries. Pick rate is the share of all sampled final boards with the entry. Top 4, win rate, and average place use only boards with the entry. <span className="text-amber-200">*</span> Fewer than {MIN_SAMPLE} boards.
                </p>
                {view === "comps" && <p className="text-xs leading-relaxed text-gray-400">Comps are grouped by signature traits, or by a primary trait and a key equipped unit. Portraits show an example final board from the group, not its positioning or a required lineup.
                    {snapshot.comps.some(row => !row.lineup && row.coreUnits?.length) && " This snapshot only has core units; full boards will appear after the next refresh."}
                </p>}
            </div>}
        </section>)}
    </section>;
}
