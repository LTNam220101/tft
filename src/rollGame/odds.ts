import {
    BUY_XP_AMOUNT,
    BUY_XP_COST,
    MAX_LEVEL,
    REROLL_COST,
    SHOP_SIZE,
    copiesOf,
    getPoolSize,
    getShopTier,
} from "./engine";
import type { Cost, RollRules, Star } from "./engine";

export const ROLL_ODDS_MAX_TARGETS = 10;
const TRIALS = 16_384;

export type RollOddsInput = {
    rules: RollRules;
    level: number;
    xp: number;
    gold: number;
    targets: ReadonlyArray<{ cost: Cost; star: Star; owned: number; contested: number }>;
    otherAvailable: readonly [number, number, number, number, number];
};

export type RollOddsPlan = {
    level: number;
    xpGold: number;
    /** Zero when the XP purchase itself is unaffordable. */
    trials: number;
    /** Number of trials with exactly k goals met, including already-owned goals. */
    completedCounts: ReadonlyArray<number>;
    /** Number of trials each goal was met, in input order. */
    targetHits: ReadonlyArray<number>;
};

export type RollOddsResult = {
    now: RollOddsPlan;
    next: RollOddsPlan | null;
};

function goldToFinish(needed: number, cost: Cost, offers = 0): number {
    return needed * cost + Math.ceil(Math.max(0, needed - offers) / SHOP_SIZE) * REROLL_COST;
}

/** Compare paid refreshes, prioritizing still-attainable goals in input order within each shop. */
export function compareRollOdds({ rules, level, xp, gold, targets, otherAvailable }: RollOddsInput): RollOddsResult {
    const size = targets.length;
    const costs: Array<Cost> = [];
    const tiers = new Uint8Array(size);
    const initialNeeded = new Uint8Array(size);
    const initialPool = new Uint8Array(size);
    const initialTargetCopies = new Int32Array(5);
    const byTier: Array<Array<number>> = [[], [], [], [], []];
    const tierMasks = new Uint16Array(5);
    const maxed = copiesOf(3);
    let initiallyDone = 0;

    for (let i = 0; i < size; i++) {
        const { cost, star, owned, contested } = targets[i];
        const tier = getShopTier(cost) - 1;
        const stock = owned >= maxed ? 0 : Math.max(0, getPoolSize(cost) - owned - contested);
        const needed = Math.max(0, copiesOf(star) - owned);
        costs[i] = cost;
        tiers[i] = tier;
        initialNeeded[i] = needed;
        initialPool[i] = stock;
        if (!needed) initiallyDone++;
        if (!stock) continue;
        initialTargetCopies[tier] += stock;
        byTier[tier].push(i);
        if (needed && stock >= needed) tierMasks[tier] |= 1 << i;
    }

    function evaluate(planLevel: number, xpGold: number): RollOddsPlan {
        const completedCounts = Array<number>(size + 1).fill(0);
        const targetHits = Array<number>(size).fill(0);
        const trials = xpGold > gold ? 0 : TRIALS;
        const plan = { level: planLevel, xpGold, trials, completedCounts, targetHits };
        if (!trials) return plan;

        const [a, b, c, d, e] = rules.shopOdds[planLevel];
        const ab = a + b;
        const abc = ab + c;
        const abcd = abc + d;
        const offsets = [0, a, ab, abc, abcd];
        const inverseOdds = [1 / a, 1 / b, 1 / c, 1 / d, 1 / e];
        const oddsMask = (a ? tierMasks[0] : 0) | (b ? tierMasks[1] : 0) | (c ? tierMasks[2] : 0)
            | (d ? tierMasks[3] : 0) | (e ? tierMasks[4] : 0);
        const budget = gold - xpGold;
        let initialBuyable = 0;
        let initialMaxGold = 0;
        for (let i = 0; i < size; i++) {
            if (!(oddsMask & (1 << i))) continue;
            const price = goldToFinish(initialNeeded[i], costs[i]);
            if (price > budget) continue;
            initialBuyable |= 1 << i;
            initialMaxGold = Math.max(initialMaxGold, price);
        }
        if (!initialBuyable) {
            completedCounts[initiallyDone] = trials;
            for (let i = 0; i < size; i++) if (!initialNeeded[i]) targetHits[i] = trials;
            return plan;
        }

        const needed = new Uint8Array(size);
        const pool = new Uint8Array(size);
        const targetCopies = new Int32Array(5);
        const shopTargets = new Int32Array(5);
        const shopCopies = new Int32Array(5);
        const offers = new Uint8Array(size);
        let seed: number;
        function random(): number {
            seed ^= seed << 13;
            seed ^= seed >>> 17;
            seed ^= seed << 5;
            return (seed >>> 0) / 0x100000000;
        }

        for (let trial = 0; trial < trials; trial++) {
            let cash = budget;
            // Hash the trial index so both plans draw from the same independent trial seeds.
            seed = Math.imul(trial + 1, 0x9e3779b1);
            seed = Math.imul(seed ^ (seed >>> 16), 0x85ebca6b);
            seed ^= seed >>> 13;
            let maxGold = initialMaxGold;
            let buyable = initialBuyable;
            let completed = initiallyDone;
            needed.set(initialNeeded);
            pool.set(initialPool);
            targetCopies.set(initialTargetCopies);

            while (buyable) {
                if (cash < maxGold) {
                    // Until the budget crosses this bound, every remaining goal can still finish alone.
                    maxGold = 0;
                    let pending = buyable;
                    while (pending) {
                        const bit = pending & -pending;
                        pending ^= bit;
                        const index = 31 - Math.clz32(bit);
                        const price = goldToFinish(needed[index], costs[index]);
                        if (price > cash) buyable ^= bit;
                        else maxGold = Math.max(maxGold, price);
                    }
                    if (!buyable) break;
                }
                cash -= REROLL_COST;
                shopTargets.set(targetCopies);
                for (let tier = 0; tier < 5; tier++) shopCopies[tier] = targetCopies[tier] + otherAvailable[tier];
                offers.fill(0);
                let offered = 0;
                for (let slot = 0; slot < SHOP_SIZE; slot++) {
                    const roll = random() * 100;
                    const tier = roll < a ? 0 : roll < ab ? 1 : roll < abc ? 2 : roll < abcd ? 3 : 4;
                    if (!(buyable & tierMasks[tier]) || !shopTargets[tier]) continue;
                    // Drawn copies are absent for the rest of this shop, including unbought offers.
                    // Other champions only need a combined count because we never purchase them.
                    // Conditional on the tier, the position within its odds range is uniform.
                    let copy = Math.floor((roll - offsets[tier]) * inverseOdds[tier] * shopCopies[tier]--);
                    if (copy >= shopTargets[tier]) continue;
                    for (const index of byTier[tier]) {
                        copy -= pool[index] - offers[index];
                        if (copy >= 0) continue;
                        offers[index]++;
                        shopTargets[tier]--;
                        offered |= buyable & (1 << index);
                        break;
                    }
                }

                while (offered) {
                    const bit = offered & -offered;
                    offered ^= bit;
                    const index = 31 - Math.clz32(bit);
                    const cost = costs[index];
                    if (goldToFinish(needed[index], cost, offers[index]) > cash) {
                        buyable ^= bit;
                        continue;
                    }
                    const bought = Math.min(needed[index], offers[index]);
                    cash -= bought * cost;
                    needed[index] -= bought;
                    pool[index] -= bought;
                    const tier = tiers[index];
                    targetCopies[tier] -= bought;
                    if (!needed[index]) {
                        buyable ^= bit;
                        completed++;
                        // A target at 3★ no longer appears; lesser stars still compete for slots.
                        if (targets[index].star === 3) {
                            targetCopies[tier] -= pool[index];
                            pool[index] = 0;
                        }
                    }
                }
            }

            completedCounts[completed]++;
            for (let i = 0; i < size; i++) if (!needed[i]) targetHits[i]++;
        }
        return plan;
    }

    const canLevelUp = level < MAX_LEVEL;
    const xpGold = canLevelUp ? Math.ceil((rules.xpToNext[level] - xp) / BUY_XP_AMOUNT) * BUY_XP_COST : 0;
    return { now: evaluate(level, 0), next: canLevelUp ? evaluate(level + 1, xpGold) : null };
}
