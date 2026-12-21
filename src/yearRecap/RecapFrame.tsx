import { Link } from "@tanstack/react-router";
import recapCss from "./recap.css?url";
import type { ReactNode } from "react";
import { PLAYER_REGIONS } from "~/playerRegions";
import { Page, PageHeader, Panel } from "~/ui/primitives";

const SITE_URL = "https://tflext.gnoulman.com";
export const RECAP_PATH = "/recap/2026";

export function recapUrl({ platform, name, tag }: { platform: string; name: string; tag: string }, origin = SITE_URL) {
    return `${origin}${RECAP_PATH}/${encodeURIComponent(platform)}/${encodeURIComponent(name)}/${encodeURIComponent(tag)}`;
}

export function recapRegion(platform: unknown) {
    return PLAYER_REGIONS.find(region => region.value === platform);
}

export function recapHead(title: string, description: string, url = `${SITE_URL}${RECAP_PATH}`) {
    return {
        meta: [
            { title },
            { name: "description", content: description },
            { name: "robots", content: "noindex" },
            { name: "theme-color", content: "#110f1d" },
            { property: "og:title", content: title },
            { property: "og:description", content: description },
            { property: "og:url", content: url },
            { name: "twitter:title", content: title },
            { name: "twitter:description", content: description },
        ],
        links: [{ rel: "stylesheet", href: recapCss }],
    };
}

export function RecapFrame({ children }: { children: ReactNode }) {
    return <Page className="recap-frame">{children}</Page>;
}

export function RecapNotice({ title, children }: { title: string; children: ReactNode }) {
    return <RecapFrame>
        <PageHeader eyebrow="Teamfight Tactics · 2026 Recap" title={title} />
        <Panel className="recap-notice">{children}</Panel>
    </RecapFrame>;
}

export function RecapSearchLink({ riotId, platform }: { riotId?: string; platform?: string }) {
    return <Link to={RECAP_PATH} search={{ riotId, platform }} className="tf-button">Find a recap</Link>;
}
