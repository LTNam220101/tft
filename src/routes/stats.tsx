import { useState } from "react";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { PLAYER_REGIONS } from "~/playerRegions";

export const Route = createFileRoute("/stats")({
    head: () => ({ meta: [
        { title: "TFT Player Stats — T-Flex-T" },
        { name: "description", content: "Review TFT match history and compare your final-board results by set and patch." },
        { name: "robots", content: "noindex" },
    ] }),
    component: StatsSearch,
});

const field = "mt-1.5 min-w-0 w-full rounded-lg border border-white/15 bg-[#101018] px-3 py-2.5 text-base text-gray-100 focus-visible:outline-2 focus-visible:outline-amber-400";

function StatsSearch() {
    const navigate = useNavigate();
    const [riotId, setRiotId] = useState("");
    const [platform, setPlatform] = useState<(typeof PLAYER_REGIONS)[number]["value"]>(PLAYER_REGIONS[0].value);
    const [error, setError] = useState("");

    return (
        <main className="mx-auto max-w-3xl px-4 py-8 text-gray-100 sm:py-12">
            <h1 className="text-3xl font-black tracking-tight sm:text-4xl">Player Stats</h1>
            <p className="mt-2 text-sm text-gray-300">Review recent TFT matches, placements, and the champions, traits and items on your final boards.</p>
            <Link to="/meta/vn" className="mt-3 inline-block rounded text-sm font-semibold text-amber-300 hover:text-amber-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300">
                Explore VN ranked meta →
            </Link>
            <form className="mt-6 rounded-2xl border border-white/10 bg-[#16161f] p-4 sm:p-5" onSubmit={event => {
                event.preventDefault();
                const parts = riotId.split("#");
                const [name, tag] = parts.map(part => part.trim());
                if (parts.length !== 2 || !name || !tag) {
                    setError("Enter your Riot ID in GameName#Tag format.");
                    return;
                }
                void navigate({ to: "/player/$name/$tag", params: { name, tag }, search: { platform } });
            }}>
                <div className="grid gap-3 sm:grid-cols-[2fr_1fr_auto] sm:items-end">
                    <label className="text-sm font-semibold text-gray-300">
                        Riot ID
                        <input className={field} name="riotId" placeholder="GameName#Tag" value={riotId} maxLength={80}
                            aria-invalid={Boolean(error)} aria-describedby={error ? "riot-id-error" : undefined} autoComplete="off"
                            onChange={event => { setRiotId(event.target.value); setError(""); }} />
                    </label>
                    <label className="text-sm font-semibold text-gray-300">
                        Server
                        <select className={field} value={platform} onChange={event => {
                            const region = PLAYER_REGIONS.find(option => option.value === event.currentTarget.value);
                            if (region) setPlatform(region.value);
                        }}>
                            {PLAYER_REGIONS.map(region => <option key={region.value} value={region.value}>{region.label}</option>)}
                        </select>
                    </label>
                    <button type="submit" className="rounded-lg bg-amber-400 px-4 py-2.5 text-sm font-bold text-gray-950 hover:bg-amber-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300">
                        View stats
                    </button>
                </div>
                {error && <p id="riot-id-error" role="alert" className="mt-3 text-sm text-red-300">{error}</p>}
            </form>
            <section aria-label="Data sources" className="mt-5 space-y-2 text-sm text-gray-400">
                <p>Match results and ranked snapshots: <a href="https://developer.riotgames.com/docs/tft" className="text-amber-200 underline">Riot Games</a>. Names and icons come from the saved catalog for each set.</p>
                <p>Stats describe the loaded sample, not the whole ladder. Match history shows final boards, not positioning or how a board changed during the match.</p>
            </section>
        </main>
    );
}
