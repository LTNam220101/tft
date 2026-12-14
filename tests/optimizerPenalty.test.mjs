import assert from 'node:assert/strict'
import test from 'node:test'
import { highCostUnitPenalty } from '../convex/optimizerSetBonuses.ts'

const quest = level => ({ level, conditions: ['Complete the unlock quest'] })

test('exempts 4- and 5-cost units when their unlock quest is available', () => {
    assert.equal(highCostUnitPenalty({ cost: 5, unlock: quest(7) }, 7), 0)
    assert.equal(highCostUnitPenalty({ cost: 5, unlock: quest(7) }, 8), 0)
    assert.equal(highCostUnitPenalty({ cost: 4, unlock: quest(7) }, 7), 0)
    assert.equal(highCostUnitPenalty({ cost: 5, unlock: quest(undefined) }, 7), 0)
})

test('preserves penalties for future quests, ordinary shop units, and forced 7-cost picks', () => {
    assert.equal(highCostUnitPenalty({ cost: 5, unlock: quest(8) }, 7), -50)
    assert.equal(highCostUnitPenalty({ cost: 5, unlock: quest(8) }, 8), 0)
    assert.equal(highCostUnitPenalty({ cost: 4 }, 7), -16)
    assert.equal(highCostUnitPenalty({ cost: 5 }, 8), -25)
    assert.equal(highCostUnitPenalty({ cost: 5, unlock: { level: 7, conditions: [] } }, 7), -50)
    assert.equal(highCostUnitPenalty({ cost: 7, unlock: quest(8) }, 8), -25)
    assert.equal(highCostUnitPenalty({ cost: 5 }, 9), 0)
})
