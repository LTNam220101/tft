import assert from 'node:assert/strict'
import test from 'node:test'
import { fitSet19Emblems, keepDiverseBoards, scoreSet19Traits } from '../convex/optimizerSet19.ts'

const traits = new Map([
  ['rock', { effects: [3, 4, 5, 7].map(min_units => ({ min_units })) }],
  ['jazz', { effects: [{ min_units: 2 }] }],
  ['collab', { effects: [{ min_units: 2 }] }],
  ['solo', { unique: true, effects: [{ min_units: 1 }] }],
])
const champ = (key, ...native) => ({ key, traits: native.map(id => ({ id })) })

test('wide favors breadth, deep favors depth, and an emblem does not multiply the same breakpoint', () => {
  const wideBoard = { rock: 3, jazz: 2, collab: 2, solo: 1 }
  const deepBoard = { rock: 5, solo: 1 }
  const score = (board, mode) => scoreSet19Traits(board, traits, mode, [], undefined, 0)
  assert.ok(score(wideBoard, 'wide') > score(deepBoard, 'wide'))
  assert.ok(score(wideBoard, 'deep') < score(deepBoard, 'deep'))
  for (const mode of ['wide', 'deep']) {
    assert.equal(scoreSet19Traits(deepBoard, traits, mode, [['rock', 1]], { rock: 1 }, 0), score(deepBoard, mode))
    assert.equal(scoreSet19Traits({ rock: 2 }, traits, mode, [], undefined, 0), 0)
    assert.ok(scoreSet19Traits({ rock: 2 }, traits, mode, [], undefined, 1) > 0)
  }
})

test('a two-slot unit is still one emblem holder and cannot carry a native emblem', () => {
  const team = [champ('DA_BaronNashor19', 'rock')]
  const result = fitSet19Emblems({ rock: 1 }, [['rock', 1], ['jazz', 2], ['collab', 1], ['solo', 1], ['extra', 1]], team, {})
  assert.equal(result.counts.rock, 1)
  assert.equal(result.fitted.rock, 0)
  assert.ok(result.fitted.jazz <= 1)
  assert.equal(Object.values(result.fitted).reduce((sum, n) => sum + n, 0), 3)
  const lines = []
  const score = scoreSet19Traits(result.counts, traits, 'deep', [['rock', 1]], result.fitted, 0, lines)
  assert.equal(score, (result.counts.solo ? 1 : 0) - 5)
  assert.ok(lines.some(line => line.label.includes('unassigned emblem') && line.points < 0))
})

test('emblems can move to other holders to make room, and K/DA counts eligible holder stars', () => {
  const team = [champ('a'), champ('b', 'd', 'e', 'f', 'g'), champ('c', 'a', 'b', 'c')]
  const emblems = 'abcdefg'.split('').map(id => [id, 1])
  const { fitted } = fitSet19Emblems({}, emblems, team, {})
  assert.deepEqual(fitted, { a: 1, b: 1, c: 1, d: 1, e: 1, f: 1, g: 1 })
  assert.deepEqual(fitSet19Emblems({}, emblems, team.toReversed(), {}).fitted, fitted)
  const kda = fitSet19Emblems({ DA_KDA19: 3 }, [['DA_KDA19', 1]], [champ('ahri', 'DA_KDA19'), champ('tank'), champ('carry')], { ahri: 3, tank: 1, carry: 2 })
  assert.equal(kda.counts.DA_KDA19, 5)
})

test('diverse beam keeps a disconnected core that would lose to one-unit variants', () => {
  const ranked = ['abcd', 'abce', 'abcf', 'wxyz'].map(id => ({ id, usedKeys: new Set(id) }))
  assert.deepEqual(keepDiverseBoards(ranked, 3, 1).map(board => board.id), ['abcd', 'wxyz', 'abce'])
  assert.deepEqual(keepDiverseBoards(ranked.slice(0, 3), 2, 1).map(board => board.id), ['abcd', 'abce'])
})
