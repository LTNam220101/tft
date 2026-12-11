import assert from "node:assert/strict";
import test from "node:test";
import { filterMatches, mergeMatchPages, summarizeMatches } from "./playerStats.ts";

function match(id, overrides = {}) {
    return {
        id,
        queueId: 1100,
        setKey: "TFTSet18",
        patch: "16.1",
        player: { placement: 2, units: [], traits: [] },
        ...overrides,
    };
}

test("appending pages keeps match order and excludes repeated match IDs", () => {
    const normal = match("normal", { queueId: 1090, patch: "15.12", setKey: "TFTSet17" });
    const newer = match("newer");
    const unknown = match("unknown", { queueId: null, setKey: null, patch: null });
    const sample = mergeMatchPages([
        { matches: [newer, normal], skipped: 1 },
        { matches: [match("normal", { queueId: null }), unknown], skipped: 2 },
    ]);
    assert.deepEqual(sample.matches, [newer, normal, unknown]);
    assert.equal(sample.skipped, 3);
    assert.deepEqual(filterMatches(sample.matches, { queue: "ranked", set: "", patch: "" }), [newer]);
    assert.deepEqual(filterMatches(sample.matches, { queue: "all", set: "TFTSet17", patch: "15.12" }), [normal]);
    assert.deepEqual(filterMatches(sample.matches, { queue: "all", set: "unknown", patch: "unknown" }), [unknown]);
});

test("ranked placements exclude absent scores and top-four is never applied to other queues", () => {
    const withPlacement = (id, placement, queueId = 1100) => match(id, {
        queueId,
        player: { placement, units: [], traits: [] },
    });
    const ranked = [withPlacement("first", 1), withPlacement("fifth", 5), withPlacement("missing", 0)];
    const normal = withPlacement("normal", 4, 1090);
    const doubleUp = withPlacement("double-up", 2, 1160);
    const summary = summarizeMatches(ranked);

    assert.deepEqual(summary.placement, {
        games: 2,
        average: 3,
        topFour: 1,
        distribution: [1, 0, 0, 0, 1, 0, 0, 0],
    });
    assert.equal(summary.firstPlaces, 1);
    assert.equal(summarizeMatches([normal]).placement.topFour, null);
    assert.equal(summarizeMatches([doubleUp]).placement, null);
    assert.equal(summarizeMatches([...ranked, normal]).placement, null);
});

test("usage counts once per final board, compares placements, and keeps sets separate", () => {
    const sword = { id: "TFT_Item_Sword" };
    const unit = { id: "TFT_Unit", tier: 1, items: [sword, sword] };
    const active = { name: "TFT_ActiveTrait", displayName: "Active", style: 1 };
    const inactive = { name: "TFT_InactiveTrait", displayName: "Inactive", style: 0 };
    const summary = summarizeMatches([
        match("one", { player: {
            placement: 2,
            units: [unit, { ...unit, id: "tft_unit", tier: 2 }],
            traits: [active, active, inactive],
        } }),
        match("two", { player: { placement: 6, units: [unit], traits: [inactive] } }),
        match("three", { setKey: "TFTSet17", player: { placement: 1, units: [unit], traits: [] } }),
    ]);
    for (const rows of [summary.units, summary.items]) {
        assert.deepEqual(rows.map(({ setKey, games, placementGames, placementSum }) => [setKey, games, placementGames, placementSum]), [
            ["TFTSet18", 2, 2, 8],
            ["TFTSet17", 1, 1, 1],
        ]);
    }
    assert.deepEqual(summary.traits.map(({ name, games, placementSum }) => [name, games, placementSum]), [["Active", 1, 2]]);
});
