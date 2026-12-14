import assert from 'node:assert/strict'
import test from 'node:test'
import { planEconomy } from '../src/economyPlanner.ts'

const input = { gold: 32, spend: 10, rounds: 4, target: 50, baseIncome: 5, bonusIncome: 0 }

test('finds the last safe spend across compounding interest breakpoints', () => {
    const result = planEconomy(input)
    assert.equal(result.maxSpend, 12)
    assert.equal(result.interestLost, 5)
    assert.deepEqual(result.timeline.map(({ hold, planned }) => [hold, planned]), [[40, 29], [49, 36], [58, 44], [68, 53]])
    assert.equal(planEconomy({ ...input, spend: 12 }).planned, 51)
    assert.equal(planEconomy({ ...input, spend: 13 }).planned, 49)
})

test('distinguishes unreachable targets, must-save targets, and spending all gold', () => {
    const scenario = { ...input, gold: 49, spend: 0, rounds: 1, bonusIncome: 3 }
    assert.equal(planEconomy({ ...scenario, target: 62 }).maxSpend, null)
    assert.equal(planEconomy({ ...scenario, target: 61 }).maxSpend, 0)
    assert.equal(planEconomy({ ...scenario, target: 8, spend: 49 }).maxSpend, 49)
})

test('caps interest and calculates it before adding round income', () => {
    const { timeline } = planEconomy({ ...input, gold: 70, spend: 21, rounds: 2, bonusIncome: 2 })
    assert.deepEqual(timeline, [
        { round: 1, hold: 82, planned: 60, holdInterest: 5, spendInterest: 4 },
        { round: 2, hold: 94, planned: 72, holdInterest: 5, spendInterest: 5 },
    ])
})
