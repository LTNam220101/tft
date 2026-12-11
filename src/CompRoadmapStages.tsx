import { COMP_ROADMAP_STAGES } from '../convex/contentModel'
import type { CompRoadmap } from '../convex/contentModel'
import { COST_COLOR } from '~/arena/theme'
import { getImageUrl } from '~/utils'

type Champion = { name?: string; iconPath?: string; cost?: number }

export function CompRoadmapStages({ roadmap, champions }: {
    roadmap: CompRoadmap
    champions: ReadonlyMap<string, Champion>
}) {
    return <ol className="space-y-2">
        {COMP_ROADMAP_STAGES.map(stage => {
            const { level, timing, keys, itemHolders, strategy, pivot } = roadmap[`stage${stage}`]
            return <li key={stage} className="space-y-2 rounded-lg border border-white/10 bg-gray-950/60 p-2.5 text-xs">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                    <h3 className="font-bold text-amber-200">Stage {stage}</h3>
                    <p className="text-gray-200 wrap-break-word">Level {level} · {timing}</p>
                </div>
                {keys.length ? <ul className="flex flex-wrap gap-1" aria-label={`Stage ${stage} champions`}>
                    {keys.map(key => {
                        const unit = champions.get(key)
                        const color = unit?.cost === undefined ? undefined : COST_COLOR[unit.cost]
                        return <li key={key} className="flex min-w-0 items-center gap-1.5 rounded-md border border-white/10 bg-white/5 px-1 py-0.5 text-gray-100"
                            style={color ? { borderColor: color } : undefined}>
                            {unit?.iconPath && <img src={getImageUrl(unit.iconPath)} alt="" loading="lazy" className="size-5 shrink-0 rounded object-cover" />}
                            <span className="pr-0.5 wrap-break-word">{unit?.name ?? key}</span>
                            {unit?.cost !== undefined && <span className="pr-0.5 font-bold" style={{ color }} aria-label={`${unit.cost} gold`}>{unit.cost}g</span>}
                        </li>
                    })}
                </ul> : <p className="text-gray-300">No early board suggested. Use the upgraded units you find.</p>}
                {itemHolders.length > 0 && <div className="text-gray-300">
                    <p className="font-semibold text-gray-100">Temporary item holders</p>
                    <ul className="mt-0.5 space-y-0.5">
                        {itemHolders.map(({ championKey, targetKey }) => <li key={championKey} className="wrap-break-word">
                            {champions.get(championKey)?.name ?? championKey}<span aria-hidden="true"> → </span><span className="sr-only"> passes items to </span>{champions.get(targetKey)?.name ?? targetKey}
                        </li>)}
                    </ul>
                </div>}
                <p className="whitespace-pre-wrap text-gray-300 wrap-break-word"><strong className="text-gray-100">Level / roll:</strong> {strategy}</p>
                {pivot && <p className="whitespace-pre-wrap text-gray-300 wrap-break-word"><strong className="text-gray-100">Pivot:</strong> {pivot}</p>}
            </li>
        })}
    </ol>
}
