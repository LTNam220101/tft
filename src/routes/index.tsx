import { useState, useEffect, useMemo, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { createFileRoute } from '@tanstack/react-router'
import { useAction, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { COLLAB_TRAIT_ID, SMEECH_UNLOCK, getChampionSlotCost, getSetLabel } from "../../convex/gameRules";
import { buildTraitTooltipRows } from "../traitTooltip";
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

type ChampionUnlockNote = { name?: string; isLocked?: boolean; unlock?: { level?: number; conditions: Array<string> } };

function championTitle(champ: ChampionUnlockNote): string | undefined {
    if (!champ.isLocked) return champ.name;
    const level = champ.unlock?.level ? ` (Lv.${champ.unlock.level}+)` : "";
    return [`${champ.name ?? "Champion"} — Unlock required${level}`, ...(champ.unlock?.conditions ?? [])].join("\n");
}

function UnlockBadge() {
    return <span aria-hidden="true" className="pointer-events-none absolute bottom-1 right-1 z-[2] rounded bg-gray-950/90 px-1 text-[10px] text-white ring-1 ring-white/20">🔒</span>;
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

    const [selectedEmblemKeys, setSelectedEmblemKeys] = useState<string[]>([]);
    const [selectedChampIds, setSelectedChampIds] = useState<string[]>([]);
    const [blockedChampIds, setBlockedChampIds] = useState<string[]>([]);
    const [teamSize, setTeamSize] = useState(9);
    const [optMode, setOptMode] = useState<"wide" | "deep" | "bronze">("wide");
    const [collabChampionIds, setCollabChampionIds] = useState<Array<string>>([]);
    const [unlockSmeech, setUnlockSmeech] = useState(false);
    const findingSmeech = isSet19 && unlockSmeech;
    const searchLevel = findingSmeech ? SMEECH_UNLOCK.level : teamSize;
    const smeechId = allChampions.find((champ) => champ.key === SMEECH_UNLOCK.championKey)?._id;
    const [selectionFilter, setSelectionFilter] = useState<number | null>(null);
    const [blockFilter, setBlockFilter] = useState<number | null>(null);

    const suggest = useAction(api.optimizer.suggestTeams);
    const parsePrompt = useAction(api.typesafeOptimizer.parseOptimizerPrompt);

    const [aiPrompt, setAiPrompt] = useState("");
    const [aiParsing, setAiParsing] = useState(false);
    const [aiFeedback, setAiFeedback] = useState<{ summary: string; confidence: number } | null>(null);

    const [results, setResults] = useState<any[] | null>(null);
    const [loading, setLoading] = useState(false);

    const handleAiSearch = async (promptText?: string) => {
        const textToParse = (promptText ?? aiPrompt).trim();
        if (!textToParse) return;
        setAiParsing(true);
        setAiFeedback(null);
        try {
            const parsed = await parsePrompt({ prompt: textToParse });
            const forcedIds = findingSmeech ? parsed.mustHaveChampIds.filter((id) => id !== smeechId) : parsed.mustHaveChampIds;
            const parsedMode = isSet19 && parsed.mode === "bronze" ? "wide" : parsed.mode;
            setSelectedChampIds(forcedIds);
            setSelectedEmblemKeys(parsed.emblemIds);
            setTeamSize(parsed.teamSize);
            setOptMode(parsedMode);
            setAiFeedback({
                summary: parsed.summary,
                confidence: parsed.confidence,
            });

            setLoading(true);
            setResults(null);
            const res = await suggest({
                emblemIds: parsed.emblemIds,
                teamSize: findingSmeech ? SMEECH_UNLOCK.level : parsed.teamSize,
                mode: parsedMode,
                mustHaveChampIds: forcedIds,
                blockedChampIds: [],
                collabChampionIds: isSet19 ? collabChampionIds : undefined,
                unlockSmeech: findingSmeech,
            });
            setResults(res);
        } catch (err) {
            console.error("AI Search failed:", err);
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

    useEffect(() => {
        if (!traitTooltipHover) return;
        const clear = () => setTraitTooltipHover(null);
        window.addEventListener("scroll", clear, true);
        window.addEventListener("resize", clear);
        return () => {
            window.removeEventListener("scroll", clear, true);
            window.removeEventListener("resize", clear);
        };
    }, [traitTooltipHover]);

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

    const addEmblem = (key: string) => {
        setSelectedEmblemKeys(prev => [...prev, key]);
    };

    const removeEmblem = (key: string) => {
        setSelectedEmblemKeys(prev => {
            const index = prev.lastIndexOf(key);
            if (index === -1) return prev;
            const next = [...prev];
            next.splice(index, 1);
            return next;
        });
    };

    const getEmblemCount = (key: string) => {
        return selectedEmblemKeys.filter(k => k === key).length;
    };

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
            const res = await suggest({
                emblemIds: selectedEmblemKeys,
                teamSize: searchLevel,
                mode: optMode,
                mustHaveChampIds: selectedChampIds,
                blockedChampIds: blockedChampIds,
                collabChampionIds: isSet19 ? collabChampionIds : undefined,
                unlockSmeech: findingSmeech,
            });
            setResults(res);
        } catch (e) {
            console.error(e);
        } finally {
            setLoading(false);
        }
    };

    const filteredSelectionChamps = selectionFilter
        ? allChampions.filter(c => c.cost === selectionFilter)
        : allChampions;

    const filteredBlockChamps = blockFilter
        ? allChampions.filter(c => c.cost === blockFilter)
        : allChampions;

    return (
        <div className="min-h-screen bg-[#0a0a0f] text-gray-100 font-sans p-4 md:p-8">
            <header className="max-w-6xl mx-auto mb-10 text-center">
                <h1 className="text-4xl md:text-6xl font-black bg-gradient-to-r from-yellow-400 via-amber-500 to-amber-700 bg-clip-text text-transparent mb-4 tracking-tight">
                    {getSetLabel(activeSet?.setKey).toUpperCase()} OPTIMIZER
                </h1>
                <p className="text-gray-400 text-lg max-w-2xl mx-auto mb-6">
                    Select your emblems and discover the most powerful board combinations.
                </p>
                {isSet19 && (
                    <p className="mb-5 text-sm text-amber-200/80">
                        Prismatic Tour preview: champions are evaluated at 1★. Choose this game's Collab champions below. Sona's chosen band, Seraphine evolutions and Prismatic quests are not simulated.
                    </p>
                )}

                {/* AI Natural Language Prompt Search */}
                <div className="max-w-3xl mx-auto bg-gradient-to-b from-[#1c1b2b] to-[#12121c] p-4 rounded-2xl border border-amber-500/30 shadow-2xl backdrop-blur-md">
                    <form
                        onSubmit={(e) => {
                            e.preventDefault();
                            handleAiSearch();
                        }}
                        className="flex flex-col sm:flex-row gap-3"
                    >
                        <div className="relative flex-1">
                            <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-amber-400 font-bold text-sm">
                                ✨ AI
                            </span>
                            <input
                                type="text"
                                value={aiPrompt}
                                onChange={(e) => setAiPrompt(e.target.value)}
                                placeholder="Enter a prompt (e.g. 'Play around Ahri, tanky frontline' or 'Fast 8 wide flex')..."
                                className="w-full pl-12 pr-4 py-3 bg-[#0c0c14] border border-white/10 rounded-xl text-sm text-gray-200 placeholder-gray-500 focus:outline-none focus:border-amber-400 focus:ring-1 focus:ring-amber-400 transition"
                            />
                        </div>
                        <button
                            type="submit"
                            disabled={aiParsing || loading}
                            className="px-6 py-3 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-black font-bold text-sm rounded-xl transition shadow-lg disabled:opacity-50 flex items-center justify-center gap-2 shrink-0 cursor-pointer"
                        >
                            {aiParsing ? (
                                <>
                                    <span className="w-4 h-4 border-2 border-black border-t-transparent rounded-full animate-spin" />
                                    <span>Analyzing...</span>
                                </>
                            ) : (
                                <>
                                    <span>AI Suggest</span>
                                    <span>→</span>
                                </>
                            )}
                        </button>
                    </form>

                    {/* Quick Suggestions Chips */}
                    <div className="flex flex-wrap items-center gap-2 mt-3 pt-3 border-t border-white/5 text-xs text-gray-400">
                        <span className="text-gray-500">Quick suggestions:</span>
                        {[
                            "Play around Ahri, solid frontline",
                            ...(isSet19 ? [] : ["Bronze for Life level 8 flex"]),
                            "Fast 8 wide flex composition",
                            "Sett carry reroll level 8",
                        ].map((chip) => (
                            <button
                                key={chip}
                                type="button"
                                onClick={() => {
                                    setAiPrompt(chip);
                                    handleAiSearch(chip);
                                }}
                                className="px-2.5 py-1 rounded-full bg-white/5 hover:bg-amber-500/20 hover:text-amber-300 border border-white/10 transition cursor-pointer"
                            >
                                {chip}
                            </button>
                        ))}
                    </div>

                    {/* AI Feedback Badge */}
                    {aiFeedback && (
                        <div className="mt-3 p-2.5 bg-amber-500/10 border border-amber-500/20 rounded-xl text-xs text-amber-200 flex items-center justify-between">
                            <span className="flex items-center gap-2 font-mono">
                                <span>🎯</span>
                                <span>{aiFeedback.summary}</span>
                            </span>
                            <span className="text-[10px] text-amber-400 font-semibold bg-amber-500/20 px-2 py-0.5 rounded">
                                Confidence: {(aiFeedback.confidence * 100).toFixed(0)}%
                            </span>
                        </div>
                    )}
                </div>
            </header>

            <main className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-3 gap-8">
                {/* Selection Column */}
                <div className="lg:col-span-1 space-y-8 h-screen overflow-scroll lg:sticky top-0 custom-scrollbar">
                    <div className="bg-[#16161f] p-6 rounded-2xl border border-white/5 shadow-2xl space-y-8">
                        <section>
                            <div className="flex justify-between items-center mb-4">
                                <h2 className="text-xl font-bold flex items-center gap-2">
                                    <span className="w-2 h-6 bg-amber-500 rounded-full"></span>
                                    Select Emblems
                                </h2>
                                <div className="flex gap-2 items-center">
                                    {selectedEmblemKeys.length > 0 && (
                                        <button
                                            onClick={() => setSelectedEmblemKeys([])}
                                            className="text-xs text-gray-500 hover:text-amber-500 underline uppercase tracking-widest"
                                        >
                                            Clear
                                        </button>
                                    )}
                                </div>
                            </div>
                            <div className="grid grid-cols-4 sm:grid-cols-5 md:grid-cols-6 lg:grid-cols-4 gap-3 max-h-64 overflow-y-auto pr-2 custom-scrollbar">
                                {emblems.map(emblem => {
                                    const count = getEmblemCount(emblem.key!);
                                    return (
                                        <div key={emblem.key} className="relative group">
                                            <button
                                                onClick={() => addEmblem(emblem.key!)}
                                                className={`w-full p-1 rounded-lg transition-all transform active:scale-95 ${count > 0 ? 'ring-2 ring-amber-500 bg-amber-500/20' : 'bg-gray-800/50 hover:bg-gray-700'
                                                    }`}
                                                title={emblem.name}
                                            >
                                                <img
                                                    src={getImageUrl(emblem.iconPath)}
                                                    alt={emblem.name}
                                                    className="w-full aspect-square rounded shadow-lg"
                                                />
                                            </button>

                                            {count > 0 && (
                                                <>
                                                    <div className="absolute -top-2 -right-2 bg-amber-500 text-black rounded-full min-w-[20px] h-5 px-1 flex items-center justify-center font-black text-[12px] shadow-lg border-2 border-[#16161f] pointer-events-none">
                                                        {count}
                                                    </div>
                                                    <button
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            removeEmblem(emblem.key!);
                                                        }}
                                                        className="absolute -bottom-1 -left-1 bg-red-500 text-white rounded-full w-5 h-5 flex items-center justify-center font-bold text-xs shadow-lg hover:bg-red-600 transition-colors border-2 border-[#16161f]"
                                                    >
                                                        -
                                                    </button>
                                                </>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        </section>

                        <section className="relative">
                            <div className="flex items-center justify-between mb-4">
                                <h2 className="text-xl font-bold flex items-center gap-2">
                                    <span className={`w-2 h-6 rounded-full transition-colors ${
                                        optMode === "bronze" ? "bg-amber-600" : optMode === "deep" ? "bg-amber-500" : "bg-blue-500"
                                    }`}></span>
                                    Search Strategy
                                </h2>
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
                            <h2 className="text-xl font-bold mb-4 flex items-center gap-2">
                                <span className="w-2 h-6 bg-amber-500 rounded-full"></span>
                                Team Size
                            </h2>
                            <div className="flex gap-2">
                                {[7, 8, 9, 10].map(size => (
                                    <button
                                        key={size}
                                        onClick={() => setTeamSize(size)}
                                        disabled={findingSmeech}
                                        className={`flex-1 py-3 rounded-xl font-bold transition-all disabled:cursor-default ${searchLevel === size
                                            ? 'bg-amber-500 text-black shadow-lg shadow-amber-500/20'
                                            : 'bg-gray-800 text-gray-400 hover:bg-gray-700'
                                            }`}
                                    >
                                        Lv.{size}
                                    </button>
                                ))}
                            </div>
                        </section>

                        <div>
                            <button
                                onClick={handleOptimize}
                                disabled={loading}
                                className={`w-full py-4 bg-gradient-to-br font-black text-xl rounded-2xl shadow-xl transition-all disabled:opacity-50 active:scale-95 from-amber-400 to-amber-600 text-black shadow-amber-500/20 hover:from-amber-300 hover:to-amber-500 cursor-pointer`}
                            >
                                {loading ? "SEARCHING..." : "GENERATE TEAMS"}
                            </button>
                        </div>
                    </div>

                    {/* Champion Selection */}
                    <div className="bg-[#16161f] p-6 rounded-2xl border border-white/5 shadow-2xl space-y-6">
                        <section>
                            <div className="flex justify-between items-center mb-4">
                                <h2 className="text-xl font-bold flex items-center gap-2">
                                    <span className="w-2 h-6 bg-purple-500 rounded-full"></span>
                                    Champion Select
                                </h2>
                                {selectedChampIds.length > 0 && (
                                    <button
                                        onClick={() => setSelectedChampIds([])}
                                        className="text-xs text-gray-500 hover:text-purple-500 underline uppercase tracking-widest"
                                    >
                                        Clear ({selectedChampIds.length})
                                    </button>
                                )}
                            </div>
                            <p className="text-xs text-gray-400 mb-4 px-1 leading-relaxed">
                                Forced include: {selectedChampIds.length} units ({selectedChampSlots} / {searchLevel} slots). These units will be prioritized in the search.
                            </p>

                            <div className="flex flex-wrap gap-1 mb-4">
                                <button
                                    onClick={() => setSelectionFilter(null)}
                                    className={`px-3 py-1 rounded-full text-[10px] font-bold border transition-all ${selectionFilter === null ? 'bg-white/10 border-white/20 text-white' : 'border-white/5 text-gray-500 hover:text-gray-300'}`}
                                >
                                    ALL
                                </button>
                                {championCosts.map(cost => (
                                    <button
                                        key={cost}
                                        onClick={() => setSelectionFilter(cost)}
                                        className={`px-3 py-1 rounded-full text-[10px] font-bold border transition-all ${selectionFilter === cost ? 'bg-white/10 border-white/20 text-white' : 'border-white/5 text-gray-500 hover:text-gray-300'}`}
                                    >
                                        ${cost}
                                    </button>
                                ))}
                            </div>

                            <div className="grid grid-cols-4 sm:grid-cols-5 md:grid-cols-6 lg:grid-cols-4 gap-2 max-h-64 overflow-y-auto pr-2 custom-scrollbar">
                                {filteredSelectionChamps.map(champ => {
                                    const isSelected = selectedChampIds.includes(champ._id);
                                    const isBlocked = blockedChampIds.includes(champ._id);

                                    return (
                                        <button
                                            key={champ.key}
                                            onClick={() => toggleChamp(champ._id)}
                                            className={`relative p-0.5 rounded-lg transition-all group ${isSelected ? 'ring-2 ring-purple-500 bg-purple-500/10 shadow-lg' : isBlocked ? 'opacity-20 grayscale cursor-not-allowed' : 'opacity-60 hover:opacity-100'}`}
                                            disabled={findingSmeech && champ._id === smeechId}
                                            title={championTitle(champ)}
                                            aria-label={championTitle(champ)}
                                        >
                                            <img
                                                src={getImageUrl(champ.iconPath)}
                                                alt={champ.name}
                                                className="w-full aspect-square rounded object-cover"
                                            />
                                            {champ.isLocked && <UnlockBadge />}
                                            {isSelected && (
                                                <div className="absolute -top-1 -right-1 bg-purple-500 text-white rounded-full w-4 h-4 flex items-center justify-center shadow-lg border-2 border-[#16161f]">
                                                    <span className="text-[8px]">★</span>
                                                </div>
                                            )}
                                        </button>
                                    );
                                })}
                            </div>
                        </section>

                        {isSet19 && (
                            <section className="border-t border-white/5 pt-5">
                                <div className="mb-2 flex items-center justify-between">
                                    <h2 className="text-lg font-bold text-cyan-200">Collab Champions</h2>
                                    {collabChampionIds.length > 0 && (
                                        <button type="button" disabled={loading || aiParsing} onClick={() => { setCollabChampionIds([]); setResults(null); }} className="text-xs text-gray-400 underline hover:text-white">
                                            Clear ({collabChampionIds.length})
                                        </button>
                                    )}
                                </div>
                                <p className="mb-3 text-xs text-gray-400">Select the champions who gained Collab this game. This adds the trait without forcing them onto your team.</p>
                                <div className="grid max-h-48 grid-cols-5 gap-2 overflow-y-auto pr-1 custom-scrollbar">
                                    {allChampions.filter((champ) => !champ.traits?.some((trait) => trait.id === COLLAB_TRAIT_ID)).map((champ) => {
                                        const selected = collabChampionIds.includes(champ._id);
                                        return (
                                            <button key={champ._id} type="button" aria-label={champ.name} title={championTitle(champ)} aria-pressed={selected}
                                                disabled={loading || aiParsing}
                                                className={`min-w-0 rounded-lg border p-0.5 text-[10px] ${selected ? "border-cyan-400 bg-cyan-500/20 text-white" : "border-white/10 text-gray-400 hover:border-cyan-500/50"}`}
                                                onClick={() => {
                                                    setCollabChampionIds((ids) => selected ? ids.filter((id) => id !== champ._id) : [...ids, champ._id]);
                                                    setResults(null);
                                                }}>
                                                <img src={getImageUrl(champ.iconPath)} alt="" loading="lazy" className="aspect-square w-full rounded object-cover" />
                                                <span className="block truncate">{champ.name}</span>
                                            </button>
                                        );
                                    })}
                                </div>
                            </section>
                        )}

                        <div className="h-[1px] bg-white/5 w-full"></div>

                        <section>
                            <div className="flex justify-between items-center mb-4">
                                <h2 className="text-xl font-bold flex items-center gap-2">
                                    <span className="w-2 h-6 bg-red-500 rounded-full"></span>
                                    Champion Block
                                </h2>
                                {blockedChampIds.length > 0 && (
                                    <button
                                        onClick={() => setBlockedChampIds([])}
                                        className="text-xs text-gray-500 hover:text-red-500 underline uppercase tracking-widest"
                                    >
                                        Clear ({blockedChampIds.length})
                                    </button>
                                )}
                            </div>
                            <p className="text-xs text-gray-400 mb-4 px-1 leading-relaxed">
                                Blacklisted: {blockedChampIds.length}. These units will NEVER appear in the suggested teams.
                            </p>

                            <div className="flex flex-wrap gap-1 mb-4">
                                <button
                                    onClick={() => setBlockFilter(null)}
                                    className={`px-3 py-1 rounded-full text-[10px] font-bold border transition-all ${blockFilter === null ? 'bg-white/10 border-white/20 text-white' : 'border-white/5 text-gray-500 hover:text-gray-300'}`}
                                >
                                    ALL
                                </button>
                                {championCosts.map(cost => (
                                    <button
                                        key={cost}
                                        onClick={() => setBlockFilter(cost)}
                                        className={`px-3 py-1 rounded-full text-[10px] font-bold border transition-all ${blockFilter === cost ? 'bg-white/10 border-white/20 text-white' : 'border-white/5 text-gray-500 hover:text-gray-300'}`}
                                    >
                                        ${cost}
                                    </button>
                                ))}
                            </div>

                            <div className="grid grid-cols-4 sm:grid-cols-5 md:grid-cols-6 lg:grid-cols-4 gap-2 max-h-64 overflow-y-auto pr-2 custom-scrollbar">
                                {filteredBlockChamps.map(champ => {
                                    const isBlocked = blockedChampIds.includes(champ._id);
                                    const isSelected = selectedChampIds.includes(champ._id);

                                    return (
                                        <button
                                            key={champ.key}
                                            onClick={() => toggleBlockChamp(champ._id)}
                                            className={`relative p-0.5 rounded-lg transition-all group ${isBlocked ? 'ring-2 ring-red-500 bg-red-500/20 grayscale-0' : isSelected ? 'opacity-20 grayscale cursor-not-allowed' : 'opacity-60 grayscale hover:grayscale-0 hover:opacity-100'}`}
                                            title={championTitle(champ)}
                                            aria-label={championTitle(champ)}
                                        >
                                            <img
                                                src={getImageUrl(champ.iconPath)}
                                                alt={champ.name}
                                                className="w-full aspect-square rounded object-cover"
                                            />
                                            {champ.isLocked && <UnlockBadge />}
                                            {isBlocked && (
                                                <div className="absolute -top-1 -right-1 bg-red-500 text-white rounded-full w-4 h-4 flex items-center justify-center shadow-lg border-2 border-[#16161f]">
                                                    <span className="text-[10px] font-bold">✕</span>
                                                </div>
                                            )}
                                        </button>
                                    );
                                })}
                            </div>
                        </section>
                    </div>
                </div>

                {/* Results Column */}
                <div className="lg:col-span-2 space-y-6">
                    {!results && !loading && (
                        <div className="flex flex-col items-center justify-center h-[500px] text-gray-500 bg-[#16161f]/50 border-2 border-dashed border-white/5 rounded-3xl">
                            <div className="text-6xl mb-4">🔮</div>
                            <p className="text-xl font-medium">Select items and click Generate</p>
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
                                }}
                            >
                                <div className="p-6">
                                    <div className="flex justify-between items-center mb-6">
                                        <div className="flex items-center gap-3 flex-wrap">
                                            <span className="text-gray-500 font-mono text-sm uppercase tracking-widest">Board #{idx + 1}</span>
                                            <span className="h-4 w-[1px] bg-white/10"></span>
                                            <span className="text-amber-400 font-bold tracking-tight">POWER: {Math.round(team.score)}</span>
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
                                                        title={championTitle(champ)}
                                                        aria-label={championTitle(champ)}
                                                        onMouseEnter={() => {
                                                            setBoardHover({ boardIdx: idx, kind: "champion", champKey: champ.key })
                                                        }}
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
                                                                title={
                                                                    champ.role === 'tank'
                                                                        ? 'Tank'
                                                                        : champ.role === 'bruiser'
                                                                        ? 'Bruiser'
                                                                        : champ.role === 'support'
                                                                        ? 'Support'
                                                                        : 'Carry'
                                                                }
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
                                                                title="Takes 2 slots on board"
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

