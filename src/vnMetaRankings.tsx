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
const SELECT = "mt-1 block w-full rounded-lg border border-white/15 bg-[#16161f] px-2.5 py-2 text-base text-gray-100 focus-visible:outline-2 focus-visible:outline-amber-400";
const COUNT = new Intl.NumberFormat("en");
const PAGE_SIZE = 25;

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

function percent(count: number, total: number) {
    return `${(100 * count / total).toFixed(1)}%`;
}

function Icon({ name, path, small = false }: { name: string; path?: string; small?: boolean }) {
    return <span aria-hidden="true" className={`${small ? "size-5 text-[10px]" : "size-9 text-sm"} relative inline-grid shrink-0 place-items-center overflow-hidden rounded-md border border-white/15 bg-[#252534] font-bold text-gray-300`}>
        {name.charAt(0)}
        {path && <img key={path} src={getImageUrl(path)} alt="" loading="lazy" className="absolute inset-0 size-full bg-[#252534] object-contain" onError={event => { event.currentTarget.hidden = true; }} />}
    </span>;
}

function CatalogChips({ label, ids, catalog }: { label: string; ids: ReadonlyArray<string>; catalog: CatalogIndex }) {
    return <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <span className="text-xs font-semibold text-gray-400">{label}</span>
        <ul className="flex flex-wrap gap-1" aria-label={label}>
            {ids.map(id => {
                const asset = catalog.get(id);
                const name = asset?.name || id;
                return <li key={id} title={id} className="flex min-w-0 items-center gap-1 rounded-md bg-white/5 p-0.5 pr-1.5 text-xs text-gray-200">
                    <Icon name={name} path={asset?.iconPath} small /><span className="wrap-anywhere">{name}</span>
                </li>;
            })}
        </ul>
    </div>;
}

function CompRow({ row, champions, traits }: { row: MetaRow; champions: CatalogIndex; traits: CatalogIndex }) {
    const traitIds = row.traitIds ?? [];
    const coreUnits = row.coreUnits ?? [];
    const carryIndex = row.id.indexOf(":");
    const carry = carryIndex < 0 ? undefined : row.id.slice(carryIndex + 1);
    const traitNames = traitIds.map(id => traits.get(id)?.name || id);
    if (carry) traitNames.push(champions.get(carry)?.name || carry);
    return <div className="min-w-0">
        <h3 className="font-semibold wrap-anywhere">{traitNames.join(" · ") || "Observed comp"}</h3>
        {coreUnits.length > 0 && <CatalogChips label="Suggested core" ids={coreUnits} catalog={champions} />}
        {traitIds.length > 0 && <CatalogChips label="Signature traits" ids={traitIds} catalog={traits} />}
    </div>;
}

function EntityRow({ id, asset }: { id: string; asset?: CatalogEntry }) {
    const name = asset?.name || id;
    return <div className="flex min-w-0 items-center gap-2" title={id}>
        <Icon name={name} path={asset?.iconPath} />
        <h3 className="font-semibold wrap-anywhere">{name}</h3>
    </div>;
}

function Metric({ label, value }: { label: string; value: string }) {
    return <div>
        <dt className="text-gray-400">{label}</dt>
        <dd className="mt-0.5 text-sm font-semibold tabular-nums text-gray-100">{value}</dd>
    </div>;
}

function RankingList({ view, ranked, boards, champions, traits, findItem }: {
    view: View;
    ranked: ReadonlyArray<MetaRow>;
    boards: number;
    champions: CatalogIndex;
    traits: CatalogIndex;
    findItem: (id: string) => CatalogEntry | undefined;
}) {
    const [shown, setShown] = useState(PAGE_SIZE);
    const catalog = view === "traits" ? traits : champions;
    return <>
        <ol className="space-y-2" aria-label="Ranked sample results">
            {ranked.slice(0, shown).map((row, index) => (
                <li key={row.id} className="grid gap-3 rounded-xl border border-white/10 bg-[#16161f] p-3 sm:px-4 md:grid-cols-[minmax(0,1fr)_minmax(22rem,1fr)] md:items-center">
                    <div className="flex min-w-0 items-start gap-2.5">
                        <span className="min-w-8 self-start rounded-md bg-white/5 px-1.5 py-1 text-center text-xs font-bold tabular-nums text-amber-200"><span className="sr-only">Rank </span>#{index + 1}</span>
                        {view === "comps" ? <CompRow row={row} champions={champions} traits={traits} /> : <EntityRow id={row.id} asset={view === "items" ? findItem(row.id) : catalog.get(row.id)} />}
                    </div>
                    <dl className="grid grid-cols-3 gap-x-3 gap-y-2 border-t border-white/10 pt-3 text-xs sm:grid-cols-5 md:border-t-0 md:pt-0">
                        <Metric label="Pick rate" value={percent(row.games, boards)} />
                        <Metric label="Top 4 rate" value={percent(row.top4, row.games)} />
                        <Metric label="Win rate" value={percent(row.wins, row.games)} />
                        <Metric label="Avg. place" value={(row.placementSum / row.games).toFixed(2)} />
                        <div>
                            <dt className="text-gray-400">Sampled boards</dt>
                            <dd className="mt-0.5 text-sm font-semibold tabular-nums">{COUNT.format(row.games)}</dd>
                            {row.games < 20 && <dd className="text-amber-200">Small sample</dd>}
                        </div>
                    </dl>
                </li>
            ))}
        </ol>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-gray-400">
            <p>Showing {COUNT.format(Math.min(shown, ranked.length))} of {COUNT.format(ranked.length)}</p>
            {shown < ranked.length && <button type="button" onClick={() => setShown(count => count + PAGE_SIZE)}
                className="rounded-lg border border-white/15 px-3 py-2 text-sm font-semibold text-gray-200 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-amber-300">Show more</button>}
        </div>
    </>;
}

export function VnMetaRankings({ snapshot }: { snapshot?: MetaSnapshot | null }) {
    const [view, setView] = useState<View>("comps");
    const [sort, setSort] = useState<Sort>("pick");
    const [ascending, setAscending] = useState(false);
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
    const ranked = useMemo(() => shownRows?.length ? [...shownRows].sort((a, b) => compareRows(a, b, sort, ascending)) : [], [shownRows, sort, ascending]);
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
    return <section aria-labelledby="vn-rankings-title" className="space-y-3">
        <h2 id="vn-rankings-title" className="text-xl font-bold">Sample rankings</h2>
        <div className="flex flex-wrap items-end justify-between gap-3">
            <div role="tablist" aria-label="Ranking views" onKeyDown={handleTabKeys} className="flex flex-wrap gap-1 rounded-lg bg-[#16161f] p-1">
                {VIEWS.map(tab => <button key={tab.id} type="button" role="tab" id={`vn-meta-tab-${tab.id}`}
                    aria-selected={view === tab.id} aria-controls={`vn-meta-panel-${tab.id}`} tabIndex={view === tab.id ? 0 : -1} onClick={() => setView(tab.id)}
                    className="rounded-md px-2.5 py-2 text-sm font-semibold text-gray-300 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-amber-300 aria-selected:bg-amber-400 aria-selected:text-gray-950 aria-selected:focus-visible:outline-white sm:px-3">
                    {tab.label}
                </button>)}
            </div>
            <div className="flex flex-wrap items-end gap-2">
                <label className="text-xs font-semibold text-gray-300">
                    Sort by
                    <select name="sort" className={SELECT} value={sort} onChange={event => {
                        const selected = SORTS.find(option => option.id === event.currentTarget.value);
                        if (selected) {
                            setSort(selected.id);
                            setAscending(selected.id === "placement");
                        }
                    }}>
                        {SORTS.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
                    </select>
                </label>
                <label className="text-xs font-semibold text-gray-300">
                    Sort order
                    <select name="order" className={SELECT} value={ascending ? "asc" : "desc"} onChange={event => setAscending(event.currentTarget.value === "asc")}>
                        <option value="desc">High to low</option>
                        <option value="asc">Low to high</option>
                    </select>
                </label>
            </div>
        </div>
        <p className="text-xs leading-relaxed text-gray-400">Lists show the most frequently observed entries. Pick rate is the share of sampled final boards containing the entry. Top 4, win rate, and average place are calculated only over boards with that entry. Rankings based on fewer than 20 boards are marked as small samples.</p>
        {VIEWS.map(tab => <section key={tab.id} role="tabpanel" id={`vn-meta-panel-${tab.id}`} aria-labelledby={`vn-meta-tab-${tab.id}`} tabIndex={0} hidden={view !== tab.id}
            className="rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300">
            {view === tab.id && (
                ranked.length === 0 ? <p role="status" className="rounded-xl border border-white/10 bg-[#16161f] p-4 text-sm text-gray-300">No {tab.label.toLowerCase()} could be ranked in this sample.</p>
                    : loadingCatalog ? <p role="status" className="rounded-xl border border-white/10 bg-[#16161f] p-4 text-sm text-gray-300">Loading set names and icons…</p>
                    : <>
                        {view === "comps" && <p className="mb-3 text-xs leading-relaxed text-gray-400">Comps are grouped by signature traits, or by a primary trait and a key equipped unit. Some boards don’t fit either pattern. Suggested cores show recurring units from sampled final boards, not complete lineups or positioning.</p>}
                        <RankingList key={`${snapshot.setKey}:${snapshot.window}:${snapshot.cohort}:${view}:${sort}:${ascending}`} view={view} ranked={ranked} boards={snapshot.boards}
                            champions={championById} traits={traitById} findItem={findItem} />
                    </>
            )}
        </section>)}
    </section>;
}
