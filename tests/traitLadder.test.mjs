import assert from 'node:assert/strict'
import test from 'node:test'
import { planTraitLadder } from '../convex/traitLadderSolver.ts'

const unit = (key, traits, cost = 1, unlock) => ({ key, cost, traits: traits.map(id => ({ id })), unlock })
const trait = (key, minimum, name = key) => ({ key, minimum, name })
const quest = level => ({ level, conditions: ['Complete the unlock quest'] })

test('replaces a temporary level-7 unit with two new units to activate more traits at level 8', () => {
  const wanted = ['A', 'B', 'C', 'D', 'E', 'F']
  const anchors = wanted.map((key, i) => unit(key, i ? ['emblem'] : ['emblem', 'left', 'right']))
  const options = [unit('Ekko', ['left', 'right']), unit('Jax', ['one', 'two', 'three']), unit('Vi', ['one', 'two', 'three'])]
  const traits = [trait('emblem', 7), ...['left', 'right', 'one', 'two', 'three'].map(key => trait(key, 2))]
  const [{ stages: [seven, eight] }] = planTraitLadder([...anchors, ...options], traits, 'emblem', new Set(wanted), 7, 8)
  assert.deepEqual(seven.units, [...wanted, 'Ekko'])
  assert.deepEqual(seven.activeTraits.map(t => t.key), ['emblem', 'left', 'right'])
  assert.deepEqual(eight.removed, ['Ekko'])
  assert.deepEqual(eight.added, ['Jax', 'Vi'])
  assert.deepEqual(eight.gainedTraits, ['one', 'two', 'three'])
  assert.deepEqual(eight.lostTraits, ['left', 'right'])
  assert.equal(eight.activeTraits.length, 4)
  assert.equal(seven.emblemHolder, 'Ekko')
  assert.ok(['Jax', 'Vi'].includes(eight.emblemHolder))
})

test('never fields pre-shop units or a quest-gated anchor early, and counts a two-slot unit as two', () => {
  const small = Array.from({ length: 8 }, (_, i) => unit(`Starter ${i}`, ['emblem']))
  const champions = [...small, unit('Shop 5', ['bonus'], 5), unit('DA_BaronNashor19', ['bonus'], 7, quest(8))]
  const wanted = new Set(['DA_BaronNashor19'])
  const [plan] = planTraitLadder(champions, [trait('emblem', 4), trait('bonus', 1)], 'emblem', wanted, 4, 8)
  assert.deepEqual(plan.stages.map(stage => stage.level), [4, 5, 6, 7, 8])
  for (const stage of plan.stages.slice(0, 3)) {
    assert.ok(stage.units.every(key => key.startsWith('Starter')))
    assert.equal(stage.emblemHolder, null)
  }
  assert.ok(plan.stages[3].units.every(key => key.startsWith('Starter')), 'one trait does not justify a shop 5-cost at Lv7')
  assert.ok(plan.stages[4].units.includes('DA_BaronNashor19'))
  assert.equal(plan.stages[4].units.length, 7)
  assert.deepEqual(planTraitLadder(champions, [trait('emblem', 4)], 'emblem', wanted, 4, 7), [])
})

test('does not plan around extremely rare 4-cost rolls at levels 5 and 6, even for a final anchor', () => {
  const starters = Array.from({ length: 8 }, (_, i) => unit(`Starter ${i}`, ['emblem']))
  const mel = unit('Mel', ['mel'], 4)
  const plans = planTraitLadder([...starters, mel], [trait('emblem', 2), trait('mel', 1)], 'emblem', new Set(['Mel']), 5, 7)
  assert.ok(plans.length)
  for (const { stages: [five, six, seven] } of plans) {
    assert.ok(!five.units.includes('Mel') && !six.units.includes('Mel'))
    assert.ok(seven.units.includes('Mel'))
  }
})

test('uses eligible quest unlocks despite expensive gold tiers, but still penalizes ordinary 5-costs until level 8', () => {
  const fillers = Array.from({ length: 9 }, (_, i) => unit(`Starter ${i}`, ['emblem']))
  const earlyQuest = unit('Quest 4', ['early'], 4, quest(5))
  const pyke = unit('Pyke', ['pyke'], 5, quest(7))
  const shop = unit('Shop 5', ['shop'], 5)
  const [plan] = planTraitLadder([...fillers, earlyQuest, pyke, shop], [
    trait('emblem', 2), trait('early', 1), trait('pyke', 1), trait('shop', 1),
  ], 'emblem', new Set(), 4, 8)
  const [four, five, six, seven, eight] = plan.stages
  assert.ok(!four.units.includes('Quest 4') && five.units.includes('Quest 4'))
  assert.ok(!six.units.includes('Pyke') && seven.units.includes('Pyke'))
  assert.ok(!seven.units.includes('Shop 5') && eight.units.includes('Shop 5'))
})

test('keeps a shared emblem holder and chooses fewer moves when boards activate the same number of traits', () => {
  const wanted = new Set(['A'])
  const roster = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map(key => unit(key, key === 'A' ? [] : ['emblem']))
  const plans = planTraitLadder(roster, [trait('emblem', 4)], 'emblem', wanted, 6, 7)
  assert.ok(plans.length > 1)
  for (const { stages: [six, seven] } of plans) {
    assert.equal(six.emblemHolder, 'A')
    assert.equal(seven.emblemHolder, 'A')
    assert.deepEqual(seven.removed, [])
    assert.equal(seven.added.length, 1)
  }
})
