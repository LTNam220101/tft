import { Link, createFileRoute } from "@tanstack/react-router";
import { PlayerLookup } from "~/PlayerLookup";
import { StatsSectionNav } from "~/StatsSectionNav";

export const Route = createFileRoute("/stats")({
    head: () => ({ meta: [
        { title: "TFT Player Stats — T-Flex-T" },
        { name: "description", content: "Review TFT match history and compare your final-board results by set and patch." },
        { name: "robots", content: "noindex" },
    ] }),
    component: StatsSearch,
});

function StatsSearch() {
    return (
        <main className="mx-auto max-w-6xl space-y-6 px-4 py-5 text-gray-100 sm:space-y-8 sm:py-7">
            <StatsSectionNav active="players" />
            <section aria-labelledby="player-search-title" className="rounded-2xl border border-white/10 bg-linear-to-b from-[#1d1d2b] to-[#101018] px-4 py-9 text-center sm:px-8 sm:py-14">
                <p className="text-xs font-semibold uppercase tracking-widest text-amber-300">TFT match history</p>
                <h1 id="player-search-title" className="mt-2 text-3xl font-black tracking-tight sm:text-4xl">Player Stats</h1>
                <p className="mx-auto mt-2 max-w-lg text-sm leading-relaxed text-gray-300">Find a Riot ID to review placements, recent matches and final boards.</p>
                <div className="mt-6 flex justify-center text-left sm:mt-7">
                    <PlayerLookup />
                </div>
            </section>
            <section aria-label="Statistics sections" className="grid gap-3 sm:grid-cols-2">
                <article className="rounded-xl border border-white/10 bg-[#15151f] p-4 sm:p-5">
                    <h2 className="font-semibold">Profile &amp; match history</h2>
                    <p className="mt-2 text-sm leading-relaxed text-gray-400">Browse the loaded sample by set or queue, see placement and ranked stats, then open a match to inspect its final boards and equipped items.</p>
                </article>
                <Link to="/meta/vn" className="group rounded-xl border border-white/10 bg-[#15151f] p-4 hover:border-amber-400/50 focus-visible:outline-2 focus-visible:outline-amber-300 sm:p-5">
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                        <h2 className="font-semibold text-amber-200 group-hover:text-amber-300">Vietnam Ranked Meta</h2>
                        <span className="text-sm font-semibold text-amber-300" aria-hidden="true">Explore →</span>
                    </div>
                    <p className="mt-2 text-sm leading-relaxed text-gray-400">Compare observed comps, units, traits and items from a sample of ranked VN lobbies.</p>
                </Link>
            </section>
            <footer className="border-t border-white/10 pt-3 text-xs leading-relaxed text-gray-400">
                Match results and ranks from <a href="https://developer.riotgames.com/docs/tft" className="underline hover:text-gray-200">Riot Games</a>. Samples are not lifetime records; match history shows final boards, not a replay timeline.
            </footer>
        </main>
    );
}
