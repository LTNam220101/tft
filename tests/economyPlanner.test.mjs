import assert from 'node:assert/strict'
import test from 'node:test'
import { planEconomy, planLevelTiming } from '../src/economyPlanner.ts'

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

const xpRules = { toNext: { 7: 60, 8: 68, 9: 68 }, maxLevel: 10, amount: 4, cost: 4 }
const levelInput = { gold: 32, rounds: 4, baseIncome: 5, bonusIncome: 0, level: 7, xp: 40, targetLevel: 8, reserve: 20, xpPerRound: 2 }

test('uses saved interest and passive XP to find when leveling meets the reserve', () => {
    const timings = planLevelTiming(levelInput, xpRules)
    assert.deepEqual(timings.map(row => [row.gold, row.xpGold, row.rollGold]), [
        [32, 20, null], [40, 20, 0], [49, 16, 13], [58, 16, 22], [68, 12, 36],
    ])
    assert.deepEqual(timings[1], { round: 1, gold: 40, xpGold: 20, afterLevel: 20, rollGold: 0, level: 8, xp: 2 })
})

test('adds XP across multiple levels and never offers unaffordable roll budgets', () => {
    const timings = planLevelTiming({ ...levelInput, xp: 59, targetLevel: 9, rounds: 1 }, xpRules)
    assert.deepEqual(timings.map(row => [row.xpGold, row.afterLevel, row.rollGold]), [[72, -40, null], [68, -28, null]])
})

test('allows natural leveling without purchases, carries XP, and stops at level cap', () => {
    const free = planLevelTiming({ ...levelInput, xp: 59, rounds: 1 }, xpRules)[1]
    assert.equal(free.xpGold, 0)
    assert.equal(free.xp, 1)
    const cap = planLevelTiming({ ...levelInput, level: 9, xp: 67, targetLevel: 10, rounds: 1 }, xpRules)[1]
    assert.deepEqual([cap.level, cap.xp, cap.xpGold], [10, 0, 0])
})
