import { useState } from "react";
import { ClientOnly, createFileRoute } from "@tanstack/react-router";
import { useAction, useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { RankHistoryChart } from "~/RankHistoryChart";
import { StatsSectionNav } from "~/StatsSectionNav";
import { CmsGoogleAuth } from "~/cmsGoogleAuth";
import { PLAYER_REGIONS } from "~/playerRegions";

export const Route = createFileRoute("/stats_/rank-history")({
    head: () => ({ meta: [
        { title: "TFT Rank & LP History — T-Flex-T" },
        { name: "robots", content: "noindex" },
    ] }),
    component: RankHistoryPage,
});

const PANEL = "space-y-3 rounded-xl border border-white/10 bg-[#16161f] p-3 sm:p-4";
const FIELD = "mt-1 block w-full min-w-0 rounded-lg border border-white/15 bg-[#101018] px-3 py-2 text-base text-gray-100 focus-visible:outline-2 focus-visible:outline-amber-400";
const BUTTON = "rounded-lg border border-white/15 px-3 py-2 text-sm font-semibold hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-amber-400 disabled:opacity-50";
const observed = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });

function message(cause: unknown, fallback: string) {
    return cause instanceof ConvexError && typeof cause.data === "string" ? cause.data : fallback;
}

function RankHistoryPage() {
    return <main className="mx-auto max-w-6xl space-y-4 px-3 py-5 text-gray-100 sm:px-5 sm:py-7">
        <StatsSectionNav active="rank" />
        <header>
            <h1 className="text-3xl font-black tracking-tight">Rank &amp; LP History</h1>
            <p className="mt-1 text-sm text-gray-300">Track ranked TFT standings over time. Only authorized accounts can see this dashboard.</p>
        </header>
        <ClientOnly fallback={<p role="status" className="text-sm text-gray-300">Checking dashboard access…</p>}>
            <CmsGoogleAuth returnTo="/stats/rank-history" description="Sign in with an authorized Google account to track TFT rank and LP.">
                {signOut => <RankTracker signOut={signOut} />}
            </CmsGoogleAuth>
        </ClientOnly>
        <footer className="border-t border-white/10 pt-3 text-xs leading-relaxed text-gray-400">
            Source: <a className="underline hover:text-gray-200" href="https://developer.riotgames.com/api-details/tft-league-v1">Riot TFT League API</a>. History starts when tracking is enabled. Observations are not per-match LP changes.
        </footer>
    </main>;
}

function RankTracker({ signOut }: { signOut: () => void }) {
    const result = useQuery(api.rankHistory.list, {});
    const track = useAction(api.rankHistory.track);
    const setTracking = useMutation(api.rankHistory.setTracking);
    const [selectedId, setSelectedId] = useState<Id<"tftRankTrackedPlayers">>();
    const [riotId, setRiotId] = useState("");
    const [platform, setPlatform] = useState<string>(PLAYER_REGIONS[0].value);
    const [days, setDays] = useState<7 | 30>(7);
    const [pending, setPending] = useState(false);
    const [error, setError] = useState("");
    const players = result?.access === "ok" ? result.players : undefined;
    const player = players?.find(entry => entry.id === selectedId) ?? players?.at(0);
    const history = useQuery(api.rankHistory.get, player ? { id: player.id, days } : "skip");

    async function startTracking() {
        const parts = riotId.split("#");
        const [gameName, tagLine] = parts.map(part => part.trim());
        if (parts.length !== 2 || !gameName || !tagLine) {
            setError("Enter a Riot ID in GameName#Tag format.");
            return;
        }
        setPending(true);
        setError("");
        try {
            setSelectedId(await track({ gameName, tagLine, platform }));
            setRiotId("");
        } catch (cause) {
            setError(message(cause, "Could not start rank tracking. Try again."));
        } finally {
            setPending(false);
        }
    }

    async function toggleTracking(id: Id<"tftRankTrackedPlayers">, active: boolean) {
        setPending(true);
        setError("");
        try {
            await setTracking({ id, active });
        } catch (cause) {
            setError(message(cause, "Could not update rank tracking. Try again."));
        } finally {
            setPending(false);
        }
    }

    return <>
        <div className="flex items-center justify-between gap-3 text-sm">
            <p className="font-semibold text-gray-300">Private dashboard</p>
            <button type="button" className={BUTTON} onClick={signOut}>Sign out</button>
        </div>
        {result === undefined ? <p role="status" className="text-sm text-gray-300">Loading tracked profiles…</p>
            : !players ? <p role="alert" className="text-sm text-red-300">This account does not have CMS access.</p>
            : <>
                <form aria-label="Start rank tracking" className={PANEL} onSubmit={event => { event.preventDefault(); if (!pending) void startTracking(); }}>
                    <h2 className="font-bold">Track a Riot ID</h2>
                    <div className="grid gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto] sm:items-end">
                        <label className="min-w-0 text-sm text-gray-300">Riot ID
                            <input name="riotId" autoComplete="off" value={riotId} maxLength={80} placeholder="GameName#Tag" className={FIELD}
                                onChange={event => setRiotId(event.currentTarget.value)} />
                        </label>
                        <label className="min-w-0 text-sm text-gray-300">Server
                            <select className={FIELD} value={platform} onChange={event => setPlatform(event.currentTarget.value)}>
                                {PLAYER_REGIONS.map(region => <option key={region.value} value={region.value}>{region.label}</option>)}
                            </select>
                        </label>
                        <button type="submit" disabled={pending} className="rounded-lg bg-amber-400 px-4 py-2.5 text-sm font-bold text-gray-950 hover:bg-amber-300 disabled:opacity-50">Start tracking</button>
                    </div>
                    <p className="text-xs text-gray-400">Records the current standing, then checks hourly while tracking is active. Tracked profiles are shared with authorized CMS users.</p>
                </form>
                {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
                {player ? <section aria-label="Tracked rank history" className={PANEL}>
                    <div className="flex flex-wrap items-end gap-2">
                        <label className="min-w-0 flex-1 basis-40 text-sm text-gray-300">Tracked profile
                            <select className={FIELD} value={player.id} onChange={event => {
                                const id = event.currentTarget.value;
                                setSelectedId(players.find(entry => entry.id === id)?.id);
                            }}>
                                {players.map(entry => <option key={entry.id} value={entry.id}>{entry.name}#{entry.tag} · {entry.platform.toUpperCase()}{entry.active ? "" : " · Paused"}</option>)}
                            </select>
                        </label>
                        <label className="text-sm text-gray-300">Time range
                            <select className={FIELD} value={days} onChange={event => setDays(event.currentTarget.value === "30" ? 30 : 7)}>
                                <option value={7}>Last 7 days</option>
                                <option value={30}>Last 30 days</option>
                            </select>
                        </label>
                        <button type="button" className={BUTTON} disabled={pending} onClick={() => { void toggleTracking(player.id, !player.active); }}>
                            {player.active ? "Pause tracking" : "Resume tracking"}
                        </button>
                    </div>
                    <p className="text-xs text-gray-400">
                        {player.active ? "Tracking active" : "Tracking paused"} · {player.lastCheckedAt === null ? "Not checked yet" : `Last observation: ${observed.format(player.lastCheckedAt)} UTC`}
                    </p>
                    {history === undefined ? <p role="status" className="text-sm text-gray-300">Loading rank observations…</p>
                        : history.access === "denied" ? <p role="alert" className="text-sm text-red-300">Rank history unavailable for this profile.</p>
                        : <RankHistoryChart points={history.points} />}
                </section> : <p className="text-sm text-gray-400">No profiles are tracked yet.</p>}
            </>}
    </>;
}
