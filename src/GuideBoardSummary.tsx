import { useMemo } from 'react'
import { getChampionSlotCost, getChampionTraitAmount } from '../convex/gameRules'
import { countActiveDefensiveTraits, evaluateTeamCompositionBalance } from '../convex/optimizerRoles'
import { scoreCoreTraitContribution } from '../convex/optimizerSetBonuses'
import type { Doc } from '../convex/_generated/dataModel'
import { getImageUrl } from '~/utils'

export function GuideBoardSummary({ championKeys, champions, traits, level }: {
    championKeys: ReadonlyArray<string>
    champions: ReadonlyMap<string, Doc<'champions'>>
    traits: Map<string, Doc<'traits'>>
    level: number
}) {
    const summary = useMemo(() => {
        const team = championKeys.flatMap(key => {
            const unit = champions.get(key)
            return unit ? [unit] : []
        })
        if (team.length !== championKeys.length) return null
        const counts: Record<string, number> = {}
        let slots = 0
        let gold = 0
        for (const unit of team) {
            slots += getChampionSlotCost(unit)
            gold += unit.cost ?? 0
            for (const trait of unit.traits ?? []) counts[trait.id] = (counts[trait.id] ?? 0) + getChampionTraitAmount(unit, trait)
        }
        const active = Object.entries(counts).flatMap(([key, count]) => {
            const trait = traits.get(key)
            const tiers = trait?.effects?.filter(effect => typeof effect.min_units === 'number' && count >= effect.min_units).length ?? 0
            return trait && tiers > 0 ? [{ key, trait, count, tiers }] : []
        }).sort((a, b) => Number(!!a.trait.unique) - Number(!!b.trait.unique) || b.tiers - a.tiers || b.count - a.count)
        const balance = evaluateTeamCompositionBalance(team, slots, level, countActiveDefensiveTraits(counts, traits))
        const score = Math.round(gold + scoreCoreTraitContribution(counts, traits, 'deep', {}) + balance.scoreDelta)
        return { active, balance, slots, score }
    }, [championKeys, champions, traits, level])

    if (!summary) return <p className="text-xs text-gray-400">Board assessment unavailable: missing champions.</p>
    const { active, balance, slots, score } = summary
    const assessment = balance.tankCount === 0 ? 'No main tank' : balance.carryCount === 0 ? 'No carry' : balance.frontlineScore < 2 ? 'Light frontline' : 'Tank and carry present'
    return <div className="space-y-2 border-y border-white/10 py-2">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs">
            <strong className="text-amber-200" title="Heuristic from trait breakpoints, unit costs and role balance. Not a win-rate estimate.">Board power: {score}</strong>
            <span className="text-gray-300">{slots}/{level} slots · {balance.tankCount} tank · {balance.bruiserCount} bruiser · {balance.carryCount} carry</span>
            <span className="text-gray-300">{assessment}</span>
        </div>
        {active.length ? <ul aria-label="Active traits" className="flex flex-wrap gap-1">
            {active.map(({ key, trait, count, tiers }) => <li key={key} className="flex items-center gap-1 rounded-md bg-white/10 px-1.5 py-1 text-xs text-gray-100" title={trait.unique ? 'Unique trait' : `Tier ${tiers}`}>
                {trait.iconPath && <img src={getImageUrl(trait.iconPath)} alt="" loading="lazy" className="size-4 object-contain" />}
                <span>{trait.name ?? key}</span><span className="font-semibold text-amber-200">{count}</span>
            </li>)}
        </ul> : <p className="text-xs text-gray-400">No active traits at 1★.</p>}
    </div>
}
