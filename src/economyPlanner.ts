export type EconomyInput = {
    gold: number
    spend: number
    rounds: number
    target: number
    baseIncome: number
    bonusIncome: number
}

function interestOn(gold: number) {
    return Math.min(5, Math.floor(gold / 10))
}

export function planEconomy({ gold, spend, rounds, target, baseIncome, bonusIncome }: EconomyInput) {
    const income = baseIncome + bonusIncome
    let hold = gold
    let planned = gold - spend
    const timeline = Array.from({ length: rounds }, (_, index) => {
        const holdInterest = interestOn(hold)
        const spendInterest = interestOn(planned)
        hold += income + holdInterest
        planned += income + spendInterest
        return { round: index + 1, hold, planned, holdInterest, spendInterest }
    })

    let maxSpend = null
    if (hold >= target) {
        // More spending can never increase ending gold under these income rules.
        let low = 0
        let high = gold
        while (low < high) {
            const candidate = Math.ceil((low + high) / 2)
            let ending = gold - candidate
            for (let round = 0; round < rounds && ending < target; round++) {
                ending += interestOn(ending) + income
            }
            if (ending >= target) low = candidate
            else high = candidate - 1
        }
        maxSpend = low
    }

    return { timeline, hold, planned, maxSpend, interestLost: hold - planned - spend }
}

type LevelTimingInput = Pick<EconomyInput, 'gold' | 'rounds' | 'baseIncome' | 'bonusIncome'> & {
    level: number
    xp: number
    targetLevel: number
    reserve: number
    xpPerRound: number
}

type XpRules = { toNext: Readonly<Record<number, number>>; maxLevel: number; amount: number; cost: number }

export function planLevelTiming(input: LevelTimingInput, rules: XpRules) {
    let required = 0
    for (let level = input.level; level < input.targetLevel; level++) required += rules.toNext[level]

    let gold = input.gold
    const income = input.baseIncome + input.bonusIncome
    return Array.from({ length: input.rounds + 1 }, (_, round) => {
        if (round > 0) gold += income + interestOn(gold)
        const earned = input.xp + round * input.xpPerRound
        const purchases = Math.max(0, Math.ceil((required - earned) / rules.amount))
        const xpGold = purchases * rules.cost
        const afterLevel = gold - xpGold
        const rollGold = afterLevel >= input.reserve ? afterLevel - input.reserve : null

        let level = input.level
        let xp = earned + purchases * rules.amount
        while (level < rules.maxLevel && xp >= rules.toNext[level]) {
            xp -= rules.toNext[level]
            level++
        }
        return { round, gold, xpGold, afterLevel, rollGold, level, xp: level === rules.maxLevel ? 0 : xp }
    })
}
