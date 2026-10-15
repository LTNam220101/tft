import type { CompositionBalance } from './optimizerRoles'
import { v } from 'convex/values'
import { action } from './_generated/server'
import { api, internal } from './_generated/api'
import { ACTIVE_SET_KEY } from './gameConfig'
import {
  applyMissFortuneOptionalTraitToCounts,
  teamHasMissFortune,
} from './optimizerMissFortune'
import {
  countActiveDefensiveTraits,
  evaluateTeamCompositionBalance,
  getChampionRole,
  getChampionSlotCost,
  getTeamTotalSlots,
  getChampionTraitAmount,
} from './optimizerRoles'
import {
  scoreCoreTraitContribution,
  setSpecificTeamScoreDelta,
} from './optimizerSetBonuses'

/** Minimum distinct active region traits for `suggestWorldRunes` (tune per set if the mode rules change). */
const WORLD_RUNE_MIN_ACTIVE_REGIONS = 4

export const suggestTeams = action({
  args: {
    traitLadder: v.optional(v.boolean()),
    emblemIds: v.array(v.string()), // IDs or Keys of emblems
    teamSize: v.number(),
    mode: v.optional(
      v.union(v.literal('wide'), v.literal('deep'), v.literal('bronze')),
    ),
    mustHaveChampIds: v.optional(v.array(v.string())), // IDs of champions to force include
    blockedChampIds: v.optional(v.array(v.string())), // IDs of champions to exclude
    anonId: v.optional(v.string()),
    clerkId: v.optional(v.string()),
  },
  handler: async (
    ctx,
    {
      emblemIds,
      teamSize,
      mode = 'deep',
      mustHaveChampIds = [],
      blockedChampIds = [],
      anonId,
      clerkId,
    },
  ) => {
    const quota = await ctx.runMutation(
      internal.users.consumeOptimizerUseInternal,
      {
        anonId,
        clerkId,
      },
    )
    if (!quota.allowed) {
      throw new Error('FREE_LIMIT_EXCEEDED')
    }

    const allChampions: any[] = await ctx.runQuery(
      internal.queries.getChampions,
      {
        setKey: ACTIVE_SET_KEY,
      },
    )
    const traits: any[] = await ctx.runQuery(api.queries.getTraits, {
      setKey: ACTIVE_SET_KEY,
    })
    const items: any[] = await ctx.runQuery(internal.queries.getItemsInternal, {
      setKey: ACTIVE_SET_KEY,
    })

    const traitMap = new Map(traits.map((t) => [t.key || t._id, t]))

    // Filter out locked champions (where isLocked is true) AND blocked champions
    const champions = allChampions.filter(
      (c: any) => c.isLocked !== true && !blockedChampIds.includes(c._id),
    )

    // Find the mandatory champions
    const lockedInChamps = allChampions.filter((c: any) =>
      mustHaveChampIds.includes(c._id),
    )
    const initialSlots = getTeamTotalSlots(lockedInChamps)
    const targetSlots = Math.max(teamSize, initialSlots)

    // Map each emblem ID to its corresponding trait key
    const emblemTraitKeys = emblemIds
      .map((id) => {
        const item = items.find((i: any) => i.key === id)
        if (!item) return null
        const traitName = item.name?.replace(' Emblem', '')
        const foundTrait = traits.find((t) => t.name === traitName)
        return foundTrait?.key
      })
      .filter(Boolean) as string[]

    const emblemCounts: Record<string, number> = {}
    for (const tk of emblemTraitKeys) {
      emblemCounts[tk] = (emblemCounts[tk] || 0) + 1
    }

    let beam: Array<{
      champions: Array<any>
      usedKeys: Set<string>
      nativeCounts: Record<string, number>
      score: number
      key: string
      mfBranch: string | null
      balance: CompositionBalance
      slots: number
    }> = [
      {
        champions: lockedInChamps,
        usedKeys: new Set(lockedInChamps.map((c: any) => c.key!)),
        nativeCounts: getNativeCounts(lockedInChamps),
        score: 0,
        key: lockedInChamps
          .map((c: any) => c.key!)
          .sort()
          .join(','),
        mfBranch: null,
        balance: {
          scoreDelta: 0,
          tankCount: 0,
          bruiserCount: 0,
          frontlineCount: 0,
          frontlineScore: 0,
          carryCount: 0,
          adCarryCount: 0,
          apCarryCount: 0,
          damageFocus: 'none',
          supportCount: 0,
          status: 'balanced',
        },
        slots: initialSlots,
      },
    ]

    const initialScoreObj = calculateTeamScoreFromCounts(
      beam[0].nativeCounts,
      beam[0].slots,
      emblemCounts,
      traitMap,
      mode,
      beam[0].champions,
      ACTIVE_SET_KEY,
      targetSlots,
    )
    beam[0].score = initialScoreObj.score
    beam[0].balance = initialScoreObj.balance

    const beamWidth = 60
    const maxSteps = Math.max(0, targetSlots - initialSlots)

    for (let step = 0; step < maxSteps; step++) {
      if (beam.every((state) => state.slots >= targetSlots)) {
        break
      }

      const nextCandidates: Array<{
        champions: Array<any>
        score: number
        usedKeys: Set<string>
        nativeCounts: Record<string, number>
        key: string
        mfBranch: string | null
        balance: CompositionBalance
        slots: number
      }> = []
      const seenKeys = new Set<string>()

      for (const state of beam) {
        if (state.slots >= targetSlots) {
          if (!seenKeys.has(state.key)) {
            seenKeys.add(state.key)
            nextCandidates.push(state)
          }
          continue
        }

        const remainingSlots = targetSlots - state.slots

        for (const candidate of champions) {
          if (state.usedKeys.has(candidate.key!)) continue

          const candidateSlots = getChampionSlotCost(candidate)
          if (candidateSlots > remainingSlots) continue

          const nativeForFilters = state.nativeCounts

          const hasSharedTrait = candidate.traits?.some(
            (t: any) =>
              nativeForFilters[t.id] !== undefined ||
              emblemCounts[t.id] !== undefined,
          )

          // Filter: candidate must share at least 1 trait with current team/emblems
          // if it's not the very first champion (and no emblems).
          if (
            state.champions.length > 0 ||
            Object.keys(emblemCounts).length > 0
          ) {
            const isComplete = isTeamComplete(
              nativeForFilters,
              emblemCounts,
              traitMap,
              targetSlots,
            )
            if (!hasSharedTrait && !isComplete) continue
          }

          const newNativeCounts = { ...state.nativeCounts }
          if (candidate.traits) {
            for (const t of candidate.traits) {
              const amount = getChampionTraitAmount(candidate, t)
              newNativeCounts[t.id] = (newNativeCounts[t.id] || 0) + amount
            }
          }

          const newTeam = [...state.champions, candidate]
          const newTeamKeys = [
            ...Array.from(state.usedKeys),
            candidate.key!,
          ].sort()
          const teamKey = newTeamKeys.join(',')

          const mfBranch: string | null = state.mfBranch ?? null
          const dedupeKey = `${teamKey}|${mfBranch ?? ''}`
          if (seenKeys.has(dedupeKey)) continue
          seenKeys.add(dedupeKey)

          const newSlots = state.slots + candidateSlots

          const { score, balance } = calculateTeamScoreFromCounts(
            newNativeCounts,
            newSlots,
            emblemCounts,
            traitMap,
            mode,
            newTeam,
            ACTIVE_SET_KEY,
            targetSlots,
          )

          nextCandidates.push({
            champions: newTeam,
            score,
            usedKeys: new Set(newTeamKeys),
            nativeCounts: newNativeCounts,
            key: dedupeKey,
            mfBranch,
            balance,
            slots: newSlots,
          })
        }
      }

      if (nextCandidates.length === 0) break

      // Prune beam
      beam = nextCandidates
        .sort((a, b) => {
          if (b.score !== a.score) return b.score - a.score
          return a.key.localeCompare(b.key)
        })
        .slice(0, beamWidth)
    }

    const fullStates = beam.filter((state) => state.slots >= targetSlots)
    const finalBeam = fullStates.length > 0 ? fullStates : beam

    return finalBeam.map((state) => ({
      champions: state.champions.map((champ: any) => ({
        ...champ,
        role: getChampionRole(champ),
        slotCost: getChampionSlotCost(champ),
      })),
      score: state.score,
      balance: state.balance,
      slots: state.slots,
      activeTraits: getActiveTraitsFromCounts(
        state.nativeCounts,
        state.slots,
        emblemCounts,
        traitMap,
        ACTIVE_SET_KEY,
        state.champions,
        state.mfBranch ?? null,
      ),
      ...(state.mfBranch != null ? { missFortuneBranch: state.mfBranch } : {}),
    }))
  },
})

export const suggestWorldRunes = action({
  args: {
    emblemIds: v.array(v.string()), // IDs of region emblems
    mustHaveChampIds: v.optional(v.array(v.string())),
    blockedChampIds: v.optional(v.array(v.string())),
  },
  handler: async (
    ctx,
    { emblemIds, mustHaveChampIds = [], blockedChampIds = [] },
  ) => {
    const allChampions: any[] = await ctx.runQuery(
      internal.queries.getChampions,
      {
        setKey: ACTIVE_SET_KEY,
      },
    )
    const traits: any[] = await ctx.runQuery(api.queries.getTraits, {
      setKey: ACTIVE_SET_KEY,
    })
    const items: any[] = await ctx.runQuery(internal.queries.getItemsInternal, {
      setKey: ACTIVE_SET_KEY,
    })

    const traitMap = new Map(traits.map((t) => [t.key || t._id, t]))
    const champions = allChampions.filter(
      (c: any) => c.isLocked !== true && !blockedChampIds.includes(c._id),
    )
    const lockedInChamps = allChampions.filter((c: any) =>
      mustHaveChampIds.includes(c._id),
    )

    const emblemTraitKeys = emblemIds
      .map((id) => {
        const item = items.find((i: any) => i.key === id)
        if (!item) return null
        const traitName = item.name?.replace(' Emblem', '')
        const foundTrait = traits.find((t) => t.name === traitName)
        return foundTrait?.key
      })
      .filter(Boolean) as string[]

    const emblemCounts: Record<string, number> = {}
    for (const tk of emblemTraitKeys) {
      emblemCounts[tk] = (emblemCounts[tk] || 0) + 1
    }

    // Iterate through team sizes
    for (let size = 1; size <= 6; size++) {
      if (size < lockedInChamps.length) continue

      let beam: any[] = [
        {
          champions: lockedInChamps,
          usedKeys: new Set(lockedInChamps.map((c: any) => c.key!)),
          nativeCounts: getNativeCounts(lockedInChamps),
          score: 0,
          key: lockedInChamps
            .map((c: any) => c.key!)
            .sort()
            .join(','),
        },
      ]
      beam[0].score = calculateRegionScoreFromCounts(
        beam[0].nativeCounts,
        lockedInChamps.length,
        emblemCounts,
        traitMap,
        beam[0].champions,
      )

      const beamWidth = 40

      for (let step = lockedInChamps.length; step < size; step++) {
        const nextCandidates: any[] = []
        const seenKeys = new Set<string>()

        for (const state of beam) {
          for (const candidate of champions) {
            if (state.usedKeys.has(candidate.key!)) continue

            const hasSharedTrait = candidate.traits?.some(
              (t: any) =>
                state.nativeCounts[t.id] !== undefined ||
                emblemCounts[t.id] !== undefined,
            )

            if (
              state.champions.length > 0 ||
              Object.keys(emblemCounts).length > 0
            ) {
              const isComplete = isTeamComplete(
                state.nativeCounts,
                emblemCounts,
                traitMap,
                size,
              )
              if (!hasSharedTrait && !isComplete) continue
            }

            const newNativeCounts = { ...state.nativeCounts }
            if (candidate.traits) {
              for (const t of candidate.traits) {
                const amount = getChampionTraitAmount(candidate, t)
                newNativeCounts[t.id] = (newNativeCounts[t.id] || 0) + amount
              }
            }

            const newTeam = [...state.champions, candidate]
            const newTeamKeys = [
              ...Array.from(state.usedKeys),
              candidate.key!,
            ].sort()
            const teamKey = newTeamKeys.join(',')

            if (seenKeys.has(teamKey)) continue
            seenKeys.add(teamKey)

            const score = calculateRegionScoreFromCounts(
              newNativeCounts,
              newTeam.length,
              emblemCounts,
              traitMap,
              newTeam,
            )

            nextCandidates.push({
              champions: newTeam,
              score: score,
              usedKeys: new Set(newTeamKeys),
              nativeCounts: newNativeCounts,
              key: teamKey,
            })
          }
        }

        beam = nextCandidates
          .sort((a, b) => {
            if (b.score !== a.score) return b.score - a.score
            return a.key.localeCompare(b.key)
          })
          .slice(0, beamWidth)
      }

      const validResults = beam.filter(
        (state: any) =>
          countActiveRegionsFromCounts(
            state.nativeCounts,
            state.champions.length,
            emblemCounts,
            traitMap,
          ) >= WORLD_RUNE_MIN_ACTIVE_REGIONS,
      )

      if (validResults.length > 0) {
        return validResults
          .map((state: any) => {
            const totalCost = state.champions.reduce(
              (sum: number, c: any) => sum + (c.cost || 0),
              0,
            )
            const regionCount = countActiveRegionsFromCounts(
              state.nativeCounts,
              state.champions.length,
              emblemCounts,
              traitMap,
            )
            return {
              champions: state.champions,
              score: regionCount * 1000 - totalCost,
              activeTraits: getActiveTraitsFromCounts(
                state.nativeCounts,
                state.champions.length,
                emblemCounts,
                traitMap,
              ),
              teamSize: size,
              totalCost,
            }
          })
          .sort((a: any, b: any) => b.score - a.score)
          .slice(0, 10)
      }
    }

    return []
  },
})

function getNativeCounts(team: any[]) {
  const nativeCounts: Record<string, number> = {}
  for (const c of team) {
    if (c.traits) {
      for (const t of c.traits) {
        const amount = getChampionTraitAmount(c, t)
        nativeCounts[t.id] = (nativeCounts[t.id] || 0) + amount
      }
    }
  }
  return nativeCounts
}

/**
 * @param teamSize Current roster length (beam step) — emblem slots.
 * @param targetTeamSize Requested final board size — 4★/5★ cost penalties.
 * @param mfOptionalTrait Set 17: MF optional trait id for this beam branch (`null` if N/A).
 */
function calculateTeamScoreFromCounts(
  nativeCounts: Record<string, number>,
  teamSize: number,
  emblemCounts: Record<string, number>,
  traitMap: Map<string, any>,
  mode: 'wide' | 'deep' | 'bronze',
  team: Array<any>,
  setKey: string,
  targetTeamSize: number,
): { score: number; balance: CompositionBalance } {
  let rawTraitCounts: Record<string, number> = { ...nativeCounts }

  // Add emblems
  for (const [traitId, count] of Object.entries(emblemCounts)) {
    const native = nativeCounts[traitId] || 0
    const availableHolders = teamSize - native
    rawTraitCounts[traitId] = native + Math.min(count, availableHolders)
  }

  let totalScore = scoreCoreTraitContribution(
    rawTraitCounts,
    traitMap,
    mode,
    emblemCounts,
  )

  totalScore += setSpecificTeamScoreDelta(
    setKey,
    rawTraitCounts,
    traitMap,
    team,
  )

  // Cost Penalty
  for (const c of team) {
    totalScore += c.cost
  }

  // Cost-tier penalty only when optimizing *for* that final board size (not at intermediate beam steps).
  if (targetTeamSize === 7) {
    for (const c of team) {
      const cost = c.cost ?? 0
      if (cost === 5) totalScore -= 50
      else if (cost === 4) totalScore -= 16
    }
  } else if (targetTeamSize === 8) {
    for (const c of team) {
      if ((c.cost ?? 0) === 5) totalScore -= 25
    }
  }

  // Tactical board composition evaluation: tank/frontline vs carry/backline balance
  const activeDefensiveTraitsCount = countActiveDefensiveTraits(
    rawTraitCounts,
    traitMap,
  )
  const balance = evaluateTeamCompositionBalance(
    team,
    teamSize,
    targetTeamSize,
    activeDefensiveTraitsCount,
  )
  totalScore += balance.scoreDelta

  return { score: totalScore, balance }
}

function calculateRegionScoreFromCounts(
  nativeCounts: Record<string, number>,
  teamSize: number,
  emblemCounts: Record<string, number>,
  traitMap: Map<string, any>,
  team: any[],
) {
  let score = 0
  const rawTraitCounts: Record<string, number> = { ...nativeCounts }

  for (const [traitId, count] of Object.entries(emblemCounts)) {
    const native = nativeCounts[traitId] || 0
    const availableHolders = teamSize - native
    rawTraitCounts[traitId] = native + Math.min(count, availableHolders)
  }

  for (const [traitId, count] of Object.entries(rawTraitCounts)) {
    const traitDef = traitMap.get(traitId)
    if (traitDef?.isRegion) {
      const active = traitDef.effects?.some(
        (eff: any) => count >= eff.min_units,
      )
      if (active) score += 100
      else score += count * 5
    }
  }

  // Cost Penalty
  for (const c of team) {
    score -= c.cost * c.cost || 0
  }

  return score
}

function countActiveRegionsFromCounts(
  nativeCounts: Record<string, number>,
  teamSize: number,
  emblemCounts: Record<string, number>,
  traitMap: Map<string, any>,
) {
  let regionCount = 0
  const rawTraitCounts: Record<string, number> = { ...nativeCounts }

  for (const [traitId, count] of Object.entries(emblemCounts)) {
    const native = nativeCounts[traitId] || 0
    const availableHolders = teamSize - native
    rawTraitCounts[traitId] = native + Math.min(count, availableHolders)
  }

  for (const [traitId, count] of Object.entries(rawTraitCounts)) {
    const traitDef = traitMap.get(traitId)
    if (traitDef?.isRegion) {
      const active = traitDef.effects?.some(
        (eff: any) => count >= eff.min_units,
      )
      if (active) regionCount++
    }
  }
  return regionCount
}

function isTeamComplete(
  nativeCounts: Record<string, number>,
  emblemCounts: Record<string, number>,
  traitMap: Map<string, any>,
  teamSize: number,
) {
  const rawTraitCounts: Record<string, number> = { ...nativeCounts }
  for (const [traitId, count] of Object.entries(emblemCounts)) {
    const native = nativeCounts[traitId] || 0
    const availableHolders = teamSize - native
    rawTraitCounts[traitId] = native + Math.min(count, availableHolders)
  }

  for (const [traitId, count] of Object.entries(rawTraitCounts)) {
    if (count === 0) continue
    const traitDef = traitMap.get(traitId)
    if (!traitDef) continue

    if (traitDef.unique) {
      // Unique traits are complete at 1 (some might be different but usually 1)
      // If they are > 0, we assume they are "complete" for the sake of branching
      continue
    }

    const effects = traitDef.effects || []
    const isAtMilestone = effects.some((eff: any) => count === eff.min_units)
    if (!isAtMilestone) return false
  }
  return true
}

function getActiveTraitsFromCounts(
  nativeCounts: Record<string, number>,
  teamSize: number,
  emblemCounts: Record<string, number>,
  traitMap: Map<string, any>,
  setKey?: string,
  team?: any[],
  mfOptionalTrait?: string | null,
) {
  let displayCounts: Record<string, number> = { ...nativeCounts }

  for (const [traitId, count] of Object.entries(emblemCounts)) {
    const native = nativeCounts[traitId] || 0
    const availableHolders = teamSize - native
    displayCounts[traitId] = native + Math.min(count, availableHolders)
  }

  if (
    setKey === 'TFTSet17' &&
    mfOptionalTrait != null &&
    team &&
    teamHasMissFortune(team)
  ) {
    displayCounts = applyMissFortuneOptionalTraitToCounts(
      displayCounts,
      team,
      mfOptionalTrait,
    )
  }

  const active = []
  for (const [traitId, count] of Object.entries(displayCounts)) {
    const traitDef = traitMap.get(traitId)
    if (!traitDef || !traitDef.effects) continue

    const activeMilestones = traitDef.effects.filter(
      (eff: any) => count >= eff.min_units,
    )

    if (activeMilestones.length > 0 || traitDef.unique) {
      const currentMilestone =
        activeMilestones.length > 0
          ? activeMilestones[activeMilestones.length - 1].min_units
          : 0

      active.push({
        key: traitId,
        name: traitDef.name,
        count,
        unique: !!traitDef.unique,
        isRegion: !!traitDef.isRegion,
        iconPath: traitDef.iconPath,
        description: traitDef.description,
        innateConstants: traitDef.innateConstants,
        tier: activeMilestones.length,
        totalTiers: traitDef.effects.length,
        currentMilestone,
        allMilestones: traitDef.effects.map((e: any) => e.min_units),
        effects: traitDef.effects,
      })
    }
  }
  return active.sort((a, b) => b.tier - a.tier || b.count - a.count)
}
