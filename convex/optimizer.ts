import { v } from 'convex/values'
import { internal } from './_generated/api'
import { action } from './_generated/server'
import { loadActiveSetData } from './activeSet'
import {
  applyMissFortuneOptionalTraitToCounts,
  teamHasMissFortune,
} from './optimizerMissFortune'
import {
  evaluateTeamCompositionBalance,
  getChampionRole,
} from './optimizerRoles'
import { COLLAB_TRAIT_ID, SMEECH_UNLOCK, getChampionSlotCost, getChampionTraitAmount, getEmblemTraitAmount } from './gameRules'
import {
  highCostUnitPenalty,
  recordScore,
  scoreCoreTraitContribution,
  setSpecificTeamScoreDelta,
} from './optimizerSetBonuses'
import type { ActionCtx } from './_generated/server'
import type { CompositionBalance } from './optimizerRoles'
import type { ScoreLine } from './optimizerSetBonuses'

async function getCollabKeys(ctx: ActionCtx, setKey: string, key: string): Promise<Set<string>> {
  const members: Array<string> = await ctx.runQuery(internal.content.collabMembers, { setKey, key })
  return new Set(members)
}

/** Minimum distinct active region traits for `suggestWorldRunes` (tune per set if the mode rules change). */
const WORLD_RUNE_MIN_ACTIVE_REGIONS = 4

type ScoreBreakdown = {
  traits: Array<ScoreLine>
  balance: Array<ScoreLine>
  adjustments: Array<ScoreLine>
}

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
    championStars: v.optional(v.record(v.string(), v.union(v.literal(1), v.literal(2), v.literal(3)))),
    collabPresetKey: v.optional(v.string()),
    unlockSmeech: v.optional(v.boolean()),
  },
  handler: async (
    ctx,
    {
      emblemIds,
      teamSize,
      mode: requestedMode = 'deep',
      mustHaveChampIds = [],
      blockedChampIds = [],
      championStars = {},
      collabPresetKey,
      unlockSmeech = false,
    },
  ) => {
    const {
      setKey,
      champions: roster,
      traits,
      items,
    } = await loadActiveSetData(ctx, ['champions', 'traits', 'items'])

    const isSet19 = setKey === 'TFTSet19'
    const findingSmeech = isSet19 && unlockSmeech
    const mode = isSet19 && requestedMode === 'bronze' ? 'wide' : requestedMode
    const collabName = traits.find((t) => t.key === COLLAB_TRAIT_ID)?.name
    const collabKeys = isSet19 && collabPresetKey
      ? await getCollabKeys(ctx, setKey, collabPresetKey)
      : null
    const allChampions = collabName && collabKeys
      ? roster.map((c) => c.key && collabKeys.has(c.key) && !c.traits?.some((t) => t.id === COLLAB_TRAIT_ID)
          ? { ...c, traits: [...(c.traits ?? []), { id: COLLAB_TRAIT_ID, name: collabName, amount: 1 }] }
          : c)
      : roster
    const availableRoster = findingSmeech
      ? allChampions.filter((c) => c.key !== SMEECH_UNLOCK.championKey)
      : allChampions
    const traitMap = new Map(traits.map((t) => [t.key || t._id, t]))

    // Find the mandatory champions
    const lockedInChamps = availableRoster.filter((c) =>
      mustHaveChampIds.includes(c._id),
    )
    const initialSlots = lockedInChamps.reduce((sum, champ) => sum + getChampionSlotCost(champ), 0)
    const targetSlots = findingSmeech ? SMEECH_UNLOCK.level : Math.max(teamSize, initialSlots)
    if (initialSlots > targetSlots) return []

    const blockedIds = new Set(blockedChampIds)
    // Seven-cost units can only enter through the mandatory picks above.
    // Other Set 19 unlocks remain eligible once their required level is met.
    const champions = availableRoster.filter((c) =>
      !blockedIds.has(c._id) &&
      c.cost !== 7 &&
      (c.isLocked !== true || (isSet19 && (c.unlock?.level ?? 0) <= targetSlots)),
    )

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
      slots: number
    }> = [
      {
        champions: lockedInChamps,
        usedKeys: new Set(lockedInChamps.map((c: any) => c.key!)),
        nativeCounts: getNativeCounts(lockedInChamps, championStars),
        score: 0,
        key: lockedInChamps
          .map((c: any) => c.key!)
          .sort()
          .join(','),
        mfBranch: null,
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
      setKey,
      targetSlots,
      championStars,
      findingSmeech,
    )
    beam[0].score = initialScoreObj.score

    const beamWidth = findingSmeech ? 140 : 60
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
          if (!findingSmeech && (state.champions.length > 0 || Object.keys(emblemCounts).length > 0)) {
            const isComplete = isTeamComplete(
              nativeForFilters,
              emblemCounts,
              traitMap,
              targetSlots,
              state.champions,
              championStars,
            )
            if (!hasSharedTrait && !isComplete) continue
          }

          const newNativeCounts = { ...state.nativeCounts }
          if (candidate.traits) {
            for (const t of candidate.traits) {
              const amount = getChampionTraitAmount(candidate, t, championStars[candidate.key ?? ''])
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

          const { score } = calculateTeamScoreFromCounts(
            newNativeCounts,
            newSlots,
            emblemCounts,
            traitMap,
            mode,
            newTeam,
            setKey,
            targetSlots,
            championStars,
            findingSmeech,
          )

          nextCandidates.push({
            champions: newTeam,
            score,
            usedKeys: new Set(newTeamKeys),
            nativeCounts: newNativeCounts,
            key: dedupeKey,
            mfBranch,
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
    const finalBeam = findingSmeech || fullStates.length > 0 ? fullStates : beam

    return finalBeam.flatMap((state) => {
      const activeTraits = getActiveTraitsFromCounts(
        state.nativeCounts,
        state.slots,
        emblemCounts,
        traitMap,
        setKey,
        state.champions,
        state.mfBranch,
        championStars,
      )
      if (findingSmeech && activeTraits.filter((t) => !t.unique && t.tier > 0).length < SMEECH_UNLOCK.activeTraits) {
        return []
      }

      const scoreBreakdown: ScoreBreakdown = { traits: [], balance: [], adjustments: [] }
      const { score, balance } = calculateTeamScoreFromCounts(
        state.nativeCounts, state.slots, emblemCounts, traitMap, mode,
        state.champions, setKey, targetSlots, championStars, findingSmeech, scoreBreakdown,
      )
      return [{
        champions: state.champions.map((champ: any) => ({
          ...champ,
          role: getChampionRole(champ),
          slotCost: getChampionSlotCost(champ),
        })),
        score,
        balance,
        scoreBreakdown,
        slots: state.slots,
        activeTraits,
        ...(state.mfBranch != null ? { missFortuneBranch: state.mfBranch } : {}),
      }]
    })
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
    const {
      champions: allChampions,
      traits,
      items,
    } = await loadActiveSetData(ctx, ['champions', 'traits', 'items'])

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

function getNativeCounts(team: Array<{key?: string; name?: string; traits?: Array<{id: string; name: string; amount: number}>}>, stars: Record<string, number> = {}) {
  const nativeCounts: Record<string, number> = {}
  for (const c of team) {
    if (c.traits) {
      for (const t of c.traits) {
        const amount = getChampionTraitAmount(c, t, stars[c.key ?? ''])
        nativeCounts[t.id] = (nativeCounts[t.id] || 0) + amount
      }
    }
  }
  return nativeCounts
}

function countsWithEmblems(
  nativeCounts: Record<string, number>,
  emblemCounts: Record<string, number>,
  teamSize: number,
  team?: ReadonlyArray<{ key?: string; traits?: ReadonlyArray<{ id: string }> }>,
  stars?: Record<string, number>,
) {
  const counts = { ...nativeCounts }
  for (const [traitId, count] of Object.entries(emblemCounts)) {
    const native = nativeCounts[traitId] ?? 0
    if (traitId === 'DA_KDA19' && team) {
      const holders = team.filter((c) => !c.traits?.some((trait) => trait.id === traitId))
      const contributions = holders.map((c) => getEmblemTraitAmount(traitId, stars?.[c.key ?? ''] ?? 1))
      contributions.sort((a, b) => b - a)
      counts[traitId] = native + contributions.slice(0, count).reduce((sum, amount) => sum + amount, 0)
    } else {
      counts[traitId] = native + Math.min(count, Math.max(0, teamSize - native))
    }
  }
  return counts
}

/**
 * @param teamSize Current roster length (beam step) — emblem slots.
 * @param targetTeamSize Requested final board size — 4★/5★ cost penalties.
 * @param breakdown Collect scoring details only for boards returned to the caller.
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
  championStars: Record<string, number>,
  findingSmeech: boolean,
  breakdown?: ScoreBreakdown,
): { score: number; balance: CompositionBalance } {
  const rawTraitCounts = countsWithEmblems(nativeCounts, emblemCounts, teamSize, team, championStars)

  let totalScore = scoreCoreTraitContribution(
    rawTraitCounts,
    traitMap,
    mode,
    emblemCounts,
    breakdown?.traits,
  )

  const setDelta = setSpecificTeamScoreDelta(
    setKey,
    rawTraitCounts,
    traitMap,
    team,
  )

  totalScore += setDelta
  if (breakdown) recordScore(breakdown.adjustments, 'Set-specific rules', setDelta)

  let rosterCost = 0
  let tierPenalty = 0
  for (const c of team) {
    rosterCost += c.cost
    tierPenalty += highCostUnitPenalty(c, targetTeamSize)
  }
  totalScore += rosterCost + tierPenalty
  if (breakdown) {
    recordScore(breakdown.adjustments, 'Champion gold cost', rosterCost)
    recordScore(breakdown.adjustments, `High-cost unit penalty at level ${targetTeamSize}`, tierPenalty)
  }

  const balance = evaluateTeamCompositionBalance(
    team,
    teamSize,
    targetTeamSize,
    breakdown?.balance,
  )
  totalScore += balance.scoreDelta

  if (findingSmeech) {
    // During the beam search, favor more completed synergies and then progress toward other first breakpoints.
    // The final result is independently filtered by the actual number of activated traits.
    for (const [traitId, count] of Object.entries(rawTraitCounts)) {
      const trait = traitMap.get(traitId)
      const first = trait?.effects?.[0]?.min_units
      if (!trait || trait.unique || !first) continue
      const points = count >= first ? 200 : 20 * count / first
      totalScore += points
      if (breakdown) {
        const name = trait.name ?? traitId
        recordScore(breakdown.adjustments, `Smeech: ${name} ${count}/${first}`, points)
      }
    }
  }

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
  team?: ReadonlyArray<{ key?: string; traits?: ReadonlyArray<{ id: string }> }>,
  championStars?: Record<string, number>,
) {
  const rawTraitCounts = countsWithEmblems(nativeCounts, emblemCounts, teamSize, team, championStars)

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
  championStars?: Record<string, number>,
) {
  let displayCounts = countsWithEmblems(nativeCounts, emblemCounts, teamSize, team, championStars)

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
