import { Link, createFileRoute } from "@tanstack/react-router";
import { PlayerLookup } from "~/PlayerLookup";
import { Page, PageHeader, Panel } from "~/ui/primitives";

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
        <Page className="space-y-5">
            <PageHeader eyebrow="Analyze · Match history" title="Player Stats"
                description="Find a Riot ID to review placements, recent matches and final boards." />
            <Panel aria-label="Find a TFT player"><PlayerLookup /></Panel>
            <section aria-label="Statistics sections" className="grid gap-3 sm:grid-cols-2">
                <article className="tf-panel">
                    <h2 className="font-semibold">Profile &amp; match history</h2>
                    <p className="mt-2 text-sm leading-relaxed text-gray-400">Browse the loaded sample by set or queue, see placement and ranked stats, then open a match to inspect its final boards and equipped items.</p>
                </article>
                <Link to="/meta/vn" className="tf-panel group hover:border-amber-400/50">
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
        </Page>
    );
}
