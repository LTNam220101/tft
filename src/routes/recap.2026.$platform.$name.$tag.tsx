import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { ConvexHttpClient } from "convex/browser";
import { api } from "../../convex/_generated/api";
import type { PublicRecapResult } from "../../convex/yearRecapModel";
import { Button } from "~/ui/primitives";
import { RecapNotice, RecapSearchLink, recapHead, recapRegion, recapUrl } from "~/yearRecap/RecapFrame";
import { RecapStory } from "~/yearRecap/RecapStory";

type RecapParams = { platform: string; name: string; tag: string };
type ProgressSample = { data: PublicRecapResult; sampledAt: number };

const POLL_MS = 5000;
const POLL_TIMEOUT_MS = 10_000;
const UTC_DATE = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });
const recapClient = new ConvexHttpClient(import.meta.env.VITE_CONVEX_URL);

export const Route = createFileRoute("/recap/2026/$platform/$name/$tag")({
    loader: ({ params }) => recapRegion(params.platform)
        ? recapClient.query(api.yearRecap.get, params)
        : null,
    head: ({ params, loaderData }) => {
        const recap = loaderData?.status === "published" ? loaderData.recap : null;
        const title = recap ? `${recap.name}#${recap.tag} — TFT 2026 Recap | T-Flex-T` : "TFT 2026 Recap — T-Flex-T";
        const description = recap
            ? recap.summary.games > 0
                ? `See ${recap.name}’s TFT 2026 recap: ${recap.summary.games.toLocaleString("en")} recorded matches, ${recap.summary.wins.toLocaleString("en")} wins, final-board favorites, and more.`
                : `This published TFT 2026 recap for ${recap.name} has no readable matches in its snapshot.`
            : "Find a published Teamfight Tactics 2026 recap on T-Flex-T.";
        return recapHead(title, description, recapUrl(recap ?? params));
    },
    pendingComponent: RecapPending,
    errorComponent: RecapError,
    component: SharedRecap,
});

function RecapPending() {
    return <RecapNotice title="Opening your recap"><p role="status">Loading the published snapshot…</p></RecapNotice>;
}

function RecapError() {
    return <RecapNotice title="Could not open this recap">
        <p role="alert">The recap service did not respond. Try reloading the page.</p>
        <div className="tf-page-actions">
            <Button variant="primary" onClick={() => window.location.reload()}>Reload recap</Button>
            <RecapSearchLink />
        </div>
    </RecapNotice>;
}

function PublishedRecap({ platform, name, tag }: RecapParams) {
    const loaded = Route.useLoaderData();
    const [sample, setSample] = useState<ProgressSample | null>(null);
    const [refreshFailed, setRefreshFailed] = useState(false);
    const initialStatus = loaded?.status;
    const data = sample ? sample.data : loaded;
    useEffect(() => {
        if (initialStatus !== "generating") return;
        const controller = new AbortController();
        const client = new ConvexHttpClient(import.meta.env.VITE_CONVEX_URL, {
            fetch: (input, options) => fetch(input, {
                ...options,
                signal: AbortSignal.any([controller.signal, AbortSignal.timeout(POLL_TIMEOUT_MS)]),
            }),
        });
        let timer: number;
        async function poll() {
            try {
                const result = await client.query(api.yearRecap.get, { platform, name, tag });
                if (controller.signal.aborted) return;
                setSample({ data: result, sampledAt: Date.now() });
                setRefreshFailed(false);
                if (result?.status !== "generating") return;
            } catch {
                if (controller.signal.aborted) return;
                setRefreshFailed(true);
            }
            timer = window.setTimeout(() => { void poll(); }, POLL_MS);
        }
        timer = window.setTimeout(() => { void poll(); }, POLL_MS);
        return () => {
            window.clearTimeout(timer);
            controller.abort();
        };
    }, [initialStatus, platform, name, tag]);
    if (data?.status === "published") return <RecapStory snapshot={data.recap} />;
    if (data?.status === "generating") {
        const elapsed = sample ? Math.max(0, Math.floor((sample.sampledAt - data.startedAt) / 1000)) : null;
        return <RecapNotice title="Your recap is being generated">
            <p>We’re collecting <strong>{name}#{tag}</strong>’s 2026 matches. This page checks progress about every 5 seconds.</p>
            <dl className="recap-facts">
                <div>
                    <dt>Matches checked</dt>
                    <dd><span role="status"><span className="sr-only">Matches checked: </span>{data.checked.toLocaleString("en")}</span></dd>
                </div>
                {elapsed !== null && <div>
                    <dt>Elapsed</dt>
                    <dd>{elapsed >= 3600 && `${Math.floor(elapsed / 3600)}h `}{Math.floor(elapsed / 60) % 60}m {elapsed % 60}s</dd>
                </div>}
                {data.oldestMatchAt !== null && <div>
                    <dt>Oldest match saved</dt>
                    <dd><time dateTime={new Date(data.oldestMatchAt).toISOString()}>{UTC_DATE.format(data.oldestMatchAt)} UTC</time></dd>
                </div>}
            </dl>
            {refreshFailed && <p role="status">Could not refresh progress. Retrying…</p>}
        </RecapNotice>;
    }
    return <RecapNotice title={data?.status === "failed" ? "Recap generation stopped" : "No published recap found"}>
        {data?.status === "failed"
            ? <p>The recap for <strong>{name}#{tag}</strong> could not be generated. A site admin can retry it without losing saved matches.</p>
            : <p>There’s no published TFT 2026 recap for <strong>{name}#{tag}</strong> on {recapRegion(platform)?.label}. Check the Riot ID and server, or ask a site admin to publish it.</p>}
        <div className="tf-page-actions"><RecapSearchLink riotId={`${name}#${tag}`} platform={platform} /></div>
    </RecapNotice>;
}

function SharedRecap() {
    const params = Route.useParams();
    if (!recapRegion(params.platform)) return <RecapNotice title="Server not supported">
        <p>This recap link does not specify a supported TFT server. Choose a server in the recap lookup to try again.</p>
        <div className="tf-page-actions"><RecapSearchLink riotId={`${params.name}#${params.tag}`} /></div>
    </RecapNotice>;
    return <PublishedRecap key={JSON.stringify([params.platform, params.name, params.tag])} {...params} />;
}
