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
