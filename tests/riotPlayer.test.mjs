import assert from "node:assert/strict";
import test from "node:test";
import { loadPlayerAnalysis } from "../convex/riotPlayer.ts";

const NOW = 1_798_000_000;
const account = { puuid: "player-puuid", gameName: "Team Tactics", tagLine: "VN2" };
const rank = { tier: "DIAMOND", rank: "IV", leaguePoints: 22, wins: 11, losses: 37 };
const summoner = { profileIconId: 12, summonerLevel: 23 };
const args = { gameName: account.gameName, tagLine: account.tagLine };
const upstreamError = status => Response.json({ status: { message: "private upstream diagnostic" } }, { status });
const ids = (count, offset = 0) => Array.from({ length: count }, (_, i) => `M${offset + i}`);

function participant(overrides = {}) {
    return {
        puuid: account.puuid,
        placement: 3,
        level: 8,
        last_round: 34,
        gold_left: 8,
        total_damage_to_players: 63,
        traits: [],
        units: [],
        ...overrides,
    };
}

const match = overrides => ({ info: { game_datetime: NOW * 1000, participants: [participant()], ...overrides } });

function fixture({ list = [], details = {}, accountStatus, listStatus, summonerStatus, rankStatus, catalogs = [] } = {}) {
    const calls = [];
    const catalogRequests = [];
    const detailIds = [];
    let inFlight = 0;
    let peakInFlight = 0;
    const adapter = {
        apiKey: "fixture-key",
        nowSeconds: NOW,
        async fetch(input) {
            const url = new URL(input);
            calls.push(url);
            const path = url.pathname;
            if (path === "/riot/account/v1/accounts/by-riot-id/Team%20Tactics/VN2") {
                return accountStatus ? upstreamError(accountStatus) : Response.json(account);
            }
            if (path === "/tft/summoner/v1/summoners/by-puuid/player-puuid") {
                return summonerStatus ? upstreamError(summonerStatus) : Response.json({ ...summoner, revisionDate: 10 });
            }
            if (path === "/tft/league/v1/by-puuid/player-puuid") {
                return rankStatus ? upstreamError(rankStatus) : Response.json([
                    { queueType: "RANKED_TFT_TURBO", ratedRating: 1200 },
                    { queueType: "RANKED_TFT", ...rank, veteran: true },
                ]);
            }
            if (path === "/tft/match/v1/matches/by-puuid/player-puuid/ids") {
                if (listStatus) return upstreamError(listStatus);
                const start = Number(url.searchParams.get("start"));
                const count = Number(url.searchParams.get("count"));
                const available = Number(url.searchParams.get("endTime")) > NOW ? ["Mnew", ...list] : list;
                return Response.json(available.slice(start, start + count));
            }
            const id = /^\/tft\/match\/v1\/matches\/([^/]+)$/.exec(path)?.[1];
            assert.ok(id, `Unexpected Riot endpoint: ${path}`);
            detailIds.push(id);
            peakInFlight = Math.max(peakInFlight, ++inFlight);
            await new Promise(resolve => setImmediate(resolve));
            inFlight--;
            const detail = details[id] ?? match();
            return typeof detail === "number" ? upstreamError(detail) : Response.json(detail);
        },
        async loadCatalogs(setKeys) {
            catalogRequests.push(setKeys);
            return catalogs.filter(catalog => setKeys.includes(catalog.setKey));
        },
    };
    return { adapter, calls, catalogRequests, detailIds, peakInFlight: () => peakInFlight };
}

test("pagination stays on the original snapshot and advances by raw IDs when a match is gone", async () => {
    const { adapter, calls, detailIds, peakInFlight } = fixture({ list: ids(22), details: { M1: 404 }, rankStatus: 503 });
    const first = await loadPlayerAnalysis(args, adapter);
    assert.equal(first.endTime, NOW);
    assert.equal(first.skipped, 1);
    assert.deepEqual(first.matches.map(row => row.id), ids(20).filter(id => id !== "M1"));
    assert.deepEqual(detailIds, ids(20)); // No detail request for the lookahead ID.
    assert.ok(peakInFlight() > 1 && peakInFlight() <= 4);
    assert.equal(first.nextStart, 20);
    assert.deepEqual(first.summoner, summoner);
    assert.equal(first.rankedTFT, null);

    adapter.nowSeconds++;
    const second = await loadPlayerAnalysis({ ...args, start: first.nextStart, endTime: first.endTime }, adapter);
    assert.deepEqual(second.matches.map(row => row.id), ["M20", "M21"]);
    assert.equal(second.nextStart, null);
    assert.equal(second.summoner, null);
    assert.equal(second.rankedTFT, null);
    assert.deepEqual(calls.filter(url => url.pathname.endsWith("/ids")).map(url => [url.hostname, ...url.searchParams.keys()]), [
        ["sea.api.riotgames.com", "start", "count", "endTime"],
        ["sea.api.riotgames.com", "start", "count", "endTime"],
    ]);
    assert.equal(calls.filter(url => url.hostname === "vn2.api.riotgames.com").length, 2);
    assert.equal(calls[0].hostname, "asia.api.riotgames.com");
});

test("the last permitted page has no next cursor even when older matches exist", async () => {
    const { adapter, detailIds } = fixture({ list: ids(101) });
    const page = await loadPlayerAnalysis({ ...args, start: 80, endTime: NOW }, adapter);
    assert.deepEqual(page.matches.map(row => row.id), ids(20, 80));
    assert.deepEqual(detailIds, ids(20, 80));
    assert.equal(page.nextStart, null);
});

test("match metadata and equipment come from that match's set; unknown data stays unknown", async () => {
    const unit = { character_id: "SharedUnit", tier: 2, itemNames: ["TFT_Item_BFSword", "TFT9_Item_OrnnMittens", "AliasNameId", "UnknownItem"] };
    const unknownUnit = { character_id: "UnknownUnit", tier: 1, itemNames: [], items: [98] };
    const player = participant({ units: [unit, unknownUnit], traits: [{ name: "SharedTrait", num_units: 2, style: 3 }] });
    const winner = participant({ puuid: "other-player", placement: 1, units: [unit] });
    const shared18 = { key: "sharedunit", cost: 2, name: "Earlier unit", iconPath: "18.dds" };
    const shared19 = { key: "sharedUNIT", cost: 5, name: "Later unit" };
    const data = fixture({
        list: ids(3),
        details: {
            M0: match({ tft_set_core_name: "tFtSeT18", tft_set_number: 19, game_version: "Version 16.1.42 (Jan 5)", queue_id: 1100, queueId: 1090, participants: [player, winner] }),
            M1: match({ tft_set_core_name: "not a canonical set name", tft_set_number: 19, queueId: 1090, participants: [player] }),
            M2: match({ participants: [player], game_version: "not reported" }),
        },
        summonerStatus: 401,
        catalogs: [
            { setKey: "TFTSet18", champions: [shared18], traits: [{ key: "sharedtrait", name: "Earlier trait" }], items: [
                { key: "itemGuidA", nameId: "DA_Component_BFSword", name: "B.F. Sword", iconPath: "sword.dds" },
                { key: "itemGuidB", nameId: "DA_Artifact_Mittens", name: "Mittens" },
                { key: "itemGuidC", nameId: "aliasnameid", name: "Earlier item" },
            ] },
            { setKey: "TFTSet19", champions: [shared19], traits: [], items: [{ key: "aliasNAMEid", name: "Later item" }] },
        ],
    });
    const page = await loadPlayerAnalysis({ ...args, platform: "me1" }, data.adapter);
    const [older, newer, unknown] = page.matches;
    assert.deepEqual(data.catalogRequests, [["TFTSet18", "TFTSet19"]]);
    assert.deepEqual(page.rankedTFT, rank);
    assert.equal(page.summoner, null);
    assert.equal(data.calls[0].hostname, "europe.api.riotgames.com");
    assert.equal(data.calls.find(url => url.pathname.endsWith("/ids")).hostname, "europe.api.riotgames.com");
    assert.equal(older.patch, "16.1");
    assert.equal(older.setKey, "TFTSet18");
    assert.equal(older.queueId, 1100);
    assert.deepEqual(older.participants.map(row => row.placement), [1, 3]);
    assert.equal(older.participants[0].units[0].cost, 2);
    assert.equal(older.player.units[0].cost, 2);
    assert.equal(older.player.units[0].iconPath, "18.dds");
    assert.equal(older.player.traits[0].displayName, "Earlier trait");
    assert.deepEqual(older.player.units[0].items.map(({ id, name }) => [id, name]), [
        ["TFT_Item_BFSword", "B.F. Sword"], ["TFT9_Item_OrnnMittens", "Mittens"],
        ["AliasNameId", "Earlier item"], ["UnknownItem", undefined],
    ]);
    assert.equal(older.player.units[1].id, "UnknownUnit");
    assert.equal(older.player.units[1].cost, undefined);
    assert.deepEqual(older.player.units[1].items, [{ id: "98" }]);
    assert.equal(newer.setKey, "TFTSet19");
    assert.equal(newer.queueId, 1090);
    assert.equal(newer.player.units[0].cost, 5);
    assert.equal(newer.player.units[0].items[2].name, "Later item");
    assert.equal(newer.player.traits[0].displayName, "SharedTrait");
    assert.equal(unknown.setKey, null);
    assert.equal(unknown.patch, null);
    assert.equal(unknown.queueId, null);
    assert.equal(unknown.player.units[0].cost, undefined);
    assert.equal(unknown.player.units[0].items[2].name, undefined);
});

test("zero-valued fields omitted by Riot do not make final boards unreadable", async () => {
    const { adapter } = fixture({
        list: ["M0"],
        details: { M0: match({ participants: [{ puuid: account.puuid, placement: 8 }] }) },
    });
    const { matches: [{ player }] } = await loadPlayerAnalysis(args, adapter);
    assert.equal(player.placement, 8);
    assert.equal(player.goldLeft, 0);
    assert.equal(player.damageDealt, 0);
    assert.deepEqual(player.units, []);
    assert.deepEqual(player.traits, []);
});

test("required request failures are safe errors, not partial pages that drop matches", async () => {
    const invalidKey = "The Riot API key is invalid, expired, or lacks access.";
    for (const [configuration, message] of [
        [{ accountStatus: 401 }, invalidKey],
        [{ listStatus: 403 }, invalidKey],
        [{ list: ids(2), details: { M1: 429 } }, "Riot rate limit reached. Please try again later."],
        [{ list: ids(2), details: { M1: 503 } }, "Riot could not provide the requested TFT data. Please try again later."],
        [{ list: ids(1), details: { M0: match({ participants: [] }) } }, "Riot returned incomplete TFT match details. Please try again later."],
        [{ accountStatus: 404 }, "No player found for that Riot ID."],
    ]) {
        const data = fixture(configuration);
        await assert.rejects(loadPlayerAnalysis(args, data.adapter), { name: "ConvexError", data: message });
    }
});

test("untrusted platforms and invalid pagination cursors are rejected before sending a request", async () => {
    const { adapter, calls } = fixture();
    for (const input of [
        { platform: "toString" },
        { platform: "example.com/" },
        { start: 100, endTime: NOW },
        { start: 1.5, endTime: NOW },
        { start: 20 },
        { endTime: NOW + 1 },
    ]) {
        await assert.rejects(loadPlayerAnalysis({ ...args, ...input }, adapter), { name: "ConvexError" });
    }
    assert.deepEqual(calls, []);
});
