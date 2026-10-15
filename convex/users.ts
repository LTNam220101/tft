import { v } from 'convex/values'
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
} from './_generated/server'

export const FREE_OPTIMIZER_LIMIT = 5

export const upsertUser = mutation({
  args: {
    clerkId: v.string(),
    email: v.optional(v.string()),
    name: v.optional(v.string()),
    imageUrl: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity()
    const now = Date.now()

    const existing = await ctx.db
      .query('users')
      .withIndex('by_clerkId', (q) => q.eq('clerkId', args.clerkId))
      .first()

    if (existing) {
      await ctx.db.patch('users', existing._id, {
        email: args.email ?? existing.email,
        name: args.name ?? existing.name,
        imageUrl: args.imageUrl ?? existing.imageUrl,
        tokenIdentifier: identity?.tokenIdentifier ?? existing.tokenIdentifier,
        lastSeenAt: now,
      })
      return existing._id
    }

    return await ctx.db.insert('users', {
      clerkId: args.clerkId,
      tokenIdentifier: identity?.tokenIdentifier,
      email: args.email,
      name: args.name,
      imageUrl: args.imageUrl,
      optimizerUsageCount: 0,
      lastSeenAt: now,
    })
  },
})

export const getOptimizerQuota = query({
  args: {
    anonId: v.optional(v.string()),
    clerkId: v.optional(v.string()),
  },
  handler: async (ctx, { anonId, clerkId }) => {
    const identity = await ctx.auth.getUserIdentity()
    const isAuthenticated = Boolean(identity || clerkId)

    if (isAuthenticated) {
      const userDoc = clerkId
        ? await ctx.db
            .query('users')
            .withIndex('by_clerkId', (q) => q.eq('clerkId', clerkId))
            .first()
        : null

      return {
        isAuthenticated: true,
        usedCount: userDoc?.optimizerUsageCount ?? 0,
        remainingFreeUses: null as number | null,
        limit: FREE_OPTIMIZER_LIMIT,
        canUse: true,
      }
    }

    if (!anonId) {
      return {
        isAuthenticated: false,
        usedCount: 0,
        remainingFreeUses: FREE_OPTIMIZER_LIMIT,
        limit: FREE_OPTIMIZER_LIMIT,
        canUse: true,
      }
    }

    const guestDoc = await ctx.db
      .query('guestUsage')
      .withIndex('by_anonId', (q) => q.eq('anonId', anonId))
      .first()

    const usedCount = guestDoc?.usageCount ?? 0
    const remainingFreeUses = Math.max(0, FREE_OPTIMIZER_LIMIT - usedCount)

    return {
      isAuthenticated: false,
      usedCount,
      remainingFreeUses,
      limit: FREE_OPTIMIZER_LIMIT,
      canUse: usedCount < FREE_OPTIMIZER_LIMIT,
    }
  },
})

export const checkGuestQuotaInternal = internalQuery({
  args: {
    anonId: v.optional(v.string()),
    clerkId: v.optional(v.string()),
  },
  handler: async (
    ctx,
    { anonId, clerkId },
  ): Promise<{ allowed: boolean; usedCount: number }> => {
    const identity = await ctx.auth.getUserIdentity()
    if (identity || clerkId) {
      return { allowed: true, usedCount: 0 }
    }
    if (!anonId) {
      return { allowed: true, usedCount: 0 }
    }
    const guestDoc = await ctx.db
      .query('guestUsage')
      .withIndex('by_anonId', (q) => q.eq('anonId', anonId))
      .first()
    const usedCount = guestDoc?.usageCount ?? 0
    return {
      allowed: usedCount < FREE_OPTIMIZER_LIMIT,
      usedCount,
    }
  },
})

export const consumeOptimizerUseInternal = internalMutation({
  args: {
    anonId: v.optional(v.string()),
    clerkId: v.optional(v.string()),
  },
  handler: async (
    ctx,
    { anonId, clerkId },
  ): Promise<{
    allowed: boolean
    usedCount: number
    remainingFreeUses: number | null
  }> => {
    const identity = await ctx.auth.getUserIdentity()
    const now = Date.now()

    if (identity || clerkId) {
      if (clerkId) {
        const userDoc = await ctx.db
          .query('users')
          .withIndex('by_clerkId', (q) => q.eq('clerkId', clerkId))
          .first()
        if (userDoc) {
          const nextCount = (userDoc.optimizerUsageCount ?? 0) + 1
          await ctx.db.patch('users', userDoc._id, {
            optimizerUsageCount: nextCount,
            lastSeenAt: now,
          })
          return {
            allowed: true,
            usedCount: nextCount,
            remainingFreeUses: null,
          }
        }
      }
      return {
        allowed: true,
        usedCount: 1,
        remainingFreeUses: null,
      }
    }

    if (!anonId) {
      return {
        allowed: true,
        usedCount: 1,
        remainingFreeUses: FREE_OPTIMIZER_LIMIT - 1,
      }
    }

    const guestDoc = await ctx.db
      .query('guestUsage')
      .withIndex('by_anonId', (q) => q.eq('anonId', anonId))
      .first()

    const currentCount = guestDoc?.usageCount ?? 0
    if (currentCount >= FREE_OPTIMIZER_LIMIT) {
      return {
        allowed: false,
        usedCount: currentCount,
        remainingFreeUses: 0,
      }
    }

    const nextCount = currentCount + 1
    if (guestDoc) {
      await ctx.db.patch('guestUsage', guestDoc._id, {
        usageCount: nextCount,
        updatedAt: now,
      })
    } else {
      await ctx.db.insert('guestUsage', {
        anonId,
        usageCount: nextCount,
        updatedAt: now,
      })
    }

    return {
      allowed: true,
      usedCount: nextCount,
      remainingFreeUses: Math.max(0, FREE_OPTIMIZER_LIMIT - nextCount),
    }
  },
})
