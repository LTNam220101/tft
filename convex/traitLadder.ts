import { ConvexError, v } from 'convex/values'
import { internal } from './_generated/api'
import { action } from './_generated/server'
import { loadActiveSetData } from './activeSet'
import { COLLAB_TRAIT_ID } from './gameRules'
import { planTraitLadder } from './traitLadderSolver'
import type { LadderPlan } from './traitLadderSolver'

export const suggest = action({
  args: {
    emblemKey: v.string(), championKeys: v.array(v.string()), startLevel: v.number(), targetLevel: v.number(),
    collabPresetKey: v.optional(v.string()),
    excludedChampionKeys: v.optional(v.array(v.string())),
    championStars: v.optional(v.record(v.string(), v.union(v.literal(1), v.literal(2), v.literal(3)))),
  },
  handler: async (ctx, { emblemKey, championKeys, excludedChampionKeys = [], championStars = {}, startLevel, targetLevel, collabPresetKey }): Promise<Array<LadderPlan>> => {
    if (!Number.isInteger(startLevel) || !Number.isInteger(targetLevel) || startLevel < 4 ||
        targetLevel < 7 || startLevel > targetLevel || targetLevel > 10 || championKeys.length > targetLevel) {
      throw new ConvexError('Choose a starting level of 4 or higher and a target level from 7 to 10.')
    }
    const { setKey, champions, traits, items } = await loadActiveSetData(ctx, ['champions', 'traits', 'items'])
    if (setKey !== 'TFTSet19') throw new ConvexError('Trait Ladder is available for Set 19.')
    const countedTraits = traits.flatMap(trait => {
      const minimum = trait.effects?.[0]?.min_units
      return trait.key && trait.name && !trait.unique && typeof minimum === 'number' && minimum > 0
        ? [{ key: trait.key, name: trait.name, minimum, breakpoints: trait.effects?.map(effect => effect.min_units) }] : []
    })
    const item = items.find(row => row.key === emblemKey)
    const emblemName = item?.name?.match(/^(.+) Emblem$/i)?.[1]
    const emblem = countedTraits.find(trait => trait.name === emblemName)
    if (!emblem) throw new ConvexError('Select an emblem that activates a non-unique trait.')
    const wanted = new Set(championKeys)
    const excluded = new Set(excludedChampionKeys)
    if (championKeys.some(key => excluded.has(key))) throw new ConvexError('A champion cannot be both included and excluded.')
    const collab = collabPresetKey
      ? new Set(await ctx.runQuery(internal.content.collabMembers, { setKey, key: collabPresetKey }))
      : null
    const roster = champions.flatMap(champion => {
      const { key, cost, unlock } = champion
      if (!key || excluded.has(key) || cost === undefined || (cost === 7 && !wanted.has(key)) || (champion.isLocked && !unlock)) return []
      const native = champion.traits ?? []
      return [{ key, cost, unlock, star: championStars[key], traits: collab?.has(key) && !native.some(trait => trait.id === COLLAB_TRAIT_ID)
        ? [...native, { id: COLLAB_TRAIT_ID, amount: 1 }] : native }]
    })
    const plans = planTraitLadder(roster, countedTraits, emblem.key, wanted, startLevel, targetLevel)
    if (!plans.length) throw new ConvexError('No board fits the chosen champions at this level. Raise the target or remove a champion.')
    return plans
  },
})
