import assert from "node:assert/strict";
import test from "node:test";
import { createRankHistoryRiot, riotRateLimitDelay } from "../convex/riotPlayer.ts";

const ranked = { queueType: "RANKED_TFT", tier: "EMERALD", rank: "II", leaguePoints: 0 };
const other = { queueType: "RANKED_TFT_DOUBLE_UP", tier: "MASTER", rank: "I", leaguePoints: 435 };
const rejectWith = data => ({ name: "ConvexError", data });
const riotReturning = entries => createRankHistoryRiot("fixture-key", async () => Response.json(entries));

test("Riot ID resolves on the account cluster and rank comes from the platform league by PUUID", async () => {
    const requests = [];
    const riot = createRankHistoryRiot("fixture-key", async (input, init) => {
        const url = new URL(input);
        requests.push([url.hostname, url.pathname]);
        assert.equal(init.headers["X-Riot-Token"], "fixture-key");
        assert.equal(init.redirect, "error");
        if (url.hostname === "asia.api.riotgames.com") {
            return Response.json({ puuid: "opaque/id", gameName: "Team Tactics", tagLine: "VN2" });
        }
        return Response.json([other, ranked]);
    });

    const identity = await riot.resolve("team tactics", "vn2", "vn2");
    assert.deepEqual(identity, { platform: "vn2", puuid: "opaque/id", name: "Team Tactics", tag: "VN2" });
    assert.deepEqual(await riot.rank(identity.platform, identity.puuid), { tier: "EMERALD", division: "II", lp: 0 });
    assert.deepEqual(requests, [
        ["asia.api.riotgames.com", "/riot/account/v1/accounts/by-riot-id/team%20tactics/vn2"],
        ["vn2.api.riotgames.com", "/tft/league/v1/by-puuid/opaque%2Fid"],
    ]);
});

test("only a valid league response without standard ranked TFT is unranked", async () => {
    for (const entries of [[], [other]]) {
        assert.equal(await riotReturning(entries).rank("vn2", "test-puuid"), null);
    }
    const badData = rejectWith("Riot returned unreadable TFT rank data. Please try again later.");
    for (const entries of [{ entries: [] }, [{}], [ranked, null], [ranked, ranked],
        [{ ...ranked, rank: "V" }], [{ ...ranked, leaguePoints: "0" }], [{ ...ranked, leaguePoints: -1 }],
    ]) {
        await assert.rejects(riotReturning(entries).rank("vn2", "test-puuid"), badData);
    }
    const missing = createRankHistoryRiot("fixture-key", async () => new Response(null, { status: 404 }));
    await assert.rejects(missing.rank("vn2", "test-puuid"), rejectWith(
        "Riot could not find that TFT player on this platform. Check the selected platform.",
    ));
    const upstreamOutage = createRankHistoryRiot("fixture-key", async () => new Response(null, { status: 503 }));
    await assert.rejects(upstreamOutage.rank("vn2", "test-puuid"), rejectWith(
        "Riot could not provide the requested TFT data. Please try again later.",
    ));
});

test("Riot 429 carries a shared cooldown without an automatic retry", async () => {
    const now = 1_798_000_000_000;
    for (const [header, expected] of [
        ["75", 75_000], [new Date(now + 120_000).toUTCString(), 120_000], ["invalid", 60_000], [null, 60_000],
    ]) {
        let calls = 0;
        const riot = createRankHistoryRiot("fixture-key", async () => {
            calls++;
            return new Response(null, { status: 429, headers: header === null ? undefined : { "Retry-After": header } });
        });
        await assert.rejects(riot.rank("vn2", "test-puuid"), error => {
            assert.equal(error.data, "Riot rate limit reached. Please try again later.");
            assert.equal(riotRateLimitDelay(error, now), expected);
            return true;
        });
        assert.equal(calls, 1);
    }
});
