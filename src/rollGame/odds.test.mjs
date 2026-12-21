import assert from "node:assert/strict";
import test from "node:test";
import { getRollRules } from "./engine.ts";
import { compareRollOdds } from "./odds.ts";

const target = (overrides = {}) => ({ cost: 1, star: 1, owned: 0, contested: 29, ...overrides });
const defaults = {
    rules: getRollRules("TFTSet18"),
    level: 2,
    xp: 0,
    gold: 3,
    targets: [target()],
    otherAvailable: [0, 0, 0, 0, 0],
};
const compare = (input = {}) => compareRollOdds({ ...defaults, ...input });
const approx = (actual, expected, tolerance) =>
    assert.ok(Math.abs(actual - expected) < tolerance, `${actual} not within ${tolerance} of ${expected}`);

test("two-stage roll is the only plan that can hit targets sold at different levels", () => {
    const rules = { ...defaults.rules, shopOdds: { 2: [100, 0, 0, 0, 0], 3: [0, 100, 0, 0, 0] } };
    const targets = [target(), target({ cost: 2, contested: 24 })];
    const result = compare({ rules, gold: 15, targets, split: { spendCap: 6, priorityTargets: 1 } });
    assert.equal(result.now.completedCounts[2], 0);
    assert.equal(result.next.completedCounts[2], 0);
    assert.equal(result.split.completedCounts[2], result.split.trials);
    assert.equal(result.split.earlyHits, result.split.trials);
    assert.equal(result.split.averageGoldAfterXp, 8); // 15 - 4 XP - 3 early spend, not the full 6g cap.
});

test("partial early purchases and remaining pool carry into the next phase", () => {
    const rules = { ...defaults.rules, shopOdds: { 2: [100, 0, 0, 0, 0], 3: [100, 0, 0, 0, 0] } };
    const { split } = compare({ rules, gold: 21, targets: [target({ star: 3, contested: 21 })],
        otherAvailable: [1, 0, 0, 0, 0], split: { spendCap: 13, priorityTargets: 1 } });
    // A missed early upgrade still has purchases on the bench; the remaining gold
    // cannot buy a 3★ from scratch, but it can finish the goal with those copies.
    assert.ok(split.earlyHits > 0 && split.earlyHits < split.trials);
    assert.ok(split.averageGoldAfterXp > 4 && split.averageGoldAfterXp < 10);
    assert.equal(split.completedCounts[1], split.trials);
});

test("zero early budget reproduces leveling first; unaffordable XP and level cap omit the split", () => {
    const options = { spendCap: 0, priorityTargets: 1 };
    const { next, split } = compare({ gold: 30, split: options });
    assert.deepEqual(split.targetHits, next.targetHits);
    assert.deepEqual(split.completedCounts, next.completedCounts);
    assert.equal(split.earlyHits, 0);
    assert.equal(compare({ gold: 3, split: options }).split, null);
    assert.equal(compare({ level: 10, gold: 100, split: options }).split, null);
    const reserved = compare({ gold: 6, split: { ...options, spendCap: 12 } }).split;
    assert.equal(reserved.spendCap, 2);
    assert.equal(reserved.earlyHits, 0); // A 2g refresh alone cannot buy the copy.
});

function assertOutcome(plan, completed, hits) {
    assert.ok(plan.trials > 0);
    assert.deepEqual(plan.completedCounts, Array.from({ length: hits.length + 1 }, (_, i) => i === completed ? plan.trials : 0));
    assert.deepEqual(plan.targetHits, hits.map((hit) => hit ? plan.trials : 0));
}

test("two same-tier goals share one shop and the budget, with list-order priority", () => {
    // Both copies are guaranteed to show, but three starting gold pays for only one purchase.
    const targets = [target(), target()];
    assertOutcome(compare({ targets }).now, 1, [true, false]);
    assertOutcome(compare({ targets, gold: 4 }).now, 2, [true, true]);
});

test("same-tier targets draw jointly without replacement from the finite pool", () => {
    const { now } = compare({ targets: [target(), target()], gold: 4, otherAvailable: [4, 0, 0, 0, 0] });
    // Five of the six copies show. Omitting either target leaves exactly one goal complete.
    approx(now.completedCounts[1] / now.trials, 2 / 6, 0.015);
    approx(now.completedCounts[2] / now.trials, 4 / 6, 0.015);
    for (const hits of now.targetHits) approx(hits / now.trials, 5 / 6, 0.015);
});

test("empty tiers consume their own slots rather than feeding another target tier", () => {
    const input = { level: 3, gold: 5, targets: [target(), target({ cost: 2, contested: 24 })] };
    const result = compare(input);
    // There is one copy in each tier. All goals hit iff the five tier picks include both tiers.
    approx(result.now.completedCounts[2] / result.now.trials, 1 - 0.75 ** 5 - 0.25 ** 5, 0.015);
    assert.equal(result.now.completedCounts[0], 0);
    assert.deepEqual(compare(input), result);
});

test("the original sparse-pool odds carry over through one and two paid refreshes", () => {
    const input = { targets: [target({ star: 2, owned: 1, contested: 27 })], otherAvailable: [29, 0, 0, 0, 0] };
    const oneRefresh = compare({ ...input, gold: 4 }).now;
    const twoRefreshes = compare({ ...input, gold: 6 }).now;
    const bothInShop = (5 / 31) * (4 / 30);
    const oneInShop = 2 * (5 / 31) * (26 / 30);
    approx(oneRefresh.targetHits[0] / oneRefresh.trials, bothInShop, 0.006);
    // A bought copy stays out, but unbought copies return when the next shop opens.
    approx(twoRefreshes.targetHits[0] / twoRefreshes.trials,
        bothInShop + oneInShop * (5 / 30) + (1 - bothInShop - oneInShop) * bothInShop, 0.008);
});

test("unfinishable goals cannot take shared gold from achievable goals", () => {
    // The first target needs two copies to reach 3★. Either the pool or the gold falls short.
    for (const contested of [21, 22]) {
        assertOutcome(compare({ targets: [target({ star: 3, owned: 7, contested }), target()] }).now, 1, [false, true]);
    }
    // Skipped goals still compete for shop slots. The 3★ goal has six copies to offer but needs seven.
    const { now } = compare({ targets: [target({ star: 3, owned: 2, contested: 22 }), target()] });
    assert.equal(now.targetHits[0], 0);
    approx(now.targetHits[1] / now.trials, 5 / 7, 0.015);
});

test("a lower priority goal cannot consume gold if it no longer has enough to finish", () => {
    // With three gold after the first refresh, this shop offers all five available copies.
    // After buying the first goal, the 3★ goal cannot finish. Leave room to buy the third goal.
    const targets = [target(), target({ star: 3, owned: 6, contested: 21 }), target()];
    assertOutcome(compare({ targets, gold: 5 }).now, 2, [true, false, true]);
});

test("1★, 2★ and 3★ goals consume the missing copies, with no initial free shop", () => {
    const targets = [target(), target({ star: 2, owned: 1, contested: 27 }), target({ star: 3, owned: 7, contested: 21 })];
    assertOutcome(compare({ targets, gold: 7 }).now, 3, [true, true, true]);
    assertOutcome(compare({ gold: 2 }).now, 0, [false]);
    const fullThreeStar = [target({ star: 3, contested: 21 })];
    assertOutcome(compare({ targets: fullThreeStar, gold: 12 }).now, 0, [false]);
    assertOutcome(compare({ targets: fullThreeStar, gold: 13 }).now, 1, [true]);
});

test("only 3★ goals stop occupying slots once completed", () => {
    const first = target({ owned: 8, contested: 16, star: 3 });
    // The first unit is guaranteed, then the second is alone in the pool if it needs another refresh.
    assertOutcome(compare({ targets: [first, target()], gold: 6 }).now, 2, [true, true]);
    const { now } = compare({ targets: [target({ owned: 1, contested: 24 }), target()] });
    assert.equal(now.completedCounts[0], 0);
    assert.equal(now.targetHits[0], now.trials);
    approx(now.completedCounts[2] / now.trials, 5 / 6, 0.015);
});

test("XP rounds up to blocks and 7-gold units use Legendary odds at their full purchase price", () => {
    const input = {
        rules: getRollRules("TFTSet19"), level: 6, xp: 31,
        targets: [target({ cost: 7, star: 2, owned: 2, contested: 6 })],
    };
    const { now, next } = compare({ ...input, gold: 17 });
    assertOutcome(now, 0, [false]);
    assert.equal(next.level, 7);
    assert.equal(next.xpGold, 8);
    approx(next.targetHits[0] / next.trials, 1 - 0.99 ** 5, 0.006);
    assertOutcome(compare({ ...input, gold: 16 }).next, 0, [false]);
});

test("XP competes for the starting gold and the level cap offers no XP plan", () => {
    const { now, next } = compare({ gold: 3 });
    assertOutcome(now, 1, [true]);
    assert.deepEqual(next, { level: 3, xpGold: 4, trials: 0, completedCounts: [0, 0], targetHits: [0] });
    assertOutcome(compare({ gold: 4 }).next, 0, [false]);

    const atCap = compare({ gold: 0, level: 10, targets: [target({ star: 2, owned: 3, contested: 0 })] });
    assertOutcome(atCap.now, 1, [true]);
    assert.equal(atCap.next, null);
});
