import { useState } from "react";
import { ClientOnly, createFileRoute } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { MetaCohort, MetaSnapshot, MetaWindow } from "../../convex/vnMetaModel";
import { CmsGoogleAuth } from "~/cmsGoogleAuth";
import { setLabel } from "~/playerStats";
import { StatsSectionNav } from "~/StatsSectionNav";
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
    { value: "emerald-plus", label: "Emerald+" },
] as const satisfies ReadonlyArray<{ value: MetaCohort; label: string }>;
const DATE = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });
const COUNT = new Intl.NumberFormat("en");
const PANEL = "rounded-xl border border-white/10 bg-[#16161f] p-4 sm:p-5";
const SELECT = "mt-1 block w-full min-w-0 rounded-md border border-white/15 bg-[#101018] px-2 py-1.5 text-base text-gray-100 focus-visible:outline-2 focus-visible:outline-amber-400 sm:text-sm";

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
        <main className="mx-auto max-w-6xl space-y-4 px-3 py-5 text-gray-100 sm:px-5 sm:py-7">
            <StatsSectionNav active="meta" />
            <header className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                <h1 className="text-2xl font-black tracking-tight sm:text-3xl">Vietnam TFT Meta</h1>
                <p className="text-xs font-semibold text-amber-300">VN2 · Ranked Standard</p>
                <p className="basis-full text-sm text-gray-400">Final boards from sampled Vietnamese ranked lobbies in the current set.</p>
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

function SampleFilters({ window, cohort, setWindow, setCohort, snapshot }: {
    window: MetaWindow;
    cohort: MetaCohort;
    setWindow: (window: MetaWindow) => void;
    setCohort: (cohort: MetaCohort) => void;
    snapshot?: MetaSnapshot | null;
}) {
    return (
        <section aria-label="Sample filters and coverage" className="rounded-lg border border-white/10 bg-[#16161f]">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-3 px-3 py-2.5 sm:gap-x-8">
                <div className="grid w-full grid-cols-2 gap-2 sm:w-auto sm:grid-cols-[9.5rem_11rem]">
                    <label className="min-w-0 text-xs font-semibold text-gray-400">
                        Date range
                        <select name="window" className={SELECT} value={window} onChange={event => {
                            const selected = WINDOWS.find(option => option.value === event.currentTarget.value);
                            if (selected) setWindow(selected.value);
                        }}>
                            {WINDOWS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                        </select>
                    </label>
                    <label className="min-w-0 text-xs font-semibold text-gray-400">
                        Sample cohort
                        <select name="cohort" className={SELECT} value={cohort} onChange={event => {
                            const selected = COHORTS.find(option => option.value === event.currentTarget.value);
                            if (selected) setCohort(selected.value);
                        }}>
                            {COHORTS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                        </select>
                    </label>
                </div>
                {snapshot && <div className="min-w-0">
                    <h2 className="text-xs font-semibold text-gray-400">{setLabel(snapshot.setKey)} · Sample coverage</h2>
                    <p className="mt-1 text-sm font-semibold tabular-nums text-gray-100">
                        {COUNT.format(snapshot.matches)} matches <span className="px-0.5 text-gray-500">·</span> {COUNT.format(snapshot.boards)} boards
                    </p>
                </div>}
            </div>
            {snapshot && <SampleCoverage snapshot={snapshot} />}
        </section>
    );
}

function ObservedTime({ value }: { value: number }) {
    return <time dateTime={new Date(value).toISOString()}>{DATE.format(value)}</time>;
}

function SampleCoverage({ snapshot }: { snapshot: MetaSnapshot }) {
    const { matches, oldestGameAt, newestGameAt, generatedAt } = snapshot;
    return (
        <div className="space-y-1 border-t border-white/10 px-3 py-2 text-xs leading-relaxed text-gray-400">
            <dl className="flex flex-wrap gap-x-5 gap-y-1">
                <div>
                    <dt className="inline">Observed matches:</dt>{" "}
                    <dd className="inline text-gray-200">
                        {oldestGameAt === null || newestGameAt === null ? "None" : oldestGameAt === newestGameAt
                            ? <ObservedTime value={oldestGameAt} />
                            : <><ObservedTime value={oldestGameAt} /> <span className="text-gray-400">to</span> <ObservedTime value={newestGameAt} /></>}
                    </dd>
                </div>
                <div>
                    <dt className="inline">Updated (UTC+7):</dt>{" "}
                    <dd className="inline text-gray-200"><ObservedTime value={generatedAt} /></dd>
                </div>
            </dl>
            {matches > 0 && matches < 20 && <p role="status" className="text-amber-200">
                <strong>Small sample:</strong> Fewer than 20 matches. A handful of boards can shift these rankings; try a wider date range or cohort.
            </p>}
        </div>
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
                    <SampleFilters window={window} cohort={cohort} setWindow={setWindow} setCohort={setCohort} snapshot={result?.snapshot} />
                    {result === undefined ? <Loading>Loading ranked sample…</Loading>
                        : !result?.snapshot ? <Notice title="No sample collected yet" detail="There is no saved sample for this date range and cohort in the current set." />
                        : result.snapshot.boards === 0 && <Notice title="No sampled boards in this selection" detail="Try a wider date range or a different cohort." />}
                    <VnMetaRankings snapshot={result?.snapshot} />
                </>
            )}
        </>
    );
}
