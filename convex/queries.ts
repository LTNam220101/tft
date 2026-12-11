import { v } from "convex/values";
import { query, internalQuery } from "./_generated/server";
import { requireActiveSet, resolveSetKey, type ActiveSetData } from "./activeSet";
import { getChampionRole } from "./optimizerRoles";

/**
 * The active set's rows in ONE transaction, for actions. Resolving the set key and reading each table through
 * separate runQuery calls could straddle a `sets:setActive` switch and mix two sets.
 */
export const getActiveSetData = internalQuery({
    args: {
        include: v.array(v.union(v.literal("champions"), v.literal("traits"), v.literal("items"))),
    },
    handler: async (ctx, { include }): Promise<ActiveSetData> => {
        const { setKey } = await requireActiveSet(ctx.db);
        const [champions, traits, items] = await Promise.all([
            include.includes("champions")
                ? ctx.db.query("champions").withIndex("by_setKey_and_key", (q) => q.eq("setKey", setKey)).collect()
                : [],
            include.includes("traits")
                ? ctx.db.query("traits").withIndex("by_setKey_and_key", (q) => q.eq("setKey", setKey)).collect()
                : [],
            include.includes("items")
                ? ctx.db.query("items").withIndex("by_setKey_and_key", (q) => q.eq("setKey", setKey)).collect()
                : [],
        ]);
        return { setKey, champions, traits, items };
    },
});

export const getTraits = query({
    args: { setKey: v.optional(v.string()) },
    handler: async (ctx, { setKey }) => {
        const key = await resolveSetKey(ctx.db, setKey);
        return await ctx.db
            .query("traits")
            .withIndex("by_setKey_and_key", (q) => q.eq("setKey", key))
            .collect();
    },
});

export const getItems = query({
    args: { setKey: v.optional(v.string()) },
    handler: async (ctx, { setKey }) => {
        const key = await resolveSetKey(ctx.db, setKey);
        return await ctx.db
            .query("items")
            .withIndex("by_setKey_and_key", (q) => q.eq("setKey", key))
            .collect();
    },
});

export const listChampions = query({
    args: { setKey: v.optional(v.string()) },
    handler: async (ctx, { setKey }) => {
        const key = await resolveSetKey(ctx.db, setKey);
        const champions = await ctx.db
            .query("champions")
            .withIndex("by_setKey_and_key", (q) => q.eq("setKey", key))
            .collect();
        return champions
            .map((c) => ({
                ...c,
                role: getChampionRole(c),
            }))
            .sort((a, b) => {
                if ((a.cost ?? 0) !== (b.cost ?? 0)) {
                    return (a.cost ?? 0) - (b.cost ?? 0);
                }
                return (a.name ?? "").localeCompare(b.name ?? "");
            });
    },
});

export const getAugments = query({
    args: {
        setKey: v.optional(v.string()),
        tier: v.optional(v.number()),
    },
    handler: async (ctx, { setKey, tier }) => {
        const key = await resolveSetKey(ctx.db, setKey);
        let queryBuilder;
        if (tier !== undefined) {
            queryBuilder = ctx.db
                .query("augments")
                .withIndex("by_setKey_and_tier", (q) => q.eq("setKey", key).eq("tier", tier));
        } else {
            queryBuilder = ctx.db
                .query("augments")
                .withIndex("by_setKey_and_key", (q) => q.eq("setKey", key));
        }
        const list = await queryBuilder.collect();
        return list.sort((a, b) => {
            if ((a.tier ?? 2) !== (b.tier ?? 2)) {
                return (a.tier ?? 2) - (b.tier ?? 2);
            }
            return (a.name ?? "").localeCompare(b.name ?? "");
        });
    },
});

export const getComponents = query({
    args: { setKey: v.optional(v.string()) },
    handler: async (ctx, { setKey }) => {
        const key = await resolveSetKey(ctx.db, setKey);
        const items = await ctx.db
            .query("items")
            .withIndex("by_setKey_and_key", (q) => q.eq("setKey", key))
            .collect();
        return items.filter((i) => i.isComponent);
    },
});

export const getItemRecipes = query({
    args: { setKey: v.optional(v.string()) },
    handler: async (ctx, { setKey }) => {
        const key = await resolveSetKey(ctx.db, setKey);
        const items = await ctx.db
            .query("items")
            .withIndex("by_setKey_and_key", (q) => q.eq("setKey", key))
            .collect();
        const itemMap = new Map(items.map((i) => [i.nameId ?? i.key ?? "", i]));
        return items
            .filter((i) => i.composition && i.composition.length === 2)
            .map((item) => {
                const comp1 = item.composition ? itemMap.get(item.composition[0]) : undefined;
                const comp2 = item.composition ? itemMap.get(item.composition[1]) : undefined;
                return {
                    ...item,
                    components: [comp1, comp2],
                };
            });
    },
});

