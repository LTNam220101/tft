import { COLLAB_GROUPS } from './collabPresets'
import { COLLAB_TRAIT_ID, getChampionSlotCost, getChampionTraitAmount } from './gameRules'
import { getChampionRole } from './optimizerRoles'
import { SET19_BUILD_ITEMS } from './set19BuildSamples'
import type { ContentKind, ContentRecord } from './contentModel'
import type { Doc } from './_generated/dataModel'

const ROLE_ITEMS: Record<string, Array<string>> = {
    tank: ["gargoyle stoneplate", "warmog's armor", "steadfast heart", "dragon's claw", "bramble vest"],
    bruiser: ["bloodthirster", "titan's resolve", "sterak's gage", "hand of justice"],
    support: ["spear of shojin", "ionic spark", "sunfire cape", "statikk shiv"],
    carry: ["infinity edge", "last whisper", "guinsoo's rageblade", "giant slayer"],
    caster: ["spear of shojin", "jeweled gauntlet", "rabadon's deathcap", "archangel's staff"],
}

export function generateContent(kind: ContentKind, setKey: string, champions: Array<Doc<'champions'>>, items: Array<Doc<'items'>>, traits: Array<Doc<'traits'>>): Array<ContentRecord> {
    if (kind === 'collab') {
        if (setKey !== 'TFTSet19') return []
        const byName = new Map(champions.filter(champ => !champ.traits?.some(trait => trait.id === COLLAB_TRAIT_ID)).map(champ => [champ.name, champ.key]))
        return COLLAB_GROUPS.flatMap((names, index) => {
            const keys = names.map(name => byName.get(name))
            if (!keys.every((key): key is string => !!key)) return []
            return [{ kind, key: `group-${index + 1}`, title: `Collab ${index + 1}`, keys, notes: '', hidden: false, edited: false }]
        })
    }
    if (kind === 'build') {
        const itemByName = new Map(items.filter(item => item.itemType === 'normal' && item.key).map(item => [item.name?.toLowerCase(), item.key!]))
        const itemKeys = new Set(items.map(item => item.key))
        return champions.flatMap(champ => {
            if (!champ.key || !champ.name) return []
            if (setKey === 'TFTSet19') {
                const keys = (SET19_BUILD_ITEMS[champ.key] ?? []).filter(key => itemKeys.has(key))
                return [{ kind, key: champ.key, title: champ.name, keys, notes: '', hidden: false, edited: false }]
            }
            const role = getChampionRole(champ)
            const caster = role === 'carry' && /magic damage|ability power/i.test(champ.ability?.desc ?? '') && !/physical damage/i.test(champ.ability?.desc ?? '')
            const keys = (ROLE_ITEMS[caster ? 'caster' : role] ?? ROLE_ITEMS.carry).map(name => itemByName.get(name)).filter((key): key is string => !!key).slice(0, 3)
            return [{ kind, key: champ.key, title: champ.name, keys, notes: '', hidden: false, edited: false }]
        })
    }

    const roster = champions.filter(champ => champ.key && champ.cost && champ.cost < 7 && !champ.isLocked)
        .sort((a, b) => (b.cost ?? 0) - (a.cost ?? 0) || a.key!.localeCompare(b.key!))
    const minimums = new Map<string, number>()
    for (const trait of traits) {
        const minimum = trait.effects?.[0]?.min_units
        if (trait.key && !trait.unique && typeof minimum === 'number' && minimum >= 2) minimums.set(trait.key, minimum)
    }
    const result: Array<ContentRecord> = []
    const level = 8
    for (const trait of traits) {
        if (!trait.key || !trait.name || !minimums.has(trait.key)) continue
        const target = trait.key
        const counts = new Map<string, number>()
        const board: Array<string> = []
        let slots = 0
        while (slots < level) {
            let best: (typeof roster)[number] | undefined
            let bestScore = -1
            for (const champion of roster) {
                if (board.includes(champion.key!) || slots + getChampionSlotCost(champion) > level) continue
                let score = 0
                for (const synergy of champion.traits ?? []) {
                    const minimum = minimums.get(synergy.id)
                    if (!minimum) continue
                    const before = counts.get(synergy.id) ?? 0
                    if (before >= minimum) continue
                    const after = before + getChampionTraitAmount(champion, synergy)
                    score += synergy.id === target ? 30 : 1
                    if (after >= minimum) score += 4
                }
                if (score > bestScore) { bestScore = score; best = champion }
            }
            if (!best) break
            board.push(best.key!)
            slots += getChampionSlotCost(best)
            for (const synergy of best.traits ?? []) counts.set(synergy.id, (counts.get(synergy.id) ?? 0) + getChampionTraitAmount(best, synergy))
        }
        if (slots === level && (counts.get(target) ?? 0) >= minimums.get(target)!) {
            result.push({ kind, key: target, title: trait.name, keys: board, notes: '', level, hidden: false, edited: false })
        }
    }
    return result
}
