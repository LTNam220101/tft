import { v } from "convex/values";
import { internal } from "./_generated/api";
import { action, internalQuery } from "./_generated/server";
import { loadPlayerAnalysis } from "./riotPlayer";
import type { MatchCatalog, PlayerAnalysisResult } from "./riotPlayer";

export type { MatchEntry, MatchParticipant, MatchTrait, MatchUnit, PlayerAnalysisResult } from "./riotPlayer";

export const getMatchCatalogs = internalQuery({
    args: { setKeys: v.array(v.string()) },
    handler: async ({ db }, { setKeys }): Promise<Array<MatchCatalog>> => Promise.all(setKeys.map(async setKey => {
        const [champions, traits, items] = await Promise.all([
            db.query("champions").withIndex("by_setKey_and_key", q => q.eq("setKey", setKey)).collect(),
            db.query("traits").withIndex("by_setKey_and_key", q => q.eq("setKey", setKey)).collect(),
            db.query("items").withIndex("by_setKey_and_key", q => q.eq("setKey", setKey)).collect(),
        ]);
        return {
            setKey,
            champions: champions.map(({ key, name, iconPath, cost }) => ({ key, name, iconPath, cost })),
            traits: traits.map(({ key, name, iconPath }) => ({ key, name, iconPath })),
            items: items.map(({ key, nameId, name, iconPath, isComponent }) => ({ key, nameId, name, iconPath, isComponent })),
        };
    })),
});

export const getPlayerAnalysis = action({
    args: {
        gameName: v.string(),
        tagLine: v.string(),
        platform: v.optional(v.string()),
        start: v.optional(v.number()),
        endTime: v.optional(v.number()),
    },
    handler: (ctx, args): Promise<PlayerAnalysisResult> => loadPlayerAnalysis(args, {
        apiKey: process.env.RIOT_API_KEY ?? "",
        fetch,
        nowSeconds: Math.floor(Date.now() / 1000),
        loadCatalogs: (setKeys): Promise<Array<MatchCatalog>> => ctx.runQuery(internal.riot.getMatchCatalogs, { setKeys }),
    }),
});
