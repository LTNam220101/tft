import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { createFileRoute } from '@tanstack/react-router'
import { useAction, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { SMEECH_UNLOCK, getChampionSlotCost, getSetLabel } from "../../convex/gameRules";
import { buildTraitTooltipRows } from "../traitTooltip";
import type { CSSProperties } from "react";
import type { EmblemPriority } from "../../convex/gameRules";
import type { ScoreLine } from "../../convex/optimizerSetBonuses";
import { getImageUrl } from "~/utils";

const TITLE = "TFT Team Optimizer — T-Flex-T"
const DESCRIPTION = "Suggest the best TFT team compositions from your chosen champions, emblems, and trait targets — an automated optimizer for TFT Set 17."

export const Route = createFileRoute('/')({
    head: () => ({
        meta: [
            { title: TITLE },
            { name: "description", content: DESCRIPTION },
            { property: "og:title", content: TITLE },
            { property: "og:description", content: DESCRIPTION },
            { property: "og:url", content: "https://tflext.gnoulman.com/" },
        ],
        links: [
            { rel: "canonical", href: "https://tflext.gnoulman.com/" },
        ],
    }),
    component: HomeComponent,
})

type TraitTooltipPlacement = "iconRow" | "pillRow";

type Picker = "emblems" | "include" | "block" | "collab";

type SelectedEmblem = { copies: number; priority: EmblemPriority };

type AiMessage =
    | { role: "user"; text: string }
    | { role: "assistant"; text: string; confidence?: number };

type ChampionUnlockNote = { name?: string; isLocked?: boolean; unlock?: { level?: number; conditions: Array<string> } };

function championTitle(champ: ChampionUnlockNote): string | undefined {
    if (!champ.isLocked) return champ.name;
    const level = champ.unlock?.level ? ` (Lv.${champ.unlock.level}+)` : "";
    return [`${champ.name ?? "Champion"} — Unlock required${level}`, ...(champ.unlock?.conditions ?? [])].join("\n");
}

function UnlockBadge() {
    return <span aria-hidden="true" className="pointer-events-none absolute bottom-1 right-1 z-[2] rounded bg-gray-950/90 px-1 text-[10px] text-white ring-1 ring-white/20">🔒</span>;
}

const SIGNED_POINTS = new Intl.NumberFormat("en", { signDisplay: "exceptZero", maximumFractionDigits: 2 });

function BoardScoreDetails({ score, breakdown }: {
    score: number;
    breakdown?: { traits: ReadonlyArray<ScoreLine>; balance: ReadonlyArray<ScoreLine>; adjustments: ReadonlyArray<ScoreLine> };
}) {
    const [expanded, setExpanded] = useState(false);
    if (!breakdown) return null;
    return <details onToggle={(event) => setExpanded(event.currentTarget.open)}
        className="mb-4 rounded-lg border border-white/10 bg-[#101018] px-3 text-sm">
        <summary className="cursor-pointer py-2 font-semibold text-amber-300">How is {Math.round(score)} scored?</summary>
        {expanded && <div className="space-y-3 pb-3">
            <p className="text-xs text-gray-300">This score ranks suggestions for the selected strategy. It is not a win-rate estimate. Role labels contribute only a small adjustment.</p>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {([
                    ["Traits & emblems", breakdown.traits],
                    ["Team balance", breakdown.balance],
                    ["Other adjustments", breakdown.adjustments],
                ] as const).map(([label, lines]) => (
                    <section key={label} className="min-w-0">
                        <h4 className="flex items-baseline justify-between gap-2 border-b border-white/10 pb-1 text-xs font-bold text-gray-100">
                            <span>{label}</span>
                            <span className="tabular-nums">{SIGNED_POINTS.format(lines.reduce((sum, line) => sum + line.points, 0))}</span>
                        </h4>
                        <dl className="mt-1 space-y-1 text-xs text-gray-300">
                            {lines.map(({ label: reason, points }, index) => (
                                <div key={`${reason}:${index}`} className="flex items-baseline justify-between gap-2">
                                    <dt>{reason}</dt>
                                    <dd className={`shrink-0 font-semibold tabular-nums ${points < 0 ? "text-rose-300" : "text-emerald-300"}`}>
                                        {SIGNED_POINTS.format(points)}
                                    </dd>
                                </div>
                            ))}
                        </dl>
                    </section>
                ))}
            </div>
            {!Number.isInteger(score) && <p className="text-xs text-gray-400">Power is rounded to the nearest whole point.</p>}
        </div>}
    </details>;
}

function ChampionResultTooltip({ champion, anchor }: { champion: ChampionUnlockNote; anchor: DOMRect }) {
    const width = Math.min(288, window.innerWidth - 24);
    const left = Math.max(12, Math.min(anchor.left + (anchor.width - width) / 2, window.innerWidth - width - 12));
    const below = window.innerHeight - anchor.bottom;
    const above = below < 180 && anchor.top > below;
    return createPortal(
        <div id="optimizer-champion-tooltip" role="tooltip"
            className="pointer-events-none fixed z-[100] rounded-xl border border-amber-400/40 bg-[#101018] px-4 py-3 text-sm leading-relaxed text-gray-100 shadow-xl"
            style={{ left, width, ...(above ? { bottom: window.innerHeight - anchor.top + 8 } : { top: anchor.bottom + 8 }) }}>
            <p className="text-base font-bold text-white">{champion.name}</p>
            {champion.isLocked && (
                <>
                    <p className="mt-1 font-semibold text-amber-300">Unlock required{champion.unlock?.level ? ` · Lv.${champion.unlock.level}+` : ""}</p>
                    {champion.unlock?.conditions.map((condition, index) => <p key={index} className="mt-1">{condition}</p>)}
                </>
            )}
        </div>,
        document.body,
    );
}

/** Renders in `document.body` with fixed coords — always on top of board stacking contexts. */
function TraitResultTooltipPortal({
    t,
    anchorRect,
}: {
    t: any;
    anchorRect: DOMRect;
}) {
    const rows = buildTraitTooltipRows(
        t.description,
        t.effects,
        t.count,
        t.innateConstants,
    );

    const style: CSSProperties = {
        position: "fixed",
        left: anchorRect.left + anchorRect.width / 2,
        top: anchorRect.bottom + 8,
        transform: "translateX(-50%)",
        zIndex: 2147483647,
    };

    const panel = (
        <div
            className="pointer-events-none w-[min(22rem,calc(100vw-2rem))] max-h-[min(50vh,22rem)] overflow-y-auto overscroll-contain rounded-xl border border-amber-500/30 bg-[#07070c]/98 p-3 text-left text-[11px] leading-snug text-gray-200 shadow-2xl ring-1 ring-white/10 backdrop-blur-md"
            role="tooltip"
            style={style}
        >
            <div className="mb-2 border-b border-white/10 pb-2 font-bold text-amber-300">
                {t.name}{" "}
                <span className="font-mono text-[10px] font-normal text-gray-500">({t.count})</span>
            </div>
            {rows.length === 0 ? (
                <p className="text-gray-500">No trait description available (re-seed or run optimizer after DB update).</p>
            ) : (
                <ul className="space-y-2">
                    {rows.map((r, i) => (
                        <li
                            key={i}
                            className={
                                r.active
                                    ? "text-gray-50 font-medium [text-shadow:0_0_14px_rgba(251,191,36,0.2)]"
                                    : "text-gray-500 text-[10px] leading-relaxed"
                            }
                            dangerouslySetInnerHTML={{ __html: r.html }}
                        />
                    ))}
                </ul>
            )}
        </div>
    );

    if (typeof document === "undefined") return null;
    return createPortal(panel, document.body);
}

function HomeComponent() {
    const activeSet = useQuery(api.sets.getActive);
    const isSet19 = activeSet?.setKey === "TFTSet19";
    const championCosts = isSet19 ? [1, 2, 3, 4, 5, 7] : [1, 2, 3, 4, 5];
    const items = useQuery(api.queries.getItems, {}) || [];
    const allChampions = useQuery(api.queries.listChampions, {}) || [];
    const collabPresets = useQuery(api.content.list, isSet19 ? { kind: "collab", setKey: activeSet.setKey } : "skip");

    const [selectedEmblems, setSelectedEmblems] = useState<Map<string, SelectedEmblem>>(() => new Map());
    const [selectedChampIds, setSelectedChampIds] = useState<string[]>([]);
    const [blockedChampIds, setBlockedChampIds] = useState<string[]>([]);
    const [teamSize, setTeamSize] = useState(9);
    const [optMode, setOptMode] = useState<"wide" | "deep" | "bronze">("wide");
    const [collabPresetKey, setCollabPresetKey] = useState("");
    const selectedCollab = collabPresets?.find((entry) => entry.key === collabPresetKey);
    const collabGuestKeys = useMemo(() => new Set(selectedCollab?.keys), [selectedCollab]);
    const [unlockSmeech, setUnlockSmeech] = useState(false);
    const findingSmeech = isSet19 && unlockSmeech;
    const searchLevel = findingSmeech ? SMEECH_UNLOCK.level : teamSize;
    const smeechId = allChampions.find((champ) => champ.key === SMEECH_UNLOCK.championKey)?._id;
    const [pickerTab, setPickerTab] = useState<Picker>("emblems");
    const [pickerCost, setPickerCost] = useState<number | null>(null);
    const [pickerSearch, setPickerSearch] = useState("");

    const suggest = useAction(api.optimizer.suggestTeams);
    const parsePrompt = useAction(api.typesafeOptimizer.parseOptimizerPrompt);

    const [aiPrompt, setAiPrompt] = useState("");
    const [aiParsing, setAiParsing] = useState(false);
    const [aiMessages, setAiMessages] = useState<Array<AiMessage>>([]);
    const aiTranscript = useRef<HTMLDivElement>(null);
    const settingsRef = useRef<HTMLElement>(null);

    useEffect(() => {
        const transcript = aiTranscript.current;
        if (transcript) transcript.scrollTop = transcript.scrollHeight;
    }, [aiMessages, aiParsing]);

    useEffect(() => {
        const settings = settingsRef.current;
        if (!settings) return;
        // A tall sidebar scrolls with the page until its bottom fits, then sticks.
        const observer = new ResizeObserver(() => {
            settings.style.setProperty("--optimizer-settings-height", `${settings.offsetHeight}px`);
        });
        observer.observe(settings);
        return () => observer.disconnect();
    }, []);

    const [results, setResults] = useState<any[] | null>(null);
    const [loading, setLoading] = useState(false);

    const handleAiSearch = async (promptText?: string) => {
        const textToParse = (promptText ?? aiPrompt).trim();
        if (!textToParse || aiParsing || loading) return;
        setAiParsing(true);
        setAiPrompt("");
        setAiMessages((messages) => [...messages, { role: "user", text: textToParse }]);
        try {
            const parsed = await parsePrompt({ prompt: textToParse });
            const forcedIds = findingSmeech ? parsed.mustHaveChampIds.filter((id) => id !== smeechId) : parsed.mustHaveChampIds;
            const parsedMode = isSet19 && parsed.mode === "bronze" ? "wide" : parsed.mode;
            setSelectedChampIds(forcedIds);
            const emblemsFromPrompt = new Map<string, SelectedEmblem>();
            for (const key of parsed.emblemIds) {
                const existing = emblemsFromPrompt.get(key);
                emblemsFromPrompt.set(key, { copies: (existing?.copies ?? 0) + 1, priority: 1 });
            }
            setSelectedEmblems(emblemsFromPrompt);
            setTeamSize(parsed.teamSize);
            setOptMode(parsedMode);

            setLoading(true);
            setResults(null);
            const res = await suggest({
                emblemIds: parsed.emblemIds,
                teamSize: findingSmeech ? SMEECH_UNLOCK.level : parsed.teamSize,
                mode: parsedMode,
                mustHaveChampIds: forcedIds,
                blockedChampIds: [],
                collabPresetKey: selectedCollab?.key,
                unlockSmeech: findingSmeech,
            });
            setResults(res);
            setAiMessages((messages) => [...messages, {
                role: "assistant",
                text: res.length ? parsed.summary : `${parsed.summary} No teams matched. Try changing the champions, emblems, or team size.`,
                confidence: parsed.confidence,
            }]);
        } catch (err) {
            console.error("AI Search failed:", err);
            setAiMessages((messages) => [...messages, {
                role: "assistant",
                text: "I couldn’t generate a suggestion. Please try again.",
            }]);
        } finally {
            setAiParsing(false);
            setLoading(false);
        }
    };

    /** Per-board hover: link champion portraits ↔ trait pills via trait `id` / `key`. */
    const [boardHover, setBoardHover] = useState<
        | { boardIdx: number; kind: "champion"; champKey: string }
        | { boardIdx: number; kind: "trait"; traitKey: string }
        | null
    >(null);

    const [traitTooltipHover, setTraitTooltipHover] = useState<{
        traitKey: string;
        boardIdx: number;
        anchorRect: DOMRect;
        placement: TraitTooltipPlacement;
    } | null>(null);
    const [championTooltip, setChampionTooltip] = useState<{
        boardIdx: number;
        key: string;
        champion: ChampionUnlockNote;
        anchor: DOMRect;
    } | null>(null);

    useEffect(() => {
        if (!traitTooltipHover && !championTooltip) return;
        const clear = () => {
            setTraitTooltipHover(null);
            setChampionTooltip(null);
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") clear();
        };
        window.addEventListener("scroll", clear, true);
        window.addEventListener("resize", clear);
        window.addEventListener("keydown", onKeyDown);
        return () => {
            window.removeEventListener("scroll", clear, true);
            window.removeEventListener("resize", clear);
            window.removeEventListener("keydown", onKeyDown);
        };
    }, [traitTooltipHover, championTooltip]);

    const traitIdsForChampion = (champ: any): string[] =>
        (champ.traits ?? []).map((t: { id: string }) => t.id);

    const selectedChampSlots = useMemo(() => {
        return selectedChampIds.reduce((sum, id) => {
            const champ = allChampions.find(c => c._id === id);
            return sum + getChampionSlotCost(champ);
        }, 0);
    }, [selectedChampIds, allChampions]);

    // Derived: filter emblems based on mode
    const emblems = items.filter(i => {
        if (!i.name?.toLowerCase().includes("emblem")) return false;
        return true;
    });

    const changeEmblemCopies = (key: string, delta: 1 | -1) => {
        setSelectedEmblems(prev => {
            const current = prev.get(key);
            const copies = (current?.copies ?? 0) + delta;
            const next = new Map(prev);
            if (copies > 0) next.set(key, { copies, priority: current?.priority ?? 1 });
            else next.delete(key);
            return next;
        });
        setResults(null);
    };

    const changeEmblemPriority = (key: string, priority: EmblemPriority) => {
        setSelectedEmblems(prev => {
            const current = prev.get(key);
            return current ? new Map(prev).set(key, { ...current, priority }) : prev;
        });
        setResults(null);
    };

    let selectedEmblemCount = 0;
    for (const { copies } of selectedEmblems.values()) selectedEmblemCount += copies;

    const toggleChamp = (id: string) => {
        setSelectedChampIds(prev =>
            prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]
        );
        // Automatically unblock if forced
        setBlockedChampIds(prev => prev.filter(i => i !== id));
    };

    const toggleBlockChamp = (id: string) => {
        setBlockedChampIds(prev =>
            prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]
        );
        // Automatically unforce if blocked
        setSelectedChampIds(prev => prev.filter(i => i !== id));
    };

    const handleOptimize = async () => {
        setLoading(true);
        setResults(null);
        try {
            const emblemIds: string[] = [];
            const emblemPriorities: Record<string, EmblemPriority> = {};
            for (const [key, { copies, priority }] of selectedEmblems) {
                for (let i = 0; i < copies; i++) emblemIds.push(key);
                if (priority !== 1) emblemPriorities[key] = priority;
            }
            const res = await suggest({
                emblemIds,
                emblemPriorities,
                teamSize: searchLevel,
                mode: optMode,
                mustHaveChampIds: selectedChampIds,
                blockedChampIds: blockedChampIds,
                collabPresetKey: selectedCollab?.key,
                unlockSmeech: findingSmeech,
            });
            setResults(res);
        } catch (e) {
            console.error(e);
        } finally {
            setLoading(false);
        }
    };

    const pickerOptions = {
        emblems: { label: "Emblems", summary: `${selectedEmblemCount} selected`, clear: () => { setSelectedEmblems(new Map()); setResults(null); }, count: selectedEmblemCount },
        include: { label: "Include", summary: `${selectedChampSlots} / ${searchLevel} slots`, clear: () => setSelectedChampIds([]), count: selectedChampIds.length },
        block: { label: "Block", summary: `${blockedChampIds.length} blocked`, clear: () => setBlockedChampIds([]), count: blockedChampIds.length },
        collab: { label: "Collab", summary: selectedCollab?.title ?? "No group selected", clear: () => { setCollabPresetKey(""); setResults(null); }, count: selectedCollab ? 1 : 0 },
    };
    const pickerTabs: Array<Picker> = isSet19 ? ["emblems", "include", "block", "collab"] : ["emblems", "include", "block"];
    const picker = !isSet19 && pickerTab === "collab" ? "emblems" : pickerTab;
    const currentPicker = pickerOptions[picker];
    const pickerLocked = (picker === "collab" || picker === "emblems") && (loading || aiParsing);
    const search = pickerSearch.trim().toLowerCase();
    const matchesSearch = (name?: string) => !search || name?.toLowerCase().includes(search);
    const pickerEmblems = picker === "emblems" ? emblems.filter(({ name }) => matchesSearch(name)) : [];
    const emblemTraits = useQuery(api.queries.getTraits,
        activeSet && pickerEmblems.some(({ iconPath }) => !iconPath) ? { setKey: activeSet.setKey } : "skip",
    );
    const pickerChampions = picker === "include" || picker === "block" ? allChampions.filter((champ) =>
        (pickerCost === null || champ.cost === pickerCost) && matchesSearch(champ.name),
    ) : [];
    const collabChampions = useMemo(() => new Map(allChampions.map((champ) => [champ.key, champ])), [allChampions]);
    const visibleCollabs = picker === "collab" ? collabPresets?.filter((entry) =>
        matchesSearch(entry.title) || entry.keys.some((key) => matchesSearch(collabChampions.get(key)?.name)),
    ) : undefined;

    return (
        <div className="min-h-screen bg-[#0a0a0f] text-gray-100 font-sans p-4 md:p-8">
            <header className="max-w-6xl mx-auto mb-10 text-center">
                <h1 className="text-4xl md:text-6xl font-black bg-gradient-to-r from-yellow-400 via-amber-500 to-amber-700 bg-clip-text text-transparent mb-4 tracking-tight">
                    {getSetLabel(activeSet?.setKey).toUpperCase()} OPTIMIZER
                </h1>
                <p className="text-gray-400 text-lg max-w-2xl mx-auto mb-6">
                    Select your emblems and discover the most powerful board combinations.
                </p>
            </header>

            <main className="max-w-6xl mx-auto grid grid-cols-1 items-start lg:grid-cols-3 gap-6 lg:gap-8">
                <aside ref={settingsRef} aria-label="Optimizer settings"
                    className="min-w-0 space-y-5 rounded-2xl border border-white/5 bg-[#16161f] p-4 shadow-2xl sm:p-5 lg:sticky lg:top-[min(4.5rem,calc(100dvh_-_var(--optimizer-settings-height,0px)_-_1rem))]">
                    <section aria-labelledby="optimizer-pickers">
                        <h2 id="optimizer-pickers" className="mb-2 text-sm font-bold text-gray-100">Team inputs</h2>
                        <div role="tablist" aria-label="Team inputs" className="flex gap-1 rounded-lg bg-gray-950/60 p-1"
                            onKeyDown={(event) => {
                                const index = pickerTabs.indexOf(picker);
                                const last = pickerTabs.length - 1;
                                const next = event.key === "ArrowRight" ? (index + 1) % pickerTabs.length :
                                    event.key === "ArrowLeft" ? (index + last) % pickerTabs.length :
                                    event.key === "Home" ? 0 : event.key === "End" ? last : null;
                                if (next === null) return;
                                event.preventDefault();
                                const tab = event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next];
                                tab.focus();
                                tab.click();
                            }}>
                            {pickerTabs.map((kind) => (
                                <button
                                    key={kind}
                                    id={`optimizer-tab-${kind}`}
                                    type="button"
                                    role="tab"
                                    aria-selected={picker === kind}
                                    aria-controls={`optimizer-panel-${kind}`}
                                    tabIndex={picker === kind ? 0 : -1}
                                    onClick={() => {
                                        if (kind === picker) return;
                                        setPickerSearch("");
                                        setPickerCost(null);
                                        setPickerTab(kind);
                                    }}
                                    className="min-h-9 flex-1 rounded-md px-1 text-xs font-bold text-gray-300 hover:bg-white/10 aria-selected:bg-amber-400 aria-selected:text-black"
                                >
                                    {pickerOptions[kind].label}
                                </button>
                            ))}
                        </div>
                        {pickerTabs.map((kind) => (
                            <div key={kind} id={`optimizer-panel-${kind}`} role="tabpanel" aria-labelledby={`optimizer-tab-${kind}`} hidden={kind !== picker}>
                                {kind === picker && (
                                    <div className="mt-2 space-y-2">
                                        <input
                                            type="search"
                                            aria-label={picker === "emblems" ? "Search emblems" : picker === "collab" ? "Search Collab groups" : "Search champions"}
                                            placeholder={picker === "emblems" ? "Search emblems…" : picker === "collab" ? "Search group or champion…" : "Search champions…"}
                                            value={pickerSearch}
                                            onChange={(event) => setPickerSearch(event.target.value)}
                                            className="w-full rounded-lg border border-white/15 bg-gray-950/60 px-2.5 py-1.5 text-base sm:text-sm"
                                        />
                                        {(picker === "include" || picker === "block") && (
                                            <div className="flex flex-wrap gap-1" role="group" aria-label="Champion cost">
                                                {[null, ...championCosts].map((cost) => (
                                                    <button key={cost ?? "all"} type="button" aria-pressed={pickerCost === cost}
                                                        onClick={() => setPickerCost(cost)}
                                                        className="rounded-md border border-white/10 px-2 py-1 text-xs font-bold text-gray-300 aria-pressed:border-amber-500/50 aria-pressed:bg-amber-500/15 aria-pressed:text-amber-200">
                                                        {cost === null ? "All" : `$${cost}`}
                                                    </button>
                                                ))}
                                            </div>
                                        )}
                                        <div tabIndex={0} role="region" aria-label={`${currentPicker.label} list`}
                                            className="h-40 overflow-y-auto rounded-lg border border-white/10 bg-gray-950/40 p-2 custom-scrollbar sm:h-44">
                                            {picker === "collab" ? (
                                                <div className="space-y-1">
                                                    {visibleCollabs === undefined ? <p className="text-xs text-gray-400">Loading Collab groups…</p> : visibleCollabs.length === 0 ? (
                                                        <p className="text-xs text-gray-400">No groups found.</p>
                                                    ) : visibleCollabs.map((entry) => (
                                                        <button key={entry.key} type="button" aria-pressed={selectedCollab?.key === entry.key} disabled={pickerLocked}
                                                            onClick={() => { setCollabPresetKey(entry.key); setResults(null); }}
                                                            className="block w-full rounded-lg border border-white/10 px-2 py-1.5 text-left text-xs hover:bg-white/10 aria-pressed:border-amber-400 aria-pressed:bg-amber-500/15">
                                                            <span className="block font-bold">{entry.title}</span>
                                                            <span aria-hidden="true" className="my-1 flex flex-wrap gap-1">
                                                                {entry.keys.map((key) => {
                                                                    const champ = collabChampions.get(key);
                                                                    return champ?.iconPath ? (
                                                                        <img key={key} src={getImageUrl(champ.iconPath)} alt="" title={champ.name}
                                                                            loading="lazy" className="size-8 rounded border border-white/15 object-cover" />
                                                                    ) : null;
                                                                })}
                                                            </span>
                                                            <span className="text-gray-300">{entry.keys.map((key) => collabChampions.get(key)?.name ?? key).join(", ")}</span>
                                                        </button>
                                                    ))}
                                                </div>
                                            ) : pickerEmblems.length === 0 && pickerChampions.length === 0 ? (
                                                <p className="py-5 text-center text-sm text-gray-400">No matches.</p>
                                            ) : (
                                                <div className="grid grid-cols-4 gap-2 sm:grid-cols-8 lg:grid-cols-4">
                                                    {pickerEmblems.map((emblem) => {
                                                        const count = selectedEmblems.get(emblem.key!)?.copies ?? 0;
                                                        const name = emblem.name?.replace(/ emblem$/i, "");
                                                        const iconPath = emblem.iconPath || emblemTraits?.find(
                                                            (trait) => trait.name?.toLowerCase() === name?.toLowerCase(),
                                                        )?.iconPath;
                                                        return (
                                                            <div key={emblem.key} className="relative min-w-0">
                                                                <button type="button" aria-label={`Add ${emblem.name}`} title={emblem.name} disabled={pickerLocked}
                                                                    onClick={() => changeEmblemCopies(emblem.key!, 1)}
                                                                    className={`w-full rounded-lg border p-1 text-xs hover:bg-white/10 ${count ? "border-amber-400 bg-amber-500/15" : "border-white/10"}`}>
                                                                    {iconPath ? (
                                                                        <img src={getImageUrl(iconPath)} alt="" loading="lazy" className="aspect-square w-full rounded" />
                                                                    ) : <span aria-hidden="true" className="grid aspect-square w-full place-items-center rounded bg-white/5 text-gray-400">—</span>}
                                                                    <span className="block truncate">{name}</span>
                                                                    {count > 0 && <span className="absolute right-1 top-1 rounded bg-amber-400 px-1 text-xs font-bold text-black">{count}</span>}
                                                                </button>
                                                                {count > 0 && (
                                                                    <button type="button" aria-label={`Remove one ${emblem.name}`} disabled={pickerLocked}
                                                                        onClick={() => changeEmblemCopies(emblem.key!, -1)}
                                                                        className="absolute left-1 top-1 flex size-6 items-center justify-center rounded bg-gray-950 text-sm font-bold text-white hover:bg-red-700">−</button>
                                                                )}
                                                            </div>
                                                        );
                                                    })}
                                                    {pickerChampions.map((champ) => {
                                                        const selected = (picker === "include" ? selectedChampIds : blockedChampIds).includes(champ._id);
                                                        const isCollabGuest = isSet19 && champ.key !== undefined && collabGuestKeys.has(champ.key);
                                                        const title = championTitle(champ);
                                                        const label = isCollabGuest ? `${champ.name ?? champ.key} · Collab` : champ.name;
                                                        return (
                                                            <button key={champ._id} type="button" title={isCollabGuest ? `${title ?? champ.key}\nCollab: ${selectedCollab?.title}` : title} aria-label={label} aria-pressed={selected}
                                                                disabled={pickerLocked || (picker === "include" && findingSmeech && champ._id === smeechId)}
                                                                onClick={() => {
                                                                    if (picker === "include") toggleChamp(champ._id);
                                                                    else toggleBlockChamp(champ._id);
                                                                }}
                                                                className="min-w-0 rounded-lg border border-white/10 p-1 text-xs hover:bg-white/10 aria-pressed:border-amber-400 aria-pressed:bg-amber-500/15 disabled:opacity-40">
                                                                <span className="relative block">
                                                                    <img src={getImageUrl(champ.iconPath)} alt="" loading="lazy" className="aspect-square w-full rounded object-cover" />
                                                                    {champ.isLocked && <UnlockBadge />}
                                                                </span>
                                                                <span className="block truncate">{champ.name}</span>
                                                                {isCollabGuest && <span className="mt-0.5 block rounded bg-violet-400/20 px-0.5 text-[10px] font-bold leading-4 text-violet-200">Collab</span>}
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            )}
                                        </div>
                                        <div className="flex items-center justify-between gap-2 text-xs">
                                            <span aria-live="polite" className="text-gray-300">{currentPicker.summary}</span>
                                            <button type="button" disabled={pickerLocked || !currentPicker.count} onClick={currentPicker.clear}
                                                className="text-amber-300 underline disabled:text-gray-500 disabled:no-underline">Clear selection</button>
                                        </div>
                                        {picker === "emblems" && selectedEmblems.size > 0 && (
                                            <fieldset className="space-y-1.5 rounded-lg border border-white/10 px-2.5 pb-2">
                                                <legend className="px-1 text-xs font-bold text-gray-100">Emblem priority</legend>
                                                <p className="text-xs text-gray-400">Set one or more to High or Focus to favor their trait breakpoints.</p>
                                                {[...selectedEmblems].map(([key, { copies, priority }]) => {
                                                    const name = emblems.find((emblem) => emblem.key === key)?.name?.replace(/ emblem$/i, "") ?? key;
                                                    return (
                                                        <label key={key} className="flex items-center justify-between gap-2 text-xs">
                                                            <span className="min-w-0 truncate" title={name}>{name} <span className="text-gray-400">×{copies}</span></span>
                                                            <select
                                                                aria-label={`${name} emblem priority`}
                                                                disabled={pickerLocked}
                                                                value={priority}
                                                                onChange={(event) => changeEmblemPriority(key, Number(event.target.value) as EmblemPriority)}
                                                                className={`h-8 shrink-0 rounded-md border px-2 text-xs font-semibold ${priority === 1 ? "border-white/15 bg-gray-950 text-gray-300" : "border-amber-500/60 bg-gray-950 text-amber-300"}`}
                                                            >
                                                                <option value={1}>1 · Normal</option>
                                                                <option value={2}>2 · High</option>
                                                                <option value={3}>3 · Focus</option>
                                                            </select>
                                                        </label>
                                                    );
                                                })}
                                            </fieldset>
                                        )}
                                    </div>
                                )}
                            </div>
                        ))}
                    </section>

                    <section aria-labelledby="optimizer-strategy">
                            <div className="mb-2 flex items-center justify-between gap-2">
                                <h2 id="optimizer-strategy" className="text-sm font-bold">Search strategy</h2>
                                {optMode === "bronze" && (
                                    <span className="text-[11px] font-bold text-amber-300 bg-amber-500/15 px-2 py-0.5 rounded-full border border-amber-500/30 flex items-center gap-1 animate-in fade-in duration-200">
                                        <span>🥉</span> Bronze Priority
                                    </span>
                                )}
                            </div>
                            <div className="grid grid-cols-2 gap-2 bg-gray-800/50 p-1 rounded-xl">
                                <button
                                    type="button"
                                    onClick={() => setOptMode("wide")}
                                    className={`py-2 rounded-lg text-xs font-bold transition-all ${
                                        optMode === "wide" || optMode === "bronze" ? 'bg-blue-600 text-white shadow-lg' : 'text-gray-400 hover:text-white'
                                    }`}
                                >
                                    Wide
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setOptMode("deep")}
                                    className={`py-2 rounded-lg text-xs font-bold transition-all ${
                                        optMode === "deep" ? 'bg-amber-600 text-white shadow-lg' : 'text-gray-400 hover:text-white'
                                    }`}
                                >
                                    Deep
                                </button>
                            </div>

                            {/* Float button: Bronze for Life (only appears when Wide strategy is selected) */}
                            {!isSet19 && (optMode === "wide" || optMode === "bronze") && (
                                <div className="mt-3 flex justify-center animate-in fade-in slide-in-from-top-1 duration-200">
                                    <button
                                        type="button"
                                        onClick={() => setOptMode(optMode === "bronze" ? "wide" : "bronze")}
                                        className={`group inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-bold transition-all duration-300 shadow-xl cursor-pointer border backdrop-blur-md ${
                                            optMode === "bronze"
                                                ? "bg-gradient-to-r from-amber-700 via-amber-600 to-amber-700 text-white border-amber-400/80 shadow-amber-900/40 ring-2 ring-amber-400/40 scale-[1.02]"
                                                : "bg-gray-800/90 hover:bg-gray-700/90 text-gray-300 hover:text-white border-white/10 hover:border-amber-500/40 shadow-black/40 hover:scale-[1.01]"
                                        }`}
                                        title="Bronze for Life augment - prioritize tier 1 traits, unique traits not penalized"
                                    >
                                        <span className={`text-sm transition-transform duration-200 ${optMode === "bronze" ? "scale-125" : "group-hover:scale-110"}`}>
                                            🥉
                                        </span>
                                        <span>Bronze for Life</span>
                                        <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider transition-colors ${
                                            optMode === "bronze" ? "bg-amber-950/70 text-amber-200 border border-amber-400/30" : "bg-white/10 text-gray-400"
                                        }`}>
                                            {optMode === "bronze" ? "Active" : "Enable"}
                                        </span>
                                    </button>
                                </div>
                            )}

                            {!isSet19 && optMode === "bronze" && (
                                <p className="text-[11px] text-gray-400 mt-2 px-1 leading-relaxed animate-in fade-in duration-200">
                                    💡 <strong className="text-amber-300">Bronze for Life</strong>: Heavily scores non-unique traits active at their lowest (Bronze) tier, penalizes higher tiers. Unique traits are not penalized.
                                </p>
                            )}
                            {isSet19 && (
                                <div className="mt-3 space-y-2">
                                    <button
                                        type="button"
                                        aria-pressed={findingSmeech}
                                        disabled={loading || aiParsing}
                                        className={`w-full rounded-xl border px-3 py-2 text-sm font-bold transition-colors ${findingSmeech ? "border-emerald-400/60 bg-emerald-500/20 text-emerald-200" : "border-white/10 bg-gray-800/70 text-gray-300 hover:text-white"}`}
                                        onClick={() => {
                                            setUnlockSmeech(!findingSmeech);
                                            if (!findingSmeech) setSelectedChampIds((ids) => ids.filter((id) => id !== smeechId));
                                            setResults(null);
                                        }}
                                    >
                                        Unlock Smeech {findingSmeech ? "· Active" : ""}
                                    </button>
                                    <p className="text-xs text-gray-400">
                                        Level {SMEECH_UNLOCK.level} · Activate at least {SMEECH_UNLOCK.activeTraits} non-unique traits without Smeech.
                                    </p>
                                </div>
                            )}
                        </section>

                        <section>
                            <h2 className="mb-2 text-sm font-bold">Team size</h2>
                            <div className="flex gap-2">
                                {[7, 8, 9, 10].map(size => (
                                    <button
                                        key={size}
                                        onClick={() => setTeamSize(size)}
                                        disabled={findingSmeech}
                                        className={`flex-1 py-2 rounded-xl text-sm font-bold transition-all disabled:cursor-default ${searchLevel === size
                                            ? 'bg-amber-500 text-black shadow-lg shadow-amber-500/20'
                                            : 'bg-gray-800 text-gray-400 hover:bg-gray-700'
                                            }`}
                                    >
                                        Lv.{size}
                                    </button>
                                ))}
                            </div>
                        </section>

                    <button
                        type="button"
                        onClick={handleOptimize}
                        disabled={loading || aiParsing}
                        className="w-full rounded-xl bg-gradient-to-br from-amber-400 to-amber-600 py-3 text-base font-black text-black shadow-xl shadow-amber-500/20 transition-all hover:from-amber-300 hover:to-amber-500 active:scale-95 disabled:opacity-50"
                    >
                        {loading ? "SEARCHING..." : "GENERATE TEAMS"}
                    </button>
                </aside>

                {/* Results Column */}
                <div className="lg:col-span-2 space-y-6">
                    {!results && !loading && (
                        <div className="flex min-h-52 flex-col items-center justify-center rounded-3xl border-2 border-dashed border-white/5 bg-[#16161f]/50 p-5 text-center text-gray-500 lg:min-h-[500px]">
                            <div className="text-6xl mb-4">🔮</div>
                            <p className="text-xl font-medium">Generate teams to see suggested boards</p>
                        </div>
                    )}
                    {results?.length === 0 && !loading && (
                        <p role="status" className="rounded-2xl border border-white/10 bg-[#16161f] p-6 text-gray-300">
                            {findingSmeech
                                ? "No qualifying board found. Try changing your Collab champions, emblems or forced units."
                                : "No teams found with these selections."}
                        </p>
                    )}

                    {loading && (
                        <div className="space-y-6">
                            {[1, 2, 3].map(i => (
                                <div key={i} className="h-48 bg-gray-800/30 animate-pulse rounded-3xl border border-white/5"></div>
                            ))}
                        </div>
                    )}

                    {results && results.map((team, idx) => {
                        const h = boardHover?.boardIdx === idx ? boardHover : null;

                        const champHighlighted = (champ: any) => {
                            if (!h) return false;
                            if (h.kind === "champion") return h.champKey === champ.key;
                            return traitIdsForChampion(champ).includes(h.traitKey);
                        };

                        const traitHighlighted = (traitKey: string) => {
                            if (!h) return false;
                            if (h.kind === "trait") return h.traitKey === traitKey;
                            const champ = team.champions.find((c: any) => c.key === h.champKey);
                            return champ ? traitIdsForChampion(champ).includes(traitKey) : false;
                        };

                        const champDimmed = (champ: any) =>
                            h?.kind === "trait" && !traitIdsForChampion(champ).includes(h.traitKey);

                        const traitDimmed = (traitKey: string) => {
                            if (h?.kind !== "champion") return false;
                            const champ = team.champions.find((c: any) => c.key === h.champKey);
                            return champ ? !traitIdsForChampion(champ).includes(traitKey) : false;
                        };

                        return (
                            <div
                                key={idx}
                                className="bg-[#16161f] rounded-3xl border border-white/5 overflow-visible shadow-2xl hover:border-amber-500/30 transition-all group"
                                onMouseLeave={() => {
                                    setBoardHover((prev) => (prev?.boardIdx === idx ? null : prev));
                                    setTraitTooltipHover((prev) => (prev?.boardIdx === idx ? null : prev));
                                    setChampionTooltip((prev) => (prev?.boardIdx === idx ? null : prev));
                                }}
                            >
                                <div className="p-6">
                                    <div className="flex justify-between items-center mb-6">
                                        <div className="flex items-center gap-3 flex-wrap">
                                            <span className="text-gray-500 font-mono text-sm uppercase tracking-widest">Board #{idx + 1}</span>
                                            <span className="h-4 w-[1px] bg-white/10"></span>
                                            <span className="text-amber-400 font-bold tracking-tight">{findingSmeech ? "Smeech" : "Strategy"} score: {Math.round(team.score)}</span>
                                            <span className="h-4 w-[1px] bg-white/10 hidden sm:inline-block"></span>
                                            <span className="text-xs px-2 py-0.5 rounded-md bg-white/5 border border-white/10 text-gray-300 font-mono" title="Total champion slots used / Team size">
                                                {team.slots}/{searchLevel} Slots
                                            </span>
                                            {findingSmeech && (
                                                <span className="rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-xs font-semibold text-emerald-200">
                                                    Smeech ready · {team.activeTraits.filter((t: { unique: boolean; tier: number }) => !t.unique && t.tier > 0).length} active non-unique traits
                                                </span>
                                            )}
                                            {!isSet19 && optMode === "bronze" && (
                                                <>
                                                    <span className="h-4 w-[1px] bg-white/10 hidden sm:inline-block"></span>
                                                    <span
                                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-600/20 text-amber-300 border border-amber-500/40 text-xs font-semibold"
                                                        title="Number of non-unique traits active at their lowest (Bronze) tier"
                                                    >
                                                        🥉 {team.activeTraits.filter((t: any) => !t.unique && t.tier === 1).length} Bronze Traits
                                                    </span>
                                                </>
                                            )}
                                            {team.balance && (
                                                <>
                                                    <span className="h-4 w-[1px] bg-white/10 hidden sm:inline-block"></span>
                                                    <div className="flex items-center gap-1.5 text-xs font-semibold">
                                                        <span
                                                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
                                                            title="Dàn Tanker chính (chỉ tính tướng có role main_tank)"
                                                        >
                                                            🛡️ {team.balance.tankCount} Tank
                                                        </span>
                                                        {team.balance.bruiserCount > 0 && (
                                                            <span
                                                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-teal-500/10 text-teal-400 border border-teal-500/20"
                                                                title="Đấu sĩ cận chiến (Bruiser)"
                                                            >
                                                                🪓 {team.balance.bruiserCount} Đấu Sĩ
                                                            </span>
                                                        )}
                                                        <span
                                                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border ${
                                                                team.balance.damageFocus === 'ad'
                                                                    ? 'bg-amber-500/10 text-amber-400 border-amber-500/20'
                                                                    : team.balance.damageFocus === 'ap'
                                                                    ? 'bg-purple-500/10 text-purple-400 border-purple-500/20'
                                                                    : 'bg-rose-500/10 text-rose-400 border-rose-500/20'
                                                            }`}
                                                            title={
                                                                team.balance.damageFocus === 'ad'
                                                                    ? `Dàn Carry thuần Vật Lý (${team.balance.adCarryCount ?? team.balance.carryCount} AD Carry)`
                                                                    : team.balance.damageFocus === 'ap'
                                                                    ? `Dàn Carry thuần Phép Thuật (${team.balance.apCarryCount ?? team.balance.carryCount} AP Carry)`
                                                                    : 'Dàn Carry hỗn hợp (Cả AD & AP)'
                                                            }
                                                        >
                                                            ⚔️ {team.balance.carryCount} Carry
                                                            {team.balance.damageFocus === 'ad' && (
                                                                <span className="text-[10px] font-extrabold px-1 py-0.2 bg-amber-500/20 text-amber-300 rounded">
                                                                    AD
                                                                </span>
                                                            )}
                                                            {team.balance.damageFocus === 'ap' && (
                                                                <span className="text-[10px] font-extrabold px-1 py-0.2 bg-purple-500/20 text-purple-300 rounded">
                                                                    AP
                                                                </span>
                                                            )}
                                                        </span>
                                                        {team.balance.supportCount > 0 && (
                                                            <span
                                                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-500/10 text-blue-400 border border-blue-500/20"
                                                                title="Hỗ trợ & Đa dụng (Support)"
                                                            >
                                                                ✨ {team.balance.supportCount} SP
                                                            </span>
                                                        )}
                                                    </div>
                                                </>
                                            )}
                                        </div>
                                        <div className="flex -space-x-2">
                                            {team.activeTraits.map((t: any) => {
                                                const hi = traitHighlighted(t.key);
                                                const dim = traitDimmed(t.key);
                                                return (
                                                    <span key={t.key} className="relative z-1 inline-flex shrink-0">
                                                        <button
                                                            type="button"
                                                            onMouseEnter={(e) => {
                                                                setBoardHover({ boardIdx: idx, kind: "trait", traitKey: t.key })
                                                                setTraitTooltipHover({
                                                                    traitKey: t.key,
                                                                    boardIdx: idx,
                                                                    placement: "iconRow",
                                                                    anchorRect: e.currentTarget.getBoundingClientRect(),
                                                                })
                                                            }}
                                                            onMouseLeave={() => {
                                                                setTraitTooltipHover(null)
                                                                setBoardHover(null)
                                                            }}
                                                            className={`w-8 h-8 rounded-full border flex items-center justify-center overflow-hidden transition-all duration-150 ${t.unique ? "border-dashed border-fuchsia-400 bg-fuchsia-950" : "border-white/10 bg-gray-900"} ${hi ? "ring-2 ring-amber-400/80 scale-110" : ""} ${dim ? "opacity-35" : "opacity-100"}`}
                                                            title={`${t.name} (${t.count})${t.unique ? " · Unique trait" : ""}`}
                                                        >
                                                            <img src={getImageUrl(t.iconPath)} className="w-5 h-5 object-contain" alt="" />
                                                        </button>
                                                    </span>
                                                );
                                            })}
                                        </div>
                                    </div>

                                    <BoardScoreDetails score={team.score} breakdown={team.scoreBreakdown} />

                                    <div className="grid grid-cols-4 sm:grid-cols-5 md:grid-cols-8 gap-3">
                                        {team.champions.map((champ: any) => {
                                            const borderClass =
                                                champ.cost >= 5
                                                    ? "border-amber-400 shadow-[0_0_10px_rgba(251,191,36,0.3)]"
                                                    : champ.cost === 4
                                                        ? "border-purple-500"
                                                        : champ.cost === 3
                                                            ? "border-blue-500"
                                                            : champ.cost === 2
                                                                ? "border-green-500"
                                                                : "border-gray-500";
                                            const ch = champHighlighted(champ);
                                            const dim = champDimmed(champ);
                                            return (
                                                <div key={champ.key} className="flex flex-col items-center gap-2">
                                                    <button
                                                        type="button"
                                                        aria-label={champ.name}
                                                        aria-describedby={championTooltip?.boardIdx === idx && championTooltip.key === champ.key ? "optimizer-champion-tooltip" : undefined}
                                                        onMouseEnter={(event) => {
                                                            setChampionTooltip({ boardIdx: idx, key: champ.key, champion: champ, anchor: event.currentTarget.getBoundingClientRect() });
                                                            setBoardHover({ boardIdx: idx, kind: "champion", champKey: champ.key })
                                                        }}
                                                        onMouseLeave={() => setChampionTooltip(null)}
                                                        onFocus={(event) => {
                                                            if (event.currentTarget.matches(":focus-visible")) {
                                                                setChampionTooltip({ boardIdx: idx, key: champ.key, champion: champ, anchor: event.currentTarget.getBoundingClientRect() });
                                                            }
                                                        }}
                                                        onBlur={() => setChampionTooltip(null)}
                                                        className={`relative w-full aspect-square rounded-xl overflow-hidden border-2 text-left transition-all duration-150 ${borderClass} ${ch ? "ring-2 ring-amber-300 ring-offset-2 ring-offset-[#16161f] scale-[1.03]" : ""
                                                            } ${dim ? "opacity-40" : "opacity-100"}`}
                                                    >
                                                        <img
                                                            src={getImageUrl(champ.iconPath)}
                                                            alt={champ.name}
                                                            className="w-full h-full object-cover grayscale-[0.2] group-hover:grayscale-0 transition-all"
                                                        />
                                                        {champ.isLocked && <UnlockBadge />}
                                                        {champ.role && (
                                                            <div
                                                                className={`absolute top-1 left-1 px-1 rounded text-[8px] sm:text-[9px] font-bold backdrop-blur-md shadow-md ${
                                                                    champ.role === 'tank'
                                                                        ? 'bg-emerald-950/80 text-emerald-300 border border-emerald-500/30'
                                                                        : champ.role === 'bruiser'
                                                                        ? 'bg-teal-950/80 text-teal-300 border border-teal-500/30'
                                                                        : champ.role === 'support'
                                                                        ? 'bg-blue-950/80 text-blue-300 border border-blue-500/30'
                                                                        : 'bg-rose-950/80 text-rose-300 border border-rose-500/30'
                                                                }`}
                                                            >
                                                                {champ.role === 'tank'
                                                                    ? '🛡️'
                                                                    : champ.role === 'bruiser'
                                                                    ? '🪓'
                                                                    : champ.role === 'support'
                                                                    ? '✨'
                                                                    : '⚔️'}
                                                            </div>
                                                        )}
                                                        {champ.slotCost === 2 && (
                                                            <div
                                                                className="absolute top-1 right-1 px-1 rounded text-[8px] sm:text-[9px] font-bold backdrop-blur-md shadow-md bg-amber-950/80 text-amber-300 border border-amber-500/40"
                                                                aria-label="Takes 2 slots on board"
                                                            >
                                                                2👥
                                                            </div>
                                                        )}
                                                        <div className="absolute bottom-0 left-0 right-0 bg-black/60 backdrop-blur-sm text-[8px] sm:text-[10px] text-center font-bold py-0.5 uppercase truncate px-1 pointer-events-none">
                                                            {champ.name}
                                                        </div>
                                                    </button>
                                                </div>
                                            );
                                        })}
                                    </div>

                                    <div className="mt-6 flex flex-wrap gap-2">
                                        {team.activeTraits.map((t: any) => {
                                            const isMax = t.tier === t.totalTiers;
                                            const isUnique = t.unique;
                                            const isRegion = t.isRegion;
                                            const hi = traitHighlighted(t.key);
                                            const dim = traitDimmed(t.key);

                                            return (
                                                <span key={t.key} className="relative z-1 inline-flex">
                                                    <button
                                                        type="button"
                                                        onMouseEnter={(e) => {
                                                            setBoardHover({ boardIdx: idx, kind: "trait", traitKey: t.key })
                                                            setTraitTooltipHover({
                                                                traitKey: t.key,
                                                                boardIdx: idx,
                                                                placement: "pillRow",
                                                                anchorRect: e.currentTarget.getBoundingClientRect(),
                                                            })
                                                        }}
                                                        onMouseLeave={() => {
                                                            setTraitTooltipHover(null)
                                                            setBoardHover(null)
                                                        }}
                                                        className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-bold transition-all duration-150 border text-left ${
                                                            isUnique
                                                                ? "border-dashed border-fuchsia-400/70 bg-fuchsia-950/80 text-fuchsia-100"
                                                                : isRegion
                                                                    ? "bg-blue-600/20 border-blue-500 text-blue-400"
                                                                    : isMax
                                                                        ? "bg-amber-500 border-amber-400 text-black shadow-[0_0_10px_rgba(251,191,36,0.2)]"
                                                                        : t.tier >= 2
                                                                            ? "bg-gray-800 border-amber-500/50 text-amber-400"
                                                                            : "bg-gray-800 border-white/5 text-gray-400"
                                                            } ${hi ? "ring-2 ring-amber-300 scale-[1.02] shadow-lg" : ""} ${dim ? "opacity-40" : ""}`}
                                                    >
                                                        <div className="relative">
                                                            <img
                                                                src={getImageUrl(t.iconPath)}
                                                                className={`w-4 h-4 object-contain ${
                                                                    isMax && !isUnique
                                                                        ? "brightness-0"
                                                                        : "brightness-110"
                                                                }`}
                                                                alt=""
                                                            />
                                                        </div>
                                                        <div className="flex flex-col leading-none">
                                                            <div className="flex items-center gap-1">
                                                                <span>{t.name}</span>
                                                                {isUnique && <span className="rounded bg-fuchsia-400/15 px-1 text-[8px] uppercase tracking-wide">Unique</span>}
                                                                {isRegion && <span className="text-[8px] bg-blue-500 text-white px-1 rounded">REGION</span>}
                                                            </div>
                                                            {!isUnique && (
                                                                <div className="flex gap-0.5 mt-0.5">
                                                                    {t.allMilestones.map((m: number, mi: number) => (
                                                                        <div
                                                                            key={mi}
                                                                            className={`w-1 h-1 rounded-full ${t.count >= m ? (isMax ? "bg-black" : "bg-amber-400") : "bg-white/10"}`}
                                                                        />
                                                                    ))}
                                                                </div>
                                                            )}
                                                        </div>
                                                        <span className={`ml-1 text-[10px] ${isMax || isUnique ? "opacity-70" : "text-gray-500"}`}>
                                                            {t.count}
                                                        </span>
                                                    </button>
                                                </span>
                                            );
                                        })}
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                </div>
            </main>
            <button
                type="button"
                popoverTarget="optimizer-ai-chat"
                className="fixed bottom-4 right-4 z-40 flex items-center gap-2 rounded-full bg-amber-400 px-4 py-3 text-sm font-bold text-black shadow-lg shadow-black/40 hover:bg-amber-300 sm:bottom-6 sm:right-6"
            >
                <span aria-hidden="true">✨</span> AI Assistant
            </button>
            <section
                id="optimizer-ai-chat"
                popover="auto"
                aria-labelledby="optimizer-ai-title"
                className="fixed inset-auto bottom-[4.5rem] right-4 m-0 h-[min(30rem,calc(100dvh_-_5.5rem))] w-[min(25rem,calc(100vw_-_2rem))] overflow-hidden rounded-2xl border border-amber-400/25 bg-[#16161f] p-0 text-gray-100 shadow-2xl open:flex open:flex-col sm:bottom-20 sm:right-6"
                onToggle={(event) => {
                    if (event.newState === "open" && aiTranscript.current) {
                        aiTranscript.current.scrollTop = aiTranscript.current.scrollHeight;
                    }
                }}
            >
                <header className="flex items-center justify-between gap-2 border-b border-white/10 px-4 py-3">
                    <h2 id="optimizer-ai-title" className="font-bold text-amber-300">AI Assistant</h2>
                    <button type="button" popoverTarget="optimizer-ai-chat" popoverTargetAction="hide"
                        aria-label="Close AI chat" className="rounded-lg px-2 py-1 text-lg leading-none text-gray-300 hover:bg-white/10">×</button>
                </header>
                <div ref={aiTranscript} role="log" aria-label="AI conversation"
                    className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-4 text-sm custom-scrollbar">
                    <p className="max-w-[90%] rounded-xl rounded-tl-sm bg-white/10 px-3 py-2 text-gray-100">
                        Describe a team you want to play. Include a champion, emblem, or level and I’ll generate boards on this page.
                    </p>
                    {aiMessages.length === 0 && (
                        <div className="flex flex-wrap gap-2">
                            {[
                                "Play around Ahri, solid frontline",
                                ...(isSet19 ? [] : ["Bronze for Life level 8 flex"]),
                                "Fast 8 wide flex composition",
                                "Sett carry reroll level 8",
                            ].map((prompt) => (
                                <button key={prompt} type="button" disabled={loading || aiParsing}
                                    onClick={() => handleAiSearch(prompt)}
                                    className="rounded-full border border-white/15 px-2.5 py-1.5 text-xs text-gray-200 hover:border-amber-400/50 hover:text-amber-300 disabled:opacity-50">
                                    {prompt}
                                </button>
                            ))}
                        </div>
                    )}
                    {aiMessages.map((message, index) => (
                        <div key={index} className={`w-fit max-w-[90%] whitespace-pre-wrap break-words rounded-xl px-3 py-2 ${
                            message.role === "user" ? "ml-auto rounded-tr-sm bg-amber-400 text-black" : "rounded-tl-sm bg-white/10 text-gray-100"
                        }`}>
                            <span className="sr-only">{message.role === "user" ? "You: " : "Assistant: "}</span>
                            {message.text}
                            {message.role === "assistant" && message.confidence !== undefined && (
                                <p className="mt-1 text-xs text-gray-300">Confidence: {Math.round(message.confidence * 100)}%</p>
                            )}
                        </div>
                    ))}
                    {aiParsing && <p className="text-xs text-gray-300">Generating team suggestions…</p>}
                </div>
                <form onSubmit={(event) => { event.preventDefault(); void handleAiSearch(); }}
                    className="flex gap-2 border-t border-white/10 p-3">
                    <input
                        type="text"
                        aria-label="Message AI Assistant"
                        placeholder="Describe a team…"
                        value={aiPrompt}
                        onChange={(event) => setAiPrompt(event.target.value)}
                        className="min-w-0 flex-1 rounded-lg border border-white/15 bg-gray-950/60 px-3 py-2 text-base sm:text-sm"
                    />
                    <button type="submit" disabled={aiParsing || loading || !aiPrompt.trim()}
                        className="rounded-lg bg-amber-400 px-3 py-2 text-sm font-bold text-black hover:bg-amber-300 disabled:opacity-50">
                        Send
                    </button>
                </form>
            </section>
            {championTooltip && results && <ChampionResultTooltip champion={championTooltip.champion} anchor={championTooltip.anchor} />}
            {traitTooltipHover && results && (() => {
                const team = results[traitTooltipHover.boardIdx];
                const tr = team?.activeTraits?.find((x: any) => x.key === traitTooltipHover.traitKey);
                if (!team || !tr) return null;
                return (
                    <TraitResultTooltipPortal
                        key={`tt-${traitTooltipHover.boardIdx}-${traitTooltipHover.traitKey}`}
                        t={tr}
                        anchorRect={traitTooltipHover.anchorRect}
                    />
                );
            })()}
        </div>
    );
}

