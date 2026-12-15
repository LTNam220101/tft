import assert from 'node:assert/strict'
import { test } from 'node:test'
import { assessReference } from '../scripts/set19-extract/benchmarkMetrics.mjs'

const board = (score, ...keys) => ({ score, keys })

test('finds the exact roster regardless of unit order and uses actual output order on ties', () => {
  const result = assessReference(['pyke', 'mel'], [board(75, 'mel', 'locke'), board(75, 'mel', 'pyke')], 75, 1)
  assert.deepEqual(result, {
    exactRank: 2, exactTopK: false, bestOverlap: { shared: 2, total: 2, rank: 2 },
    referenceScore: 75, bestScore: 75, ifInserted: null,
  })
})

test('separates a missed high-scoring board from its closest lower-scoring variant', () => {
  const result = assessReference(['pyke', 'mel', 'bard'], [
    board(90, 'mel', 'jax', 'leona'), board(75, 'pyke', 'mel', 'galio'), board(75, 'pyke', 'swain', 'aurora'),
  ], 75, 1)
  assert.equal(result.exactRank, null)
  assert.deepEqual(result.ifInserted, [2, 4])
  assert.deepEqual(result.bestOverlap, { shared: 2, total: 3, rank: 2 })
  assert.equal(result.exactTopK, false)
})

test('an otherwise top-scoring miss remains a miss, even on an empty beam', () => {
  const fromEmpty = assessReference(['pyke'], [], 75, 10)
  assert.equal(fromEmpty.exactTopK, false)
  assert.equal(fromEmpty.bestScore, null)
  assert.deepEqual(fromEmpty.bestOverlap, { shared: 0, total: 1, rank: null })
  assert.deepEqual(fromEmpty.ifInserted, [1, 1])
  const fromWeak = assessReference(['pyke'], [board(50, 'jax')], 75, 10)
  assert.equal(fromWeak.exactRank, null)
  assert.deepEqual(fromWeak.ifInserted, [1, 1])
})
