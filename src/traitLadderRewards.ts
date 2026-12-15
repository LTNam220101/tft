// Set 19 reward thresholds: https://tftflow.com/tables/set19/trait-ladder
const REWARD_MILESTONES = [2, 3, 4, 5, 6, 7, 8, 9, 13, 14]

export type TraitLadderRewardStep = {
  newMilestones: Array<number>
  highestMilestone: number | null
  nextMilestone: number | null
}

/** Track reward eligibility across the plan, not rewards actually claimed in-game. */
export function getTraitLadderRewardProgress(traitCounts: ReadonlyArray<number>): Array<TraitLadderRewardStep> {
  let cursor = 0
  return traitCounts.map(count => {
    const start = cursor
    while (cursor < REWARD_MILESTONES.length && REWARD_MILESTONES[cursor] <= count) cursor++
    return {
      newMilestones: REWARD_MILESTONES.slice(start, cursor),
      highestMilestone: cursor > 0 ? REWARD_MILESTONES[cursor - 1] : null,
      nextMilestone: REWARD_MILESTONES.at(cursor) ?? null,
    }
  })
}
