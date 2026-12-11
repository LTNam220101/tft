import { COMP_ROADMAP_NOTE_LIMIT, COMP_ROADMAP_STAGES, COMP_ROADMAP_TIMING_LIMIT } from '../convex/contentModel'
import { CompRoadmapStages } from './CompRoadmapStages'
import type { CompRoadmap, CompRoadmapStage } from '../convex/contentModel'
import { getImageUrl } from '~/utils'

type Choice = { key: string; name: string; iconPath?: string; slots: number; cost?: number }
type Choices = ReadonlyMap<string, Choice>
type Styles = { input: string; button: string }
const levels = Array.from({ length: 10 }, (_, index) => index + 1)

export function CompRoadmapEditor({ roadmap, generated, generating, choices, finalKeys, styles, onChange }: {
    roadmap?: CompRoadmap
    generated?: CompRoadmap
    generating: boolean
    choices: Choices | undefined
    finalKeys: ReadonlyArray<string>
    styles: Styles
    onChange: (roadmap: CompRoadmap | undefined) => void
}) {
    return <section className="space-y-3 rounded-lg border border-white/10 p-3" aria-label="Comp roadmap">
        <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
                <h3 className="text-sm font-bold">Stage 2–4 roadmap</h3>
                <p className="text-xs text-gray-300">{roadmap ? 'Curated roadmap. Save to publish your edits.' : 'Generated from this final board. Customize to publish an override.'}</p>
            </div>
            {roadmap ? <button type="button" className={styles.button} onClick={() => onChange(undefined)}>Reset roadmap to generated</button> :
                <button type="button" className={styles.button} disabled={!generated || !choices} onClick={() => onChange(generated)}>Customize roadmap</button>}
        </div>
        {roadmap ? COMP_ROADMAP_STAGES.map(stage => {
            const key = `stage${stage}` as const
            return <StageEditor key={key} number={stage} stage={roadmap[key]} choices={choices} finalKeys={finalKeys} styles={styles}
                onChange={value => onChange({ ...roadmap, [key]: value })} />
        }) : generated && choices ? <CompRoadmapStages roadmap={generated} champions={choices} /> :
            <p className="text-xs text-gray-400" role="status">{generating ? 'Generating a roadmap…' : 'Select a valid final board to preview the roadmap.'}</p>}
    </section>
}

function StageEditor({ number, stage, choices, finalKeys, styles, onChange }: {
    number: number
    stage: CompRoadmapStage
    choices: Choices | undefined
    finalKeys: ReadonlyArray<string>
    styles: Styles
    onChange: (stage: CompRoadmapStage) => void
}) {
    const used = stage.keys.reduce((slots, key) => slots + (choices?.get(key)?.slots ?? 1), 0)
    const selected = new Set(stage.keys)
    return <fieldset className="min-w-0 space-y-2 rounded-lg border border-white/10 bg-gray-950/60 p-2.5">
        <legend className="px-1 text-sm font-bold text-amber-200">Stage {number}</legend>
        <div className="grid grid-cols-[6rem_minmax(0,1fr)] gap-2 text-xs font-semibold">
            <label className="space-y-1">
                <span>Level</span>
                <select className={styles.input} value={stage.level} onChange={event => onChange({ ...stage, level: Number(event.target.value) })}>
                    {levels.map(level => <option key={level} value={level}>{level}</option>)}
                </select>
            </label>
            <label className="space-y-1">
                <span>Timing</span>
                <input className={styles.input} value={stage.timing} maxLength={COMP_ROADMAP_TIMING_LIMIT}
                    onChange={event => onChange({ ...stage, timing: event.target.value })} />
            </label>
        </div>
        <p className={`text-xs ${used > stage.level ? 'text-red-300' : 'text-gray-300'}`}>{used} / {stage.level} board slots</p>
        {stage.keys.length > 0 && <ul className="space-y-1" aria-label={`Stage ${number} champions`}>
            {stage.keys.map(key => {
                const choice = choices?.get(key)
                const name = choice?.name ?? key
                const target = stage.itemHolders.find(entry => entry.championKey === key)?.targetKey ?? ''
                return <li key={key} className="flex flex-wrap items-center gap-2 rounded-lg bg-white/5 px-2 py-1 text-xs">
                    <span className="flex min-w-0 flex-1 items-center gap-1.5">
                        {choice?.iconPath && <img className="size-6 shrink-0 rounded object-cover" alt="" src={getImageUrl(choice.iconPath)} loading="lazy" />}
                        <span className="wrap-break-word">{name}</span>
                    </span>
                    <button type="button" className={styles.button} aria-label={`Remove ${name} from Stage ${number}`} onClick={() => onChange({
                        ...stage, keys: stage.keys.filter(selectedKey => selectedKey !== key), itemHolders: stage.itemHolders.filter(entry => entry.championKey !== key),
                    })}>Remove</button>
                    <select aria-label={`Stage ${number} item destination for ${name}`} className={styles.input} value={target} onChange={event => {
                        const targetKey = event.target.value
                        const itemHolders = stage.itemHolders.filter(entry => entry.championKey !== key)
                        if (targetKey) itemHolders.push({ championKey: key, targetKey })
                        onChange({ ...stage, itemHolders })
                    }}>
                        <option value="">Not a temporary item holder</option>
                        {target && !finalKeys.includes(target) && <option value={target}>Unavailable target: {choices?.get(target)?.name ?? target}</option>}
                        {finalKeys.filter(finalKey => finalKey !== key).map(finalKey => <option key={finalKey} value={finalKey}>Hold items for {choices?.get(finalKey)?.name ?? finalKey}</option>)}
                    </select>
                </li>
            })}
        </ul>}
        <label className="block space-y-1 text-xs font-semibold">
            <span>Add stage champion</span>
            <select className={styles.input} value="" disabled={!choices || used >= stage.level} onChange={event => onChange({ ...stage, keys: [...stage.keys, event.target.value] })}>
                <option value="" disabled>Select a champion</option>
                {choices && Array.from(choices.values(), choice => !selected.has(choice.key) && <option key={choice.key} value={choice.key} disabled={used + choice.slots > stage.level}>
                    {choice.name}{choice.slots > 1 && ` (${choice.slots} slots)`}
                </option>)}
            </select>
        </label>
        <label className="block space-y-1 text-xs font-semibold">
            <span>Leveling / rolling notes</span>
            <textarea className={styles.input} rows={2} maxLength={COMP_ROADMAP_NOTE_LIMIT} value={stage.strategy}
                onChange={event => onChange({ ...stage, strategy: event.target.value })} />
        </label>
        <label className="block space-y-1 text-xs font-semibold">
            <span>Pivot notes <span className="font-normal text-gray-400">(optional)</span></span>
            <textarea className={styles.input} rows={2} maxLength={COMP_ROADMAP_NOTE_LIMIT} value={stage.pivot}
                onChange={event => onChange({ ...stage, pivot: event.target.value })} />
        </label>
    </fieldset>
}
