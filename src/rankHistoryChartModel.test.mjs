import assert from "node:assert/strict";
import test from "node:test";
import { buildRankHistoryTimeline } from "./rankHistoryChartModel.ts";

const START = Date.UTC(2026, 11, 14);

function snapshot(hour, tier, division, lp) {
    return { observedAt: START + hour * 3_600_000, rank: tier === null ? null : { tier, division, lp } };
}

test("real elapsed time determines spacing and unranked or missing snapshots break links", () => {
    const snapshots = [
        snapshot(6, "DIAMOND", "II", 16),
        snapshot(0.5, "DIAMOND", "II", 4),
        snapshot(5.5, null),
        snapshot(0, "DIAMOND", "III", 95),
        snapshot(5, "DIAMOND", "II", 13),
        snapshot(2, "DIAMOND", "II", 9),
    ];
    const chart = buildRankHistoryTimeline(snapshots);
    assert.deepEqual(chart.points.map(point => point.x), [0, 50 / 6, 200 / 6, 500 / 6, 550 / 6, 100]);
    assert.deepEqual(chart.points.map(point => point.link), [null, "change", "steady", null, null, null]);
    assert.deepEqual(chart.rankTicks.map(tick => tick.label), ["Diamond II", "Diamond III", "Unranked"]);
    assert.equal(chart.points[4].lpY, null);
    assert.equal(snapshots[0].observedAt, START + 6 * 3_600_000);
});

test("apex ranks sort above Diamond I and keep LP above 100 on the plot", () => {
    const chart = buildRankHistoryTimeline([
        snapshot(0, "DIAMOND", "I", 98),
        snapshot(1, "MASTER", "I", 750),
        snapshot(2, "GRANDMASTER", "I", 815),
        snapshot(3, "GRANDMASTER", "I", 975),
    ]);
    assert.deepEqual(chart.rankTicks.map(tick => tick.label), ["Grandmaster", "Master", "Diamond I"]);
    assert.deepEqual(chart.points.map(point => point.link), [null, "change", "change", "steady"]);
    assert.ok(Number(chart.lpTicks[0].label) >= 975);
    assert.ok(chart.points[3].lpY >= 0 && chart.points[3].lpY < chart.points[2].lpY);
});

test("a single unranked snapshot shows one measured instant without adding LP or a time span", () => {
    const chart = buildRankHistoryTimeline([snapshot(0, null)]);
    assert.deepEqual(chart.timeTicks, [{ observedAt: START, x: 50 }]);
    assert.deepEqual(chart.points.map(point => [point.x, point.band.y, point.lpY, point.link]), [[50, 50, null, null]]);
    assert.deepEqual(chart.lpTicks, []);
});
