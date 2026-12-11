import { useState } from "react";
import { ClientOnly, Link, createFileRoute } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { MetaCohort, MetaSnapshot, MetaWindow } from "../../convex/vnMetaModel";
import { CmsGoogleAuth } from "~/cmsGoogleAuth";
import { setLabel } from "~/playerStats";
import { VnMetaRankings } from "~/vnMetaRankings";

export const Route = createFileRoute("/meta/vn")({
    head: () => ({ meta: [
        { title: "Vietnam TFT Meta — T-Flex-T" },
        { name: "description", content: "Explore sampled compositions, champions, traits, and items from ranked TFT matches in Vietnam." },
        { name: "robots", content: "noindex" },
    ] }),
    component: VnMetaPage,
});

const WINDOWS = [
    { value: "24h", label: "Last 24 hours" },
    { value: "7d", label: "Last 7 days" },
] as const satisfies ReadonlyArray<{ value: MetaWindow; label: string }>;
const COHORTS = [
    { value: "all", label: "All sampled ranks" },
    { value: "iron-silver", label: "Iron–Silver" },
    { value: "gold-platinum", label: "Gold–Platinum" },
    { value: "emerald-plus", label: "Emerald and above" },
] as const satisfies ReadonlyArray<{ value: MetaCohort; label: string }>;
const DATE = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });
const COUNT = new Intl.NumberFormat("en");
const PANEL = "rounded-xl border border-white/10 bg-[#16161f] p-4 sm:p-5";
const SELECT = "mt-1.5 block min-w-0 w-full rounded-lg border border-white/15 bg-[#101018] px-3 py-2.5 text-base text-gray-100 focus-visible:outline-2 focus-visible:outline-amber-400";

function Loading({ children }: { children: string }) {
    return <p role="status" className={`${PANEL} text-sm text-gray-300`}>{children}</p>;
}

function Notice({ title, detail }: { title: string; detail: string }) {
    return <section aria-live="polite" className={PANEL}>
        <h2 className="font-semibold">{title}</h2>
        <p className="mt-1 text-sm text-gray-400">{detail}</p>
    </section>;
}

function VnMetaPage() {
    return (
        <main className="mx-auto max-w-6xl space-y-5 px-4 py-8 text-gray-100 sm:space-y-6 sm:py-10">
            <Link to="/stats" className="inline-block rounded text-sm font-semibold text-amber-300 hover:text-amber-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300">← Player Stats</Link>
            <header>
                <p className="text-xs font-bold uppercase tracking-widest text-amber-400">VN2 · Ranked Standard</p>
                <h1 className="mt-1 text-3xl font-black tracking-tight sm:text-4xl">Vietnam TFT Meta</h1>
                <p className="mt-2 max-w-2xl text-sm text-gray-300">Explore what players fielded on their final boards in sampled Vietnamese ranked lobbies for the current set.</p>
            </header>
            <ClientOnly fallback={<Loading>Checking dashboard availability…</Loading>}>
                <VnMetaAccess />
            </ClientOnly>
            <footer aria-label="Sampling methodology" className="space-y-2 border-t border-white/10 pt-4 text-xs leading-relaxed text-gray-400">
                <p><strong className="text-gray-300">How to read this sample:</strong> A lobby enters a rank cohort when it is found through a ranked player in that cohort. All eight final boards are included, even if other players are at different ranks. A lobby can appear in more than one cohort and is counted only once in All sampled ranks. This is a sample, not a census of the Vietnam ladder.</p>
                <p>Each rolling window uses match time for the current set and ends at the last update shown. Match data doesn’t reliably identify the patch, so a window can span balance changes. Times are shown in Vietnam time (UTC+7).</p>
                <p>Sources: <a href="https://developer.riotgames.com/docs/tft" className="underline hover:text-gray-200">Riot Games</a> for ranked matches; <a href="https://www.communitydragon.org/" className="underline hover:text-gray-200">CommunityDragon</a> for set names and icons.</p>
            </footer>
        </main>
    );
}

function VnMetaAccess() {
    const mode = useQuery(api.vnMeta.status, {});
    if (mode === undefined) return <Loading>Checking dashboard availability…</Loading>;
    if (mode === "off") return <Notice title="Vietnam meta is disabled" detail="Ranked samples are not available on this deployment." />;
    if (mode === "private") return (
        <CmsGoogleAuth returnTo="/meta/vn" description="Sign in with an authorized Google account to view this private ranked sample.">
            {signOut => <VnMetaSample signOut={signOut} />}
        </CmsGoogleAuth>
    );
    return <VnMetaSample />;
}

function SampleFilters({ window, cohort, setWindow, setCohort }: {
    window: MetaWindow;
    cohort: MetaCohort;
    setWindow: (window: MetaWindow) => void;
    setCohort: (cohort: MetaCohort) => void;
}) {
    return (
        <section aria-label="Sample filters" className={`${PANEL} grid gap-3 sm:grid-cols-2`}>
            <label className="text-sm font-semibold text-gray-300">
                Date range
                <select name="window" className={SELECT} value={window} onChange={event => {
                    const selected = WINDOWS.find(option => option.value === event.currentTarget.value);
                    if (selected) setWindow(selected.value);
                }}>
                    {WINDOWS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
            </label>
            <label className="text-sm font-semibold text-gray-300">
                Sample cohort
                <select name="cohort" className={SELECT} value={cohort} onChange={event => {
                    const selected = COHORTS.find(option => option.value === event.currentTarget.value);
                    if (selected) setCohort(selected.value);
                }}>
                    {COHORTS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
            </label>
        </section>
    );
}

function ObservedTime({ value }: { value: number }) {
    return <time dateTime={new Date(value).toISOString()}>{DATE.format(value)}</time>;
}

function SampleOverview({ snapshot }: { snapshot: MetaSnapshot }) {
    const { setKey, matches, boards, oldestGameAt, newestGameAt, generatedAt } = snapshot;
    return (
        <section aria-labelledby="vn-sample-title" className={PANEL}>
            <h2 id="vn-sample-title" className="mb-3 font-semibold">{setLabel(setKey)} · Sample coverage</h2>
            <dl className="grid grid-cols-2 gap-4 lg:grid-cols-[1fr_1fr_2fr_1.5fr]">
                <div>
                    <dt className="text-xs text-gray-400">Sampled matches</dt>
                    <dd className="text-xl font-bold tabular-nums">{COUNT.format(matches)}</dd>
                </div>
                <div>
                    <dt className="text-xs text-gray-400">Sampled boards</dt>
                    <dd className="text-xl font-bold tabular-nums">{COUNT.format(boards)}</dd>
                </div>
                <div className="col-span-2 lg:col-span-1">
                    <dt className="text-xs text-gray-400">Observed match range</dt>
                    <dd className="mt-1 text-sm text-gray-200">
                        {oldestGameAt === null || newestGameAt === null ? "No matches observed" : oldestGameAt === newestGameAt
                            ? <ObservedTime value={oldestGameAt} />
                            : <><ObservedTime value={oldestGameAt} /> <span className="text-gray-400">to</span> <ObservedTime value={newestGameAt} /></>}
                    </dd>
                </div>
                <div className="col-span-2 lg:col-span-1">
                    <dt className="text-xs text-gray-400">Last updated (UTC+7)</dt>
                    <dd className="mt-1 text-sm text-gray-200"><ObservedTime value={generatedAt} /></dd>
                </div>
            </dl>
            {matches > 0 && matches < 20 && <p role="status" className="mt-4 rounded-lg border border-amber-400/25 bg-amber-400/10 px-3 py-2 text-sm text-amber-100">
                <strong>Small sample:</strong> Fewer than 20 sampled matches. A handful of boards can shift these rankings; try a wider date range or cohort.
            </p>}
        </section>
    );
}

function VnMetaSample({ signOut }: { signOut?: () => void }) {
    const [window, setWindow] = useState<MetaWindow>("7d");
    const [cohort, setCohort] = useState<MetaCohort>("all");
    const result = useQuery(api.vnMeta.get, { window, cohort });
    return (
        <>
            {signOut && <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <p className="font-semibold text-gray-300">Private dashboard</p>
                <button type="button" onClick={signOut} className="rounded-lg border border-white/15 px-3 py-1.5 text-gray-300 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-amber-300">Sign out</button>
            </div>}
            {result?.access === "denied" ? (
                <Notice title="You don’t have access" detail="This account is not authorized to view the Vietnam meta sample. Sign out and try an authorized account." />
            ) : (
                <>
                    <SampleFilters window={window} cohort={cohort} setWindow={setWindow} setCohort={setCohort} />
                    {result === undefined ? <Loading>Loading ranked sample…</Loading> : result?.snapshot ? (
                        <>
                            <SampleOverview snapshot={result.snapshot} />
                            {result.snapshot.boards === 0 && <Notice title="No sampled boards in this selection" detail="Try a wider date range or a different cohort." />}
                        </>
                    ) : <Notice title="No sample collected yet" detail="There is no saved sample for this date range and cohort in the current set." />}
                    <VnMetaRankings snapshot={result?.snapshot} />
                </>
            )}
        </>
    );
}
