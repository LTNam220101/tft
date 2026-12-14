import { useId, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { PLAYER_REGIONS } from "~/playerRegions";

type Platform = (typeof PLAYER_REGIONS)[number]["value"];

export function PlayerLookup({ initialPlatform }: { initialPlatform?: string }) {
    const navigate = useNavigate();
    const errorId = useId();
    const [riotId, setRiotId] = useState("");
    const [platform, setPlatform] = useState<Platform>(() =>
        PLAYER_REGIONS.find(region => region.value === initialPlatform)?.value ?? PLAYER_REGIONS[0].value);
    const [error, setError] = useState(false);

    return (
        <form aria-label="Find a TFT player" className="w-full max-w-xl" onSubmit={event => {
            event.preventDefault();
            const parts = riotId.split("#");
            const [name, tag] = parts.map(part => part.trim());
            if (parts.length !== 2 || !name || !tag) {
                setError(true);
                return;
            }
            void navigate({ to: "/player/$name/$tag", params: { name, tag }, search: { platform } });
            setRiotId("");
        }}>
            <div className="flex min-w-0 rounded-xl border border-white/15 bg-[#171722] shadow-sm transition focus-within:border-amber-400/70">
                <label className="relative flex min-w-0 shrink-0 items-stretch border-r border-white/10">
                    <span className="sr-only">Server</span>
                    <select value={platform} onChange={event => {
                        const region = PLAYER_REGIONS.find(option => option.value === event.currentTarget.value);
                        if (region) setPlatform(region.value);
                    }} className="w-24 truncate rounded-l-xl bg-transparent px-2 text-base font-semibold text-amber-200 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-amber-400 sm:w-36 sm:px-3">
                        {PLAYER_REGIONS.map(region => <option key={region.value} value={region.value} className="bg-[#171722] text-gray-100">{region.label}</option>)}
                    </select>
                </label>
                <label className="flex min-w-0 flex-1">
                    <span className="sr-only">Riot ID</span>
                    <input className="min-w-0 flex-1 bg-transparent px-2.5 py-3 text-base text-gray-100 outline-none placeholder:text-gray-400 sm:px-3" name="riotId"
                        placeholder="Riot ID (Name#Tag)" value={riotId} maxLength={80} autoComplete="off" aria-invalid={error} aria-describedby={error ? errorId : undefined}
                        onChange={event => { setRiotId(event.currentTarget.value); setError(false); }} />
                </label>
                <button type="submit" aria-label="Find player" className="m-1.5 inline-flex shrink-0 items-center gap-2 rounded-lg bg-amber-400 px-3 text-sm font-bold text-gray-950 hover:bg-amber-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400">
                    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" /></svg>
                    <span className="hidden sm:inline">Search</span>
                </button>
            </div>
            {error && <p id={errorId} role="alert" className="mt-2 text-sm text-red-300">Enter your Riot ID in GameName#Tag format.</p>}
        </form>
    );
}
