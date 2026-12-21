import { useCallback, useState } from "react";
import { recapIconCandidates } from "./recapAssets";
import type { RecapIconAsset } from "./recapAssets";
import { catalogLabel } from "~/playerStats";

type RecapIconProps = RecapIconAsset & { name?: string };

type IconViewProps = Pick<RecapIconProps, "id" | "name" | "kind"> & { candidates: ReadonlyArray<string> };

function initials(id: string, name?: string) {
    const words = catalogLabel(id, name).match(/[\p{L}\p{N}]+/gu);
    if (!words?.length) return "?";
    return (words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2)).toUpperCase();
}

function RecapIconView({ id, name, kind, candidates }: IconViewProps) {
    const [{ index, loaded }, setAttempt] = useState({ index: 0, loaded: false });
    const src = candidates[index];

    const finish = useCallback((success: boolean) => {
        setAttempt(attempt => {
            if (attempt.index !== index || attempt.loaded) return attempt;
            return success ? { index, loaded: true } : { index: index + 1, loaded: false };
        });
    }, [index]);

    const observeCachedImage = useCallback((image: HTMLImageElement | null) => {
        // An SSR image can finish before React attaches load and error handlers.
        if (image?.complete) finish(image.naturalWidth > 0);
    }, [finish]);

    return <span className="recap-roster-icon relative" data-kind={kind} aria-hidden="true">
        {!loaded && <span className="absolute inset-0 grid place-items-center text-[.65rem] font-bold tracking-wide">
            {initials(id, name)}
        </span>}
        {src && <img
            key={src}
            ref={observeCachedImage}
            className={`absolute inset-0 size-full object-cover object-center${loaded ? "" : " invisible"}`}
            alt=""
            src={src}
            loading="lazy"
            decoding="async"
            width={42}
            height={42}
            onLoad={() => finish(true)}
            onError={() => finish(false)}
        />}
    </span>;
}

export function RecapIcon(asset: RecapIconProps) {
    const candidates = recapIconCandidates(asset, import.meta.env.VITE_CDRAGON_PATCH);
    return <RecapIconView key={JSON.stringify(candidates)} id={asset.id} name={asset.name} kind={asset.kind} candidates={candidates} />;
}
