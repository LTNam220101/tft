import { getChampionSlotCost, getChampionTraitAmount } from './gameRules'
import { getChampionRole, isFrontlineRole } from './optimizerRoles'
import type { ChampionRole } from './optimizerRoles'
import type { CompRoadmap, CompRoadmapStage } from './contentModel'
import type { Doc } from './_generated/dataModel'

const MILESTONES = [
    { level: 4, maxCost: 2, timing: 'Around 2-1', strategy: 'Level if you can add a useful unit or complete a trait. Buy pairs from natural shops instead of rolling for this exact opener.' },
    { level: 6, maxCost: 3, timing: 'Around 3-2', strategy: 'Level if you can improve the board without draining your economy. Roll a little for immediate upgrades only if you are losing badly; otherwise save.' },
    { level: 8, maxCost: 4, timing: 'Around 4-2', strategy: 'Roll for immediate carry and frontline upgrades if your board is weak. If you are stable, save for later upgrades or the next level.' },
] as const

type CompBoard = { keys: ReadonlyArray<string>; level: number }
export type CompRoadmapGenerator = (board: CompBoard) => CompRoadmap

type Unit = {
    key: string
    name: string
    cost: number
    slots: number
    gated: boolean
    role: ChampionRole
    damageType?: 'ad' | 'ap'
    traits: Array<{ id: string; amount: number }>
}

export function createCompRoadmapGenerator(champions: ReadonlyArray<Doc<'champions'>>, traits: ReadonlyArray<Doc<'traits'>>): CompRoadmapGenerator {
    const breakpoints = new Map<string, Array<number>>()
    for (const trait of traits) {
        if (!trait.key || trait.unique) continue
        const tiers = new Set<number>()
        for (const effect of trait.effects ?? []) {
            const minimum = effect?.min_units
            if (Number.isInteger(minimum) && minimum >= 2) tiers.add(minimum)
        }
        if (tiers.size) breakpoints.set(trait.key, [...tiers].sort((a, b) => a - b))
    }
    const roster = new Map<string, Unit>()
    for (const champion of champions) {
        const { key, name, cost, detailedRole } = champion
        if (!key || cost === undefined || !Number.isInteger(cost) || cost < 1) continue
        const contributions = []
        for (const trait of champion.traits ?? []) {
            if (breakpoints.has(trait.id)) contributions.push({ id: trait.id, amount: getChampionTraitAmount(champion, trait) })
        }
        const role = getChampionRole(champion)
        const damageType = role === 'carry' ? carryDamageType(detailedRole, champion.ability?.desc) : undefined
        roster.set(key, {
            key, name: name || key, cost, slots: getChampionSlotCost(champion),
            gated: !!champion.isLocked || !!champion.unlock,
            role, damageType, traits: contributions,
        })
    }
    const candidates = [...roster.values()].filter(unit => !unit.gated && unit.cost <= 4)
        .sort((a, b) => a.key.localeCompare(b.key))

    return ({ keys, level }) => {
        const finalKeys = new Set(keys)
        const finalBoard = keys.flatMap(key => {
            const unit = roster.get(key)
            return unit ? [unit] : []
        })
        const finalCounts = new Map<string, number>()
        for (const unit of finalBoard) addTraits(finalCounts, unit)
        const coreTraits = new Set<string>()
        for (const [id, count] of finalCounts) if (count >= breakpoints.get(id)![0]) coreTraits.add(id)

        const boards: Array<Array<Unit>> = []
        let previousKeys = new Set<string>()
        for (const milestone of MILESTONES) {
            const capacity = Math.min(milestone.level, level)
            // Skip rare shop tiers even when technically available; a small final comp also caps its stage levels.
            const maxCost = Math.min(milestone.maxCost, capacity < 3 ? 1 : capacity < 5 ? 2 : capacity < 7 ? 3 : 4)
            const selected: Array<Unit> = []
            const selectedKeys = new Set<string>()
            const counts = new Map<string, number>()
            let slots = 0
            let frontline = 0
            let carries = 0
            while (slots < capacity) {
                let best: Unit | undefined
                let bestScore = -Infinity
                for (const unit of candidates) {
                    if (unit.cost > maxCost || unit.slots + slots > capacity || selectedKeys.has(unit.key)) continue
                    const onFinalBoard = finalKeys.has(unit.key)
                    const onPreviousBoard = previousKeys.has(unit.key)
                    let score = (onFinalBoard ? milestone.level * 2 : 0) + (onPreviousBoard ? 3 : 0) - (unit.slots - 1)
                    score += milestone.level === 8 && onFinalBoard ? unit.cost : maxCost - unit.cost
                    if (isFrontlineRole(unit.role)) {
                        if (!frontline) score += unit.role === 'tank' ? 16 : 13
                        else if (frontline < 2 && capacity >= 5) score += 5
                    }
                    if (unit.role === 'carry' && !carries) score += 14
                    for (const { id, amount } of unit.traits) {
                        const before = counts.get(id) ?? 0
                        const after = before + amount
                        const core = coreTraits.has(id)
                        for (const threshold of breakpoints.get(id)!) {
                            if (before >= threshold) continue
                            score += after >= threshold ? (core ? 8 : 5) : (core ? 2 : 1)
                            if (after < threshold) break
                        }
                    }
                    if (score > bestScore) {
                        best = unit
                        bestScore = score
                    }
                }
                if (!best) break
                selected.push(best)
                selectedKeys.add(best.key)
                slots += best.slots
                if (isFrontlineRole(best.role)) frontline++
                if (best.role === 'carry') carries++
                addTraits(counts, best)
            }
            boards.push(selected)
            previousKeys = selectedKeys
        }

        const [opener, midgame, transition] = boards
        return {
            stage2: makeStage(MILESTONES[0], level, opener, midgame, finalBoard, finalKeys, 'Stage 3'),
            stage3: makeStage(MILESTONES[1], level, midgame, transition, finalBoard, finalKeys, 'Stage 4'),
            stage4: makeStage(MILESTONES[2], level, transition, finalBoard, finalBoard, finalKeys, 'the final comp'),
        }
    }
}

function carryDamageType(detailedRole?: string, description = ''): Unit['damageType'] {
    if (detailedRole?.startsWith('ad_')) return 'ad'
    if (detailedRole?.startsWith('ap_')) return 'ap'
    const magic = /magic damage/i.test(description)
    const physical = /physical damage/i.test(description)
    return magic === physical ? undefined : magic ? 'ap' : 'ad'
}

function addTraits(counts: Map<string, number>, unit: Unit) {
    for (const { id, amount } of unit.traits) counts.set(id, (counts.get(id) ?? 0) + amount)
}

function makeStage(milestone: (typeof MILESTONES)[number], finalLevel: number, board: ReadonlyArray<Unit>, nextBoard: ReadonlyArray<Unit>,
    finalBoard: ReadonlyArray<Unit>, finalKeys: ReadonlySet<string>, nextLabel: string): CompRoadmapStage {
    const level = Math.min(milestone.level, finalLevel)
    const additions = nextBoard.filter(unit => !board.includes(unit))
    if (nextBoard === finalBoard) additions.sort((a, b) => b.cost - a.cost)
    const nextUnits = additions.slice(0, 2)
    const pivotNames = nextUnits.map(unit => unit.name).join(' and ')
    const outgoing = board.filter(unit => !nextBoard.includes(unit)).slice(0, 2)
    const pivot = pivotNames ? `For ${nextLabel}, look for ${pivotNames}${nextUnits.some(unit => unit.gated) ? ' once any unlocks are met' : ''}. ${outgoing.length
        ? `Keep ${outgoing.map(unit => unit.name).join(' and ')} until replacements are ready and fit the board.`
        : 'Add them when you have room without dropping upgraded units just to match the example.'}`
        : 'Keep your upgraded core. Use open slots for upgrades or useful traits.'
    return {
        level,
        timing: level === milestone.level ? milestone.timing : `${milestone.timing} · use spare slots for upgraded units`,
        keys: board.map(unit => unit.key),
        itemHolders: selectItemHolders(board, finalBoard, finalKeys),
        strategy: milestone.strategy,
        pivot,
    }
}

function selectItemHolders(board: ReadonlyArray<Unit>, finalBoard: ReadonlyArray<Unit>, finalKeys: ReadonlySet<string>): CompRoadmapStage['itemHolders'] {
    const holders: CompRoadmapStage['itemHolders'] = []
    for (const role of ['tank', 'carry'] as const) {
        let target: Unit | undefined
        let targetScore = -Infinity
        for (const unit of finalBoard) {
            if (unit.role !== role && (role !== 'tank' || unit.role !== 'bruiser')) continue
            const score = unit.cost + (unit.role === role ? 10 : 0)
            if (score > targetScore) {
                target = unit
                targetScore = score
            }
        }
        if (!target || board.includes(target)) continue
        let holder: Unit | undefined
        let bestScore = -Infinity
        for (const unit of board) {
            if (finalKeys.has(unit.key) || (unit.role !== role && (role !== 'tank' || unit.role !== 'bruiser'))) continue
            if (role === 'carry' && target.damageType && unit.damageType && unit.damageType !== target.damageType) continue
            const match = target.damageType && target.damageType === unit.damageType
            const score = unit.cost + (unit.role === role ? 4 : 0) + (match ? 4 : 0)
            if (score > bestScore) {
                holder = unit
                bestScore = score
            }
        }
        if (holder) holders.push({ championKey: holder.key, targetKey: target.key })
    }
    return holders
}
