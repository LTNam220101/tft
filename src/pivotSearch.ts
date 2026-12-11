import { getChampionSlotCost } from '../convex/gameRules'
import type { BoardUnit } from './SavedBoards'

type Champion = { key?: string; name?: string; cost?: number; iconPath?: string; isLocked?: boolean; unlock?: { level?: number } }
type TraitTier = { key: string; name: string; tier: number }
type TierChange = { key: string; name: string; from: number; to: number }
export type Pivot = {
    add: Champion & { key: string; cost: number }
    remove?: BoardUnit
    hex: number
    gold: number
    tierDelta: number
    changes: Array<TierChange>
    slotsUsed: number
}

function compare(a: Pivot, b: Pivot) {
    return b.tierDelta - a.tierDelta || a.gold - b.gold ||
        (a.remove?.star ?? 1) - (b.remove?.star ?? 1) ||
        a.add.key.localeCompare(b.add.key) || (a.remove?.hex ?? -1) - (b.remove?.hex ?? -1)
}

export function findPivots({ slots, units, champions, level, setKey, protectInvested, evaluate }: {
    slots: ReadonlyArray<string | null>
    units: ReadonlyArray<BoardUnit>
    champions: ReadonlyMap<string, Champion>
    level: number
    setKey: string
    protectInvested: boolean
    evaluate: (units: Array<string>, incoming?: string) => ReadonlyArray<TraitTier>
}) {
    const baselineKeys = units.map(unit => unit.key)
    const onBoard = new Set(baselineKeys)
    const slotsUsed = baselineKeys.reduce((sum, key) => sum + getChampionSlotCost(champions.get(key)), 0)
    const baseTraits = evaluate(baselineKeys)
    const baseTiers = new Map(baseTraits.map(trait => [trait.key, trait.tier]))
    const baseScore = baseTraits.reduce((sum, trait) => sum + trait.tier, 0)
    const emptyHex = slots.indexOf(null)
    const available = [...champions.values()].filter((champion): champion is Pivot['add'] =>
        !!champion.key && !onBoard.has(champion.key) && champion.cost !== undefined &&
        champion.cost > 0 && champion.cost < 7 &&
        (!champion.isLocked || (setKey === 'TFTSet19' && (champion.unlock?.level ?? 0) <= level)),
    )
    const additions: Array<Pivot> = []
    const swaps: Array<Pivot> = []
    const consider = (remove?: BoardUnit) => {
        const hex = remove?.hex ?? emptyHex
        if (hex < 0) return
        const retainedSlots = slotsUsed - (remove ? getChampionSlotCost(champions.get(remove.key)) : 0)
        const room = level - retainedSlots
        if (room < 1) return
        const kept = remove ? baselineKeys.filter(key => key !== remove.key) : baselineKeys
        const draft = [...kept, '']
        for (const add of available) {
            const nextSlots = retainedSlots + getChampionSlotCost(add)
            if (nextSlots > level || nextSlots < Math.min(slotsUsed, level)) continue
            draft[kept.length] = add.key
            const traits = evaluate(draft, add.key)
            const tierDelta = traits.reduce((sum, trait) => sum + trait.tier, -baseScore)
            if (tierDelta <= 0) continue
            const tiers = new Map(traits.map(trait => [trait.key, trait.tier]))
            const changes: Array<TierChange> = []
            for (const trait of traits) {
                const from = baseTiers.get(trait.key) ?? 0
                if (from < trait.tier) changes.push({ key: trait.key, name: trait.name, from, to: trait.tier })
            }
            for (const trait of baseTraits) {
                const to = tiers.get(trait.key) ?? 0
                if (to < trait.tier) changes.push({ key: trait.key, name: trait.name, from: trait.tier, to })
            }
            const group = remove ? swaps : additions
            group.push({ add, remove, hex, gold: add.cost, tierDelta, slotsUsed: nextSlots, changes })
        }
    }
    consider()
    for (const unit of units) {
        if (protectInvested && ((unit.star ?? 1) > 1 || unit.items.length)) continue
        consider(unit)
    }
    return [...additions.sort(compare).slice(0, 3), ...swaps.sort(compare).slice(0, 3)]
}
