import assert from 'node:assert/strict'
import test from 'node:test'
import { getTraitLadderRewardProgress } from '../src/traitLadderRewards.ts'

test('10, 11, and 12 are progress toward 13, not reward milestones', () => {
  const [nine, ...rest] = getTraitLadderRewardProgress([9, 10, 11, 12, 13, 14])
  assert.deepEqual(nine, { newMilestones: [2, 3, 4, 5, 6, 7, 8, 9], highestMilestone: 9, nextMilestone: 13 })
  for (const step of rest.slice(0, 3)) {
    assert.deepEqual(step, { newMilestones: [], highestMilestone: 9, nextMilestone: 13 })
  }
  assert.deepEqual(rest[3], { newMilestones: [13], highestMilestone: 13, nextMilestone: 14 })
  assert.deepEqual(rest[4], { newMilestones: [14], highestMilestone: 14, nextMilestone: null })
})

test('dropping and regaining a breakpoint does not award it twice', () => {
  const steps = getTraitLadderRewardProgress([1, 8, 12, 13, 10, 13, 14])
  assert.deepEqual(steps[0], { newMilestones: [], highestMilestone: null, nextMilestone: 2 })
  assert.deepEqual(steps.slice(1).map(step => step.newMilestones), [[2, 3, 4, 5, 6, 7, 8], [9], [13], [], [], [14]])
  assert.equal(steps[4].nextMilestone, 14)
})
