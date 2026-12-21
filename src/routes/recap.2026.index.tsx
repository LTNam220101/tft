import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useId, useState } from "react";
import type { FormEvent } from "react";
import { PLAYER_REGIONS } from "~/playerRegions";
import { Button, PageHeader, Panel } from "~/ui/primitives";
import { RecapFrame, recapHead, recapRegion } from "~/yearRecap/RecapFrame";

const TITLE = "TFT 2026 Recap — T-Flex-T";
const DESCRIPTION = "Find your published Teamfight Tactics 2026 recap: placement highlights, activity, and the pieces you played most.";

type RecapSearch = { riotId?: string; platform?: string };

export const Route = createFileRoute("/recap/2026/")({
    validateSearch: (search: Record<string, unknown>): RecapSearch => ({
        riotId: typeof search.riotId === "string" && search.riotId.length <= 80 ? search.riotId : undefined,
        platform: recapRegion(search.platform)?.value,
    }),
    head: () => recapHead(TITLE, DESCRIPTION),
    component: RecapLanding,
});

function RecapLookup({ riotId, platform }: RecapSearch) {
    const navigate = useNavigate();
    const errorId = useId();
    const [error, setError] = useState(false);

    function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const id = String(fields.get("riotId"));
        const parts = id.split("#");
        const [name, tag] = parts.map(part => part.trim());
        if (parts.length !== 2 || !name || !tag || /[/\\]/.test(name + tag)) {
            setError(true);
            return;
        }
        void navigate({ to: "/recap/2026/$platform/$name/$tag", params: { name, tag, platform: String(fields.get("platform")) } });
    }

    return <form className="recap-lookup" aria-labelledby="recap-lookup-title" noValidate onSubmit={submit}>
        <h2 id="recap-lookup-title">Find a published recap</h2>
        <div className="recap-lookup-fields">
            <label>Riot ID
                <input className="tf-input" name="riotId" defaultValue={riotId} required maxLength={80} autoComplete="off" placeholder="GameName#Tag"
                    aria-invalid={error} aria-describedby={error ? errorId : undefined} onChange={() => { if (error) setError(false); }} />
            </label>
            <label>Server
                <select className="tf-input" name="platform" defaultValue={platform ?? PLAYER_REGIONS[0].value}>
                    {PLAYER_REGIONS.map(region => <option key={region.value} value={region.value}>{region.label}</option>)}
                </select>
            </label>
            <Button variant="primary" type="submit">Find my recap</Button>
        </div>
        {error && <p id={errorId} role="alert" className="recap-form-error">Enter a valid Riot ID in GameName#Tag format.</p>}
    </form>;
}

function RecapLanding() {
    const { riotId, platform } = Route.useSearch();
    return <RecapFrame>
        <PageHeader eyebrow="Analyze · Teamfight Tactics" title="2026 Recap"
            description="Review your recorded placements, activity, and most-played pieces from your final boards." />
        <Panel>
            <RecapLookup key={JSON.stringify([riotId, platform])} riotId={riotId} platform={platform} />
        </Panel>
        <div className="recap-split-grid recap-landing-notes">
            <Panel>
                <h2>A snapshot, not live match history</h2>
                <p className="recap-caption">Recaps use the 2026 matches Riot made available when the snapshot was generated.</p>
            </Panel>
            <Panel>
                <h2>Nothing published yet?</h2>
                <p className="recap-caption">A site admin must generate and publish a recap before it can be found or shared.</p>
                <Link to="/cms" hash="year-recap" className="tf-button">Open recap administration <span aria-hidden="true">↗</span></Link>
            </Panel>
        </div>
    </RecapFrame>;
}
