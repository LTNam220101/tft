import { useEffect, useMemo, useState } from "react";
import { Page, PageHeader } from "~/ui/primitives";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { Doc } from "../../convex/_generated/dataModel";
import type { Cost, RollRules, Star } from "~/rollGame/engine";
import type { RollOddsInput, RollOddsPlan, RollOddsResult, SplitRollOddsPlan } from "~/rollGame/odds";
import { COST_COLOR } from "~/arena/theme";
import { decodeComp } from "~/rollGame/compParam";
import { BUY_XP_AMOUNT, BUY_XP_COST, MAX_LEVEL, REROLL_COST, copiesOf, getPoolSize, getRollRules, getShopTier } from "~/rollGame/engine";
import { ROLL_ODDS_MAX_TARGETS } from "~/rollGame/odds";

const TITLE = "TFT Roll Odds Calculator — T-Flex-T";
const DESCRIPTION = "Compare rolling now, leveling first, or rolling for key upgrades before buying XP.";

type RollSearch = { comp?: string; gold?: number; level?: number; xp?: number };

function integerInRange(value: unknown, min: number, max: number) {
    return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max ? value : undefined;
}

export const Route = createFileRoute("/roll-odds")({
    head: () => ({
        meta: [{ title: TITLE }, { name: "description", content: DESCRIPTION }],
        links: [{ rel: "canonical", href: "https://tflext.gnoulman.com/roll-odds" }],
    }),
    validateSearch: (search: Record<string, unknown>): RollSearch => {
        const { comp, gold, level, xp } = search;
        return {
            comp: typeof comp === "string" ? comp : undefined,
            gold: integerInRange(gold, 0, 500),
            level: integerInRange(level, 1, MAX_LEVEL),
            xp: integerInRange(xp, 0, Number.MAX_SAFE_INTEGER),
        };
    },
    component: RollOddsPage,
});

const INPUT = "tf-input mt-1 block min-w-0 text-base disabled:opacity-50";
const PANEL = "tf-panel";
const SECONDARY = "tf-button";
const ROW_ACTION = "min-h-8 min-w-8 rounded-md border border-white/15 px-1.5 text-xs font-semibold enabled:hover:bg-white/10 disabled:opacity-30";
const TIERS = [1, 2, 3, 4, 5] as const;
const tierName = (tier: number) => tier === 5 ? "Legendary" : `${tier}-cost`;

type Pools = [number, number, number, number, number];
type Target = { key: string; star: Star; owned: number; contested: number };
type Champion = { key: string; name: string; cost: Cost; isLocked?: boolean };
type Catalog = { byKey: ReadonlyMap<string, Champion>; byCost: ReadonlyMap<Cost, Array<Champion>>; regularPools: Pools };
type OddsRequest = { input: RollOddsInput };

function buildCatalog(champions: ReadonlyArray<Doc<"champions">>, rules: RollRules): Catalog {
    const variants = new Map<string, Array<Champion & { traitsLabel?: string }>>();
    const regularPools: Pools = [0, 0, 0, 0, 0];
    for (const { key, name, cost, isLocked, traits } of champions) {
        if (!key || !name || !cost || !Number.isInteger(cost) || cost < 1 || cost > rules.maxCost) continue;
        if (isLocked && !rules.postUnlockTargets) continue;
        const entry = { key, name, cost: cost as Cost, isLocked, traitsLabel: traits?.map((trait) => trait.name).join(", ") };
        const group = variants.get(name);
        if (group) group.push(entry);
        else variants.set(name, [entry]);
        if (!isLocked) regularPools[getShopTier(entry.cost) - 1] += getPoolSize(entry.cost);
    }
    const entries: Array<Champion> = [];
    for (const group of variants.values()) {
        for (const { key, name, cost, isLocked, traitsLabel } of group) {
            const suffix = traitsLabel && group.every((variant) =>
                variant.key === key || variant.traitsLabel !== traitsLabel) ? traitsLabel : key;
            entries.push({ key, name: group.length > 1 ? `${name} (${suffix})` : name, cost, isLocked });
        }
    }
    entries.sort((a, b) => a.cost - b.cost || a.name.localeCompare(b.name));
    const byKey = new Map<string, Champion>();
    const byCost = new Map<Cost, Array<Champion>>();
    for (const entry of entries) {
        byKey.set(entry.key, entry);
        const group = byCost.get(entry.cost);
        if (group) group.push(entry);
        else byCost.set(entry.cost, [entry]);
    }
    return { byKey, byCost, regularPools };
}

function CountField({ label, accessibleLabel, max, value, onChange, disabled }: {
    label: string;
    accessibleLabel?: string;
    max: number;
    value: number;
    onChange: (value: number) => void;
    disabled?: boolean;
}) {
    return (
        <label className="block min-w-0 text-sm text-gray-300">
            {label}
            <input
                type="number"
                inputMode="numeric"
                min={0}
                max={max}
                value={value}
                aria-label={accessibleLabel}
                onChange={(event) => onChange(Math.max(0, Math.min(max, Math.floor(event.target.valueAsNumber || 0))))}
                disabled={disabled}
                className={INPUT}
            />
        </label>
    );
}

const percent = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 2 });

function formatOdds(hits: number, trials: number) {
    const chance = hits / trials;
    if (chance > 0 && chance < 0.0001) return "<0.01%";
    if (chance > 0.9999 && chance < 1) return ">99.99%";
    return percent.format(chance);
}

function PlanCard({ title, plan, targetCount, gold, split }: {
    title: string;
    plan: RollOddsPlan | null;
    targetCount: number;
    gold: number;
    split?: SplitRollOddsPlan;
}) {
    return (
        <section className={PANEL}>
            <h3 className="font-bold text-white">
                {title}{plan && <span className="font-normal text-gray-400"> · Level {plan.level}</span>}
            </h3>
            {!plan ? <p className="mt-2 text-sm text-gray-400">Already at the level cap.</p>
                : plan.trials === 0 ? <p className="mt-2 text-sm text-amber-200">Not enough gold to buy XP ({plan.xpGold}g needed).</p>
                : <>
                    <p className="mt-2 text-3xl font-black tabular-nums text-amber-300">{formatOdds(plan.completedCounts[targetCount], plan.trials)}</p>
                    <p className="text-sm text-gray-300">All targets</p>
                    {split ? <>
                        <p className="mt-3 text-sm text-gray-300">Hit all early targets before leveling: <strong className="tabular-nums text-amber-300">{formatOdds(split.earlyHits, plan.trials)}</strong></p>
                        <p className="mt-1 text-sm text-gray-400">Up to {split.spendCap}g before leveling · {split.xpGold}g reserved for XP · {split.averageGoldAfterXp.toFixed(1)}g left on average for the second roll.</p>
                    </> : <p className="mt-3 text-sm text-gray-400">{gold - plan.xpGold}g for refreshes and purchases{plan.xpGold > 0 && ` after ${plan.xpGold}g for XP`}</p>}
                    {targetCount > 1 && <>
                        <p className="mt-1 text-sm text-gray-400">
                            At least one target: <strong className="tabular-nums text-gray-200">{formatOdds(plan.trials - plan.completedCounts[0], plan.trials)}</strong>
                        </p>
                        <details className="mt-3 border-t border-white/10 pt-3 text-sm">
                            <summary className="cursor-pointer font-semibold text-gray-200">Goals completed distribution</summary>
                            <dl className="mt-2 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-gray-300">
                                {plan.completedCounts.map((hits, count) => (
                                    <div key={count} className="contents">
                                        <dt>{count} of {targetCount}</dt>
                                        <dd className="text-right tabular-nums">{formatOdds(hits, plan.trials)}</dd>
                                    </div>
                                ))}
                            </dl>
                        </details>
                    </>}
                </>}
        </section>
    );
}

function RollOddsPage() {
    const activeSet = useQuery(api.sets.getActive);
    const { comp, gold, level, xp } = Route.useSearch();
    return (
        <Page>
            <PageHeader eyebrow="Calculate · Shop odds" title="TFT Roll Odds"
                description={`${DESCRIPTION} Enter your shop and lobby state manually.`} />
            {activeSet === undefined ? <p className="text-sm text-gray-400">Loading active set…</p>
                : activeSet ? <SetCalculator key={JSON.stringify([activeSet.setKey, comp, gold, level, xp])} setKey={activeSet.setKey} seed={{ comp, gold, level, xp }} />
                : <p className="text-sm text-gray-400">No active set configured.</p>}
            <nav aria-label="Team tools" className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold text-amber-400">
                <Link to="/builder" className="hover:text-amber-200">Team Builder</Link>
                <Link to="/roll" className="hover:text-amber-200">Comp Roll Simulator</Link>
                <Link to="/economy" className="hover:text-amber-200">Economy Planner</Link>
            </nav>
        </Page>
    );
}

function SetCalculator({ setKey, seed }: { setKey: string; seed: RollSearch }) {
    const champions = useQuery(api.queries.listChampions, { setKey });
    const rules = getRollRules(setKey);
    const catalog = useMemo(() => champions && buildCatalog(champions, rules), [champions, rules]);
    if (!catalog) return <p className="text-sm text-gray-400">Loading champions…</p>;
    if (catalog.byKey.size === 0) return <p className="text-sm text-gray-400">No rollable champions are available in this set.</p>;
    return <Calculator catalog={catalog} rules={rules} seed={seed} />;
}

function Calculator({ catalog, rules, seed }: { catalog: Catalog; rules: RollRules; seed: RollSearch }) {
    const [targets, setTargets] = useState<Array<Target>>(() => decodeComp(seed.comp)
        .filter(({ key }) => catalog.byKey.has(key))
        .slice(0, ROLL_ODDS_MAX_TARGETS)
        .map(({ key, star }) => ({ key, star: star === 3 ? 3 : star === 2 ? 2 : 1, owned: 0, contested: 0 })));
    const [picker, setPicker] = useState("");
    const [level, setLevel] = useState(seed.level ?? 7);
    const [xp, setXp] = useState(() => integerInRange(seed.xp, 0, (rules.xpToNext[level] ?? 1) - 1) ?? 0);
    const [gold, setGold] = useState(seed.gold ?? 50);
    const [splitEnabled, setSplitEnabled] = useState(false);
    const [earlyGold, setEarlyGold] = useState(12);
    const [earlyTargets, setEarlyTargets] = useState(1);
    const xpToNext = level < MAX_LEVEL ? rules.xpToNext[level] : undefined;
    const xpGold = xpToNext === undefined ? null : Math.ceil((xpToNext - xp) / BUY_XP_AMOUNT) * BUY_XP_COST;
    const earlyBudget = xpGold !== null && gold >= xpGold ? gold - xpGold : null;
    const [otherRemoved, setOtherRemoved] = useState<Pools>([0, 0, 0, 0, 0]);
    const [request, setRequest] = useState<OddsRequest | null>(null);
    const [response, setResponse] = useState<{ request: OddsRequest; result: RollOddsResult | null } | null>(null);

    const { selected, selectedKeys, otherPool, activeTiers } = useMemo(() => {
        const entries = [];
        const keys = new Set<string>();
        const pools: Pools = [...catalog.regularPools];
        const tiers = new Set<number>();
        for (const target of targets) {
            const champion = catalog.byKey.get(target.key);
            if (!champion) continue;
            const tier = getShopTier(champion.cost);
            const poolSize = getPoolSize(champion.cost);
            const owned = Math.min(target.owned, poolSize);
            const contested = Math.min(target.contested, poolSize - owned);
            entries.push({ target: { ...target, owned, contested }, champion, poolSize });
            keys.add(champion.key);
            tiers.add(tier);
            if (!champion.isLocked) pools[tier - 1] -= poolSize;
        }
        return { selected: entries, selectedKeys: keys, otherPool: pools, activeTiers: TIERS.filter((tier) => tiers.has(tier)) };
    }, [catalog, targets]);
    const input = useMemo<RollOddsInput | null>(() => {
        if (selected.length === 0) return null;
        const otherAvailable: Pools = [...otherPool];
        for (const tier of activeTiers) {
            const index = tier - 1;
            otherAvailable[index] -= Math.min(otherRemoved[index], otherPool[index]);
        }
        return {
            rules, level, xp, gold, otherAvailable,
            split: splitEnabled && earlyBudget !== null ? {
                spendCap: Math.min(earlyGold, earlyBudget), priorityTargets: Math.min(earlyTargets, selected.length),
            } : undefined,
            targets: selected.map(({ target: { star, owned, contested }, champion }) => ({ cost: champion.cost, star, owned, contested })),
        };
    }, [activeTiers, selected, otherPool, otherRemoved, rules, level, xp, gold, splitEnabled, earlyBudget, earlyGold, earlyTargets]);

    // A request belongs to this exact input snapshot. Edits hide old output immediately
    // and terminate the worker, including when a URL prefill remounts the form.
    const activeRequest = request?.input === input ? request : null;
    const reply = response?.request === activeRequest ? response : null;
    const calculating = activeRequest !== null && !reply;
    const result = reply?.result;
    useEffect(() => {
        if (!activeRequest) return;
        let worker: Worker | undefined;
        let finished = false;
        const finish = (output: RollOddsResult | null) => {
            if (finished) return;
            finished = true;
            worker?.terminate();
            worker = undefined;
            setResponse({ request: activeRequest, result: output });
        };
        try {
            worker = new Worker(new URL("../rollGame/odds.worker.ts", import.meta.url), { type: "module" });
            worker.onmessage = (event: MessageEvent<RollOddsResult>) => finish(event.data);
            worker.onerror = () => finish(null);
            worker.onmessageerror = () => finish(null);
            worker.postMessage(activeRequest.input);
        } catch {
            finish(null);
        }
        return () => {
            finished = true;
            worker?.terminate();
        };
    }, [activeRequest]);

    const atTargetLimit = selected.length >= ROLL_ODDS_MAX_TARGETS;
    const pick = catalog.byKey.get(picker);
    const canAdd = !atTargetLimit && pick !== undefined && !selectedKeys.has(pick.key);

    function setTierRemoved(tier: number, value: number) {
        setOtherRemoved((current) => {
            if (current[tier - 1] === value) return current;
            const next: Pools = [...current];
            next[tier - 1] = value;
            return next;
        });
    }

    function addTarget() {
        if (!canAdd) return;
        if (!pick.isLocked) {
            const tier = getShopTier(pick.cost);
            setTierRemoved(tier, Math.min(otherRemoved[tier - 1], otherPool[tier - 1] - getPoolSize(pick.cost)));
        }
        setTargets([...selected.map(({ target }) => target), { key: pick.key, star: 2, owned: 0, contested: 0 }]);
        setPicker("");
    }

    function editTarget(target: Target, patch: Partial<Omit<Target, "key">>) {
        setTargets((current) => current.map((entry) => entry.key === target.key ? { ...target, ...patch } : entry));
    }

    function moveTarget(from: number, to: number) {
        const next = selected.map(({ target }) => target);
        [next[from], next[to]] = [next[to], next[from]];
        setTargets(next);
    }

    return (
        <div className="space-y-4">
            <form className="space-y-4" onSubmit={(event) => {
                event.preventDefault();
                if (input && !calculating && !result) setRequest({ input });
            }}>
                <section aria-label="Roll budget" className={PANEL}>
                    <h2 className="font-bold text-white">Roll budget <span className="ml-1 text-xs font-normal text-gray-400">{rules.name} shop rules</span></h2>
                    <div className="mt-3 grid gap-3 sm:grid-cols-3">
                        <CountField label="Starting gold" max={500} value={gold} onChange={setGold} />
                        <label className="text-sm text-gray-300">
                            Current level
                            <select className={INPUT} value={level} onChange={(event) => {
                                setLevel(Number(event.target.value));
                                setXp(0);
                            }}>
                                {Object.keys(rules.shopOdds).map((option) => <option key={option} value={option}>{option}</option>)}
                            </select>
                        </label>
                        <CountField label={xpToNext === undefined ? "XP (level cap)" : `XP toward next level (out of ${xpToNext})`}
                            max={xpToNext === undefined ? 0 : xpToNext - 1} value={xp} onChange={setXp} disabled={xpToNext === undefined} />
                    </div>
                </section>

                <section aria-label="Target champions" className={PANEL}>
                    <h2 className="font-bold text-white">Target champions <span className="ml-1 text-xs font-normal tabular-nums text-gray-400">{selected.length}/{ROLL_ODDS_MAX_TARGETS}</span></h2>
                    <div className="mt-3 flex items-end gap-2">
                        <label className="min-w-0 flex-1 text-sm text-gray-300">
                            Target champion
                            <select className={INPUT} value={pick?.key ?? ""} onChange={(event) => setPicker(event.target.value)} disabled={atTargetLimit}>
                                <option value="">Choose a champion</option>
                                {Array.from(catalog.byCost, ([cost, group]) => (
                                    <optgroup key={cost} label={`${cost} gold`}>
                                        {group.map((entry) => (
                                            <option key={entry.key} value={entry.key} disabled={selectedKeys.has(entry.key)}>
                                                {entry.name}{entry.isLocked ? " · unlockable" : ""}
                                            </option>
                                        ))}
                                    </optgroup>
                                ))}
                            </select>
                        </label>
                        <button type="button" className={`${SECONDARY} shrink-0`} disabled={!canAdd} onClick={addTarget}>Add target</button>
                    </div>
                    {selected.length > 0 && <>
                        <p className="mt-3 text-xs text-gray-400">Top targets get priority when gold is tight. Count each 2★ as 3 copies and each 3★ as 9.</p>
                        <ol className="mt-2 space-y-2" aria-label="Targets in purchase priority order">
                            {selected.map(({ target, champion, poolSize }, index) => {
                                const needed = Math.max(0, copiesOf(target.star) - target.owned);
                                const available = poolSize - target.owned - target.contested;
                                return (
                                    <li key={target.key} className="grid grid-cols-3 gap-x-2 gap-y-2 rounded-xl border border-white/10 px-2.5 py-2 sm:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))_auto] sm:gap-x-3">
                                        <div className="col-span-3 flex min-w-0 items-baseline gap-2 self-center sm:col-span-1">
                                            <span className="shrink-0 text-xs tabular-nums text-gray-400">{index + 1}.</span>
                                            <div className="min-w-0">
                                                <p className="break-words text-sm font-semibold text-gray-100">{champion.name} <span className="whitespace-nowrap" style={{ color: COST_COLOR[champion.cost] }}>{champion.cost}g</span></p>
                                                <p className="text-xs text-gray-400">{needed ? `${needed} needed · ${available} left` : "Goal already met"}</p>
                                            </div>
                                        </div>
                                        <label className="text-sm text-gray-300">
                                            Star goal
                                            <select className={INPUT} aria-label={`Star goal for ${champion.name}`} value={target.star}
                                                onChange={(event) => editTarget(target, { star: Number(event.target.value) as Star })}>
                                                <option value={1}>1★</option>
                                                <option value={2}>2★</option>
                                                <option value={3}>3★</option>
                                            </select>
                                        </label>
                                        <CountField label="Owned copies" accessibleLabel={`Owned copies for ${champion.name}`} max={poolSize - target.contested}
                                            value={target.owned} onChange={(owned) => editTarget(target, { owned })} />
                                        <CountField label="Contested" accessibleLabel={`Contested copies for ${champion.name}`} max={poolSize - target.owned}
                                            value={target.contested} onChange={(contested) => editTarget(target, { contested })} />
                                        <div className="col-span-3 flex justify-end gap-1 self-center text-gray-300 sm:col-span-1">
                                            <button type="button" className={ROW_ACTION} aria-label={`Move ${champion.name} up`} title="Move up"
                                                disabled={index === 0} onClick={() => moveTarget(index, index - 1)}>↑</button>
                                            <button type="button" className={ROW_ACTION} aria-label={`Move ${champion.name} down`} title="Move down"
                                                disabled={index === selected.length - 1} onClick={() => moveTarget(index, index + 1)}>↓</button>
                                            <button type="button" className={ROW_ACTION} aria-label={`Remove ${champion.name}`}
                                                onClick={() => setTargets((current) => current.filter(({ key }) => key !== target.key))}>Remove</button>
                                        </div>
                                    </li>
                                );
                            })}
                        </ol>
                        {selected.some(({ champion }) => champion.isLocked) && <p className="mt-3 text-sm text-amber-200">
                            Unlockable targets are modeled as normal shop units after unlock. Guaranteed offers and conditional appearance rates are not included.
                        </p>}
                    </>}
                </section>

                {selected.length > 0 && xpGold !== null && <section aria-label="Two-stage roll" className={PANEL}>
                    <label className="flex items-center gap-2 text-sm font-semibold">
                        <input type="checkbox" checked={splitEnabled} onChange={event => setSplitEnabled(event.currentTarget.checked)} />
                        Try a small roll before leveling
                    </label>
                    {splitEnabled && (earlyBudget === null
                        ? <p className="mt-2 text-sm text-amber-200">You need {xpGold}g to level; you have {gold}g. The two-stage plan is unavailable.</p>
                        : <>
                            <div className="mt-3 grid gap-3 sm:grid-cols-2">
                                <CountField label="Early spend cap (gold)" max={earlyBudget} value={Math.min(earlyGold, earlyBudget)} onChange={setEarlyGold} />
                                <label className="text-sm text-gray-300">Early targets
                                    <select className={INPUT} value={Math.min(earlyTargets, selected.length)} onChange={event => setEarlyTargets(Number(event.currentTarget.value))}>
                                        {selected.map(({ champion }, index) => <option key={champion.key} value={index + 1}>
                                            {index + 1} · {index === 0 ? champion.name : `through ${champion.name}`}
                                        </option>)}
                                    </select>
                                </label>
                            </div>
                            <p className="mt-2 text-xs text-gray-400">
                                Reserve {xpGold}g for XP. The cap includes refreshes and purchases. Roll for the first targets on your list, then level when they are complete or no longer affordable within the cap. Keep any copies already bought.
                            </p>
                        </>)}
                </section>}

                {activeTiers.length > 0 && <details className={PANEL}>
                    <summary className="cursor-pointer font-bold text-white">Other copies removed <span className="ml-1 text-xs font-normal text-gray-400">Optional · shared by shop tier</span></summary>
                    <p className="mt-2 text-sm text-gray-400">Count only other regular champions taken out of the pool. Don’t include any target champion or unlockable unit.</p>
                    <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
                        {activeTiers.map((tier) => {
                            const max = otherPool[tier - 1];
                            const removed = Math.min(otherRemoved[tier - 1], max);
                            return (
                                <div key={tier}>
                                    <CountField label={`${tierName(tier)} copies removed`} max={max} value={removed} onChange={(value) => setTierRemoved(tier, value)} />
                                    <p className="mt-1 text-xs text-gray-400">{max - removed} of {max} other copies available</p>
                                </div>
                            );
                        })}
                    </div>
                </details>}

                <div className="flex flex-wrap items-center gap-3">
                    <button type="submit" disabled={!input || calculating || Boolean(result)}
                        className="rounded-lg bg-amber-400 px-4 py-2 text-sm font-bold text-[#16161f] enabled:hover:bg-amber-300 disabled:opacity-50">
                        {calculating ? "Calculating…" : "Calculate odds"}
                    </button>
                    {calculating && <button type="button" className={SECONDARY} onClick={() => setRequest(null)}>Cancel</button>}
                    <p role="status" className={reply && !result ? "text-sm text-amber-200" : "text-sm text-gray-400"}>
                        {reply && !result ? "The calculation couldn’t finish. Try again."
                            : result ? `Estimated odds · ${result.now.trials.toLocaleString("en-US")} trials per available plan`
                            : calculating ? "Simulating shared shops and purchases…"
                            : input ? "Compare plans using the current inputs." : "Add a target to calculate odds."}
                    </p>
                </div>
            </form>

            {result && <section aria-label="Estimated odds" className="space-y-4">
                <div className={`grid gap-4 sm:grid-cols-2 ${result.split ? "lg:grid-cols-3" : ""}`}>
                    <PlanCard title="Roll now" plan={result.now} targetCount={selected.length} gold={gold} />
                    <PlanCard title="Level up, then roll" plan={result.next} targetCount={selected.length} gold={gold} />
                    {result.split && <PlanCard title="Small roll → level up → roll" plan={result.split} split={result.split} targetCount={selected.length} gold={gold} />}
                </div>
                <section className={PANEL}>
                    <h3 className="font-bold text-white">Odds by target</h3>
                    <table className="mt-2 w-full table-fixed text-left text-sm">
                        <caption className="sr-only">Chance of completing each target under the same shared budget</caption>
                        <thead className="text-xs text-gray-400">
                            <tr>
                                <th scope="col" className={`${result.split ? "w-2/5" : "w-1/2"} py-2 font-semibold`}>Target</th>
                                <th scope="col" className="px-1 py-2 text-right font-semibold">Roll now</th>
                                <th scope="col" className="py-2 text-right font-semibold">Level up, then roll</th>
                                {result.split && <th scope="col" className="py-2 pl-1 text-right font-semibold">Two-stage</th>}
                            </tr>
                        </thead>
                        <tbody>
                            {selected.map(({ champion, target }, index) => (
                                <tr key={target.key} className="border-t border-white/10">
                                    <th scope="row" className="break-words py-2 pr-1 font-medium text-gray-100">{champion.name} <span className="whitespace-nowrap text-amber-300">{target.star}★</span></th>
                                    <td className="px-1 py-2 text-right tabular-nums">{formatOdds(result.now.targetHits[index], result.now.trials)}</td>
                                    <td className="py-2 text-right tabular-nums">{result.next?.trials ? formatOdds(result.next.targetHits[index], result.next.trials) : "—"}</td>
                                    {result.split && <td className="py-2 pl-1 text-right tabular-nums">{formatOdds(result.split.targetHits[index], result.split.trials)}</td>}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </section>
            </section>}

            <details className={`${PANEL} text-sm text-gray-400`}>
                <summary className="cursor-pointer font-bold text-white">How the estimate works</summary>
                <div className="mt-2 space-y-2">
                    <p>All plans use the same starting gold and happen in the same round. Leveling buys XP in blocks of {BUY_XP_AMOUNT} for {BUY_XP_COST}g. Only paid refreshes ({REROLL_COST}g) count; the current shop, free shops, future income and passive XP are not included. Upgrade odds do not predict combat or HP loss.</p>
                    <p>Targets share one budget for refreshes and purchases. Each phase skips targets that cannot be completed within its remaining budget or pool, even if buying a partial upgrade might help later. If gold is tight in the same shop, higher targets in the list go first.</p>
                    <p>Each slot uses the plan’s tier odds. Copies are drawn without replacement within the shop, with no fallback from an empty tier. Unbought offers return to the pool; bought copies stay out. Completed targets can still appear until they reach 3★. The rest of the lobby is held fixed.</p>
                    <p>Percentages are simulation estimates, not exact probabilities. A 0% or 100% result can mean that a rare outcome wasn’t observed.</p>
                </div>
            </details>
        </div>
    );
}
