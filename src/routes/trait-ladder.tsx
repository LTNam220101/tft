import { createFileRoute } from '@tanstack/react-router'
import { ConvexError } from 'convex/values'
import { useAction, useQuery } from 'convex/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../../convex/_generated/api'
import type { Doc } from '../../convex/_generated/dataModel'
import type { LadderPlan, LadderStage } from '../../convex/traitLadderSolver'
import { KDA_TRAIT_ID, getChampionSlotCost, getTraitLadderDefaultStar } from '../../convex/gameRules'
import type { ChampionStar } from '../../convex/gameRules'
import { Button, Notice, Page, PageHeader, Panel } from '~/ui/primitives'
import { TeamInputs, getIncludedStars } from '~/ui/TeamInputs'
import type { SelectedEmblem } from '~/ui/TeamInputs'
import { getImageUrl } from '~/utils'
import { getTraitLadderRewardProgress } from '~/traitLadderRewards'
import type { TraitLadderRewardStep } from '~/traitLadderRewards'

export const Route = createFileRoute('/trait-ladder')({
  head: () => ({ meta: [{ title: 'Trait Ladder — T-Flex-T' }, { name: 'description', content: 'Plan TFT Set 19 Trait Ladder boards and unit swaps at each level.' }] }),
  component: TraitLadderPage,
})

function TraitLadderPage() {
  const active = useQuery(api.sets.getActive)
  return <Page wide>
    <PageHeader eyebrow="Plan · Prismatic augment" title="Trait Ladder"
      description="Pick the emblem you rolled and the champions you want to play. Choose an end board to see what to field and swap at every level." />
    {active === undefined ? <Notice title="Loading Set 19">Getting the active set.</Notice>
      : active?.setKey !== 'TFTSet19' ? <Notice title="Available in Set 19">Switch the active set to Prismatic Tour to plan this augment.</Notice>
      : <Planner />}
  </Page>
}

type Settings = { emblem: string; champions: Array<string>; excluded: Array<string>; start: number; target: number; collab: string; stars: Record<string, ChampionStar> }
const LEVELS = [4, 5, 6, 7, 8, 9, 10]
type Catalog = ReadonlyMap<string, Doc<'champions'>>

function Planner() {
  const items = useQuery(api.queries.getItems, {})
  const units = useQuery(api.queries.listChampions, {})
  const traits = useQuery(api.queries.getTraits, {})
  const collabs = useQuery(api.content.list, { kind: 'collab' })
  const suggest = useAction(api.traitLadder.suggest)
  const [settings, setSettings] = useState<Settings>({ emblem: '', champions: [], excluded: [], start: 4, target: 9, collab: '', stars: {} })
  const [results, setResults] = useState<Array<LadderPlan> | null>(null)
  const [open, setOpen] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const guideHeading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (open === null) return
    guideHeading.current?.focus()
  }, [open])
  const catalog = useMemo(() => new Map(units?.flatMap(unit => unit.key ? [[unit.key, unit] as const] : [])), [units])
  const emblems = useMemo(() => {
    const names = new Set(traits?.filter(trait => !trait.unique && trait.effects?.length).map(trait => trait.name))
    return items?.filter(item => {
      const name = item.name?.match(/^(.+) Emblem$/i)?.[1]
      return item.key && name && names.has(name)
    }).sort((a, b) => (a.name ?? '').localeCompare(b.name ?? ''))
  }, [items, traits])
  const selectable = units?.filter(unit => unit.key && (!unit.isLocked || unit.unlock)) ?? []
  const byId = new Map(selectable.map(unit => [unit._id as string, unit]))
  const usedSlots = settings.champions.reduce((sum, id) => sum + getChampionSlotCost(byId.get(id)), 0)
  const championStars = getIncludedStars(selectable, settings.champions, settings.stars)
  const selectedEmblems = new Map<string, SelectedEmblem>()
  if (settings.emblem) selectedEmblems.set(settings.emblem, { copies: 1, priority: 1 })
  const plannedBoards = useMemo(() => results?.map(({ stages }) => ({
    stages,
    rewards: getTraitLadderRewardProgress(stages.map(stage => stage.activeTraits.length)),
  })), [results])
  const activePlan = open === null ? null : plannedBoards?.[open]
  const selectedEmblem = emblems?.find(emblem => emblem.key === settings.emblem)

  function update(patch: Partial<Settings>) {
    setSettings(previous => ({ ...previous, ...patch }))
    setResults(null)
    setOpen(null)
    setError('')
  }

  function toggleChampion(id: string, field: 'champions' | 'excluded') {
    const other = field === 'champions' ? 'excluded' : 'champions'
    const picked = settings[field]
    update(picked.includes(id) ? { [field]: picked.filter(key => key !== id) }
      : { [field]: [...picked, id], [other]: settings[other].filter(key => key !== id) })
  }

  async function generate() {
    setBusy(true)
    setError('')
    setResults(null)
    setOpen(null)
    try {
      const keys = (ids: Array<string>) => ids.flatMap(id => byId.get(id)?.key ?? [])
      setResults(await suggest({ emblemKey: settings.emblem, championKeys: keys(settings.champions),
        excludedChampionKeys: keys(settings.excluded),
        championStars,
        startLevel: settings.start, targetLevel: settings.target, collabPresetKey: settings.collab || undefined }))
    } catch (cause) {
      setError(cause instanceof ConvexError && typeof cause.data === 'string' ? cause.data : 'Could not generate boards. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return <div className="grid items-start gap-5 lg:grid-cols-[minmax(18rem,22rem)_minmax(0,1fr)]">
    <Panel aria-label="Trait Ladder settings">
      <form className="space-y-4" onSubmit={event => { event.preventDefault(); void generate() }}>
        <fieldset disabled={busy} className="min-w-0 space-y-4 disabled:opacity-70">
          <div className="grid grid-cols-2 gap-3">
            <label className="block min-w-0 text-sm font-semibold">Start level
              <select className="tf-input mt-1" value={settings.start} onChange={event => update({ start: Number(event.currentTarget.value) })}>
                {LEVELS.filter(level => level <= settings.target).map(level => <option key={level}>{level}</option>)}
              </select>
            </label>
            <label className="block min-w-0 text-sm font-semibold">Target level
              <select className="tf-input mt-1" value={settings.target} onChange={event => {
                const target = Number(event.currentTarget.value)
                update({ target, start: Math.min(settings.start, target) })
              }}>
                {LEVELS.filter(level => level >= 7).map(level => <option key={level}>{level}</option>)}
              </select>
            </label>
          </div>
          <TeamInputs setKey="TFTSet19" locked={busy} champions={selectable} emblems={emblems ?? []}
            emblem={{ selected: selectedEmblems, add: key => update({ emblem: key }), remove: () => update({ emblem: '' }), clear: () => update({ emblem: '' }) }}
            include={{ ids: settings.champions, toggle: id => toggleChampion(id, 'champions'),
              summary: `${usedSlots} / ${settings.target} slots`, clear: () => update({ champions: [] }) }}
            exclude={{ ids: settings.excluded, toggle: id => toggleChampion(id, 'excluded'),
              summary: `${settings.excluded.length} excluded`, clear: () => update({ excluded: [] }) }}
            collabs={collabs} collabKey={settings.collab} setCollab={key => update({ collab: key })}
            disableInclude={champ => usedSlots + getChampionSlotCost(champ) > settings.target}
            starPlanning={{ stars: settings.stars, set: (key, star) => update({ stars: { ...settings.stars, [key]: star } }),
              defaultStar: getTraitLadderDefaultStar, hint: 'Native K/DA units default to 2★. Other units default to 1★, including those with a K/DA Emblem.' }} />
          <p className="text-xs text-[var(--tf-muted)]">Pick the one emblem you rolled. Included champions are required on the final board; excluded champions are never used.</p>
        </fieldset>
        <Button variant="primary" type="submit" disabled={busy || !settings.emblem || usedSlots > settings.target} className="w-full">
          {busy ? 'Planning…' : 'Suggest boards'}
        </Button>
      </form>
    </Panel>
    <section aria-labelledby="ladder-results" aria-busy={busy} className="min-w-0 space-y-3">
      <h2 id="ladder-results" className="text-lg font-bold">Suggested boards</h2>
      {busy ? <Notice title="Searching across levels">Looking for trait breakpoints and low-swap routes.</Notice>
        : error ? <Notice title="No plan available" tone="error">{error}</Notice>
        : !results ? <Notice title="Choose your inputs">Select the emblem from the augment, then generate and choose a board to open its level guide.</Notice>
        : <div className="grid gap-2 sm:grid-cols-2">
            {plannedBoards?.map(({ stages, rewards }, index) => {
              const last = stages[stages.length - 1]
              const bestReward = rewards[rewards.length - 1].highestMilestone
              return <button key={last.units.join(',')} type="button" aria-pressed={open === index} aria-controls="ladder-guide"
                onClick={() => setOpen(index)} className="tf-panel text-left hover:border-[var(--tf-accent)] aria-pressed:border-[var(--tf-accent)]">
                <span className="flex flex-wrap justify-between gap-2 text-sm font-bold"><span>Board {index + 1} · Lv. {last.level}</span><span className="text-[var(--tf-accent)]">{last.activeTraits.length} traits</span></span>
                <UnitList keys={last.units} catalog={catalog} stars={championStars} />
                <span className="mb-1 block text-xs font-semibold text-[var(--tf-accent)]">
                  {bestReward === null ? 'No reward milestone reached' : `Highest reward milestone: ${bestReward} traits`}
                </span>
                <span className="text-xs text-[var(--tf-muted)]">{open === index ? 'Guide shown below' : 'View level guide →'}</span>
              </button>
            })}
          </div>}
      {activePlan && <section id="ladder-guide" aria-labelledby="ladder-guide-title" className="space-y-3">
        <div>
          <h2 id="ladder-guide-title" tabIndex={-1} ref={guideHeading} className="scroll-mt-[var(--tf-sticky-top)] text-lg font-bold">Board {(open ?? 0) + 1} · Level guide</h2>
          <p className="text-xs text-[var(--tf-muted)]">Favors active non-unique traits without relying on expensive early rolls. Ordinary 4-costs start at level 7; quest units follow their unlock requirements. Native K/DA units default to 2★ whenever fielded.</p>
          <p className="mt-1 text-xs text-[var(--tf-muted)]">
            No separate rewards at 10, 11, or 12 traits. Reward milestones are claimed in order through player combat; this guide shows which ones the board can reach.
          </p>
        </div>
        <ol className="space-y-2">
          {activePlan.stages.map((stage, index) => <LevelStep key={stage.level} stage={stage} opening={index === 0}
            reward={activePlan.rewards[index]} catalog={catalog} stars={championStars} emblemName={selectedEmblem?.name ?? 'Emblem'} />)}
        </ol>
      </section>}
    </section>
  </div>
}

function Portrait({ unit }: { unit?: Doc<'champions'> }) {
  return unit?.iconPath ? <img src={getImageUrl(unit.iconPath)} alt="" loading="lazy" className="size-6 shrink-0 rounded object-cover" /> : null
}

type Stars = Readonly<Partial<Record<string, ChampionStar>>>
function UnitList({ keys, catalog, stars }: { keys: ReadonlyArray<string>; catalog: Catalog; stars: Stars }) {
  return <span className="my-2 flex flex-wrap gap-1.5">
    {keys.map(key => {
      const champion = catalog.get(key)
      const star = stars[key] ?? getTraitLadderDefaultStar(champion)
      return <span key={key} className="inline-flex items-center gap-1 rounded-md bg-[var(--tf-recessed)] pr-1.5 text-xs">
        <Portrait unit={champion} />{champion?.name ?? key}
        {star > 1 && <span className="text-[var(--tf-accent)]">{star}★</span>}
      </span>
    })}
  </span>
}

function LevelStep({ stage, opening, reward, catalog, emblemName, stars }: {
  stage: LadderStage; opening: boolean; reward: TraitLadderRewardStep; catalog: Catalog; emblemName: string; stars: Stars
}) {
  const next = reward.nextMilestone
  return <li className="tf-panel space-y-1.5">
    <div className="flex flex-wrap justify-between gap-2"><h3 className="font-bold">Level {stage.level}</h3><strong className="text-sm text-[var(--tf-accent)]">{stage.activeTraits.length} active traits</strong></div>
    <div className="flex flex-wrap gap-x-3 gap-y-1 border-b border-[var(--tf-border)] pb-2 text-xs">
      <span className={reward.newMilestones.length ? 'font-semibold text-emerald-300' : 'text-[var(--tf-muted)]'}>
        {reward.newMilestones.length ? `New reward ${reward.newMilestones.length === 1 ? 'milestone' : 'milestones'}: ${reward.newMilestones.join(', ')} traits` : 'No new reward milestone'}
      </span>
      {next !== null && <span className="text-[var(--tf-muted)]">Next reward: {stage.activeTraits.length}/{next} traits</span>}
    </div>
    {!opening && stage.removed.length > 0 && <div><span className="text-xs font-bold text-[var(--tf-danger)]">Remove</span><UnitList keys={stage.removed} catalog={catalog} stars={stars} /></div>}
    {stage.added.length > 0 && <div><span className="text-xs font-bold text-emerald-300">{opening ? 'Field' : 'Add'}</span><UnitList keys={stage.added} catalog={catalog} stars={stars} /></div>}
    {!opening && stage.removed.length === 0 && stage.added.length === 0 && <p className="text-sm">Keep your previous board.</p>}
    {!opening && <details className="text-xs"><summary className="cursor-pointer font-semibold">Full board · {stage.units.length} champions</summary><UnitList keys={stage.units} catalog={catalog} stars={stars} /></details>}
    <p className="text-xs"><strong>{emblemName}:</strong> {stage.emblemHolder ? catalog.get(stage.emblemHolder)?.name ?? stage.emblemHolder : 'No eligible holder'}</p>
    <div className="flex flex-wrap gap-1" aria-label="Active traits">
      {stage.activeTraits.map(trait => <span key={trait.key} title={trait.key === KDA_TRAIT_ID ? `${trait.count} total stars · breakpoint ${trait.breakpoint}` : undefined}
        className={`rounded border px-1.5 py-0.5 text-xs ${stage.gainedTraits.includes(trait.name) && !opening ? 'border-emerald-400/40 text-emerald-300' : 'border-[var(--tf-border)] text-[var(--tf-muted)]'}`}>
        {stage.gainedTraits.includes(trait.name) && !opening ? '+ ' : ''}{trait.name}{trait.key === KDA_TRAIT_ID && ` ${trait.breakpoint}`}
      </span>)}
    </div>
    {stage.lostTraits.length > 0 && <p className="text-xs text-[var(--tf-danger)]">No longer active: {stage.lostTraits.join(', ')}</p>}
  </li>
}
