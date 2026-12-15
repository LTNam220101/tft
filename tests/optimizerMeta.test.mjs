import assert from 'node:assert/strict'
import test from 'node:test'
import { createOptimizerMetaPrior } from '../convex/optimizerMeta.ts'

const SET = 'TFTSet19'
const NOW = 2_000_000_000_000
const DAY = 86_400_000
const keys = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']
const roster = [...keys, 'I', 'J', 'K', 'DA_BaronNashor19'].map(key => ({ key }))
const traits = ['Rock', 'Jazz'].map(key => ({ key, effects: [{ min_units: 2 }] }))
const row = (id, lineup, games, mean, traitIds = ['rock']) => ({
  id, lineup: lineup.map(key => key.toLowerCase()), games, placementSum: games * mean, traitIds,
})
const strong = row('rock:a', keys, 80, 3)
const input = (comps, overrides = {}) => ({
  setKey: SET, window: '24h', cohort: 'all', generatedAt: NOW - 1000, newestGameAt: NOW - 5000,
  matches: 100, comps, ...overrides,
})
const prior = (comps, overrides, slots = 8) => createOptimizerMetaPrior(input(comps, overrides), SET, slots, roster, traits, NOW)

test('rewards placement rather than popularity and shrinks or caps the evidence', () => {
  const score = p => p.score(new Set(keys), { Rock: 2 }).points
  assert.equal(score(prior([strong])), 8)
  assert.equal(score(prior([row('rock:a', keys, 20, 3)])), 4)
  assert.equal(score(prior([row('rock:a', keys, 200, 4.5)])), 0)
  assert.equal(score(prior([row('rock:a', keys, 200, 8)])), -8)
  assert.deepEqual(prior([row('rock:a', keys, 200, 8)]).seedLineups, [])
  assert.deepEqual(prior([strong]).seedLineups, [keys])
})

test('matches the closest roster with its core active and weighs flexible slots less', () => {
  const near = [...keys.slice(0, 6), 'I', 'J']
  const score = prior([strong])
  assert.equal(score.score(new Set(near), { Rock: 2 }).points, 4.5)
  assert.equal(score.score(new Set(near), { Rock: 1 }), null)
  assert.equal(score.score(new Set([...keys.slice(0, 5), 'I', 'J', 'K']), { Rock: 2 }), null)
  assert.equal(score.score(new Set([...keys.slice(1), 'I']), { Rock: 2 }), null, 'missing the archetype carry')
  const weakerExact = row('rock+jazz', near, 80, 6, ['rock', 'jazz'])
  const opposite = prior([strong, weakerExact])
  assert.equal(opposite.score(new Set(near), { Rock: 2, Jazz: 2 }).points, -8)
})

test('ignores expired or low-volume data, other sets, and lineups at the wrong slot count', () => {
  for (const override of [{ matches: 24 }, { generatedAt: NOW - DAY }, { newestGameAt: NOW - DAY }, { setKey: 'TFTSet18' }, { window: '7d' }, { cohort: 'gold-platinum' }]) {
    assert.equal(prior([strong], override), null)
  }
  assert.equal(prior([row('rock:a', keys, 19, 1)]), null)
  assert.equal(prior([row('rock:a', [...keys.slice(0, 7), 'UNKNOWN'], 80, 3)]), null)
  assert.equal(prior([row('rock:a', [...keys.slice(0, 7), 'A'], 80, 3)]), null)
  const baron = row('rock:a', [...keys.slice(0, 7), 'DA_BaronNashor19'], 80, 3)
  assert.equal(prior([baron]), null)
  assert.deepEqual(prior([baron], {}, 9).seedLineups, [[...keys.slice(0, 7), 'DA_BaronNashor19']])
})
