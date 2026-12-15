import { useId, useState } from 'react'
import { useQuery } from 'convex/react'
import { api } from '../../convex/_generated/api'
import type { Doc } from '../../convex/_generated/dataModel'
import type { ChampionStar, EmblemPriority } from '../../convex/gameRules'
import { getImageUrl } from '~/utils'

export type SelectedEmblem = { copies: number; priority: EmblemPriority }
type Tab = 'emblems' | 'include' | 'exclude' | 'collab'
type Selection = { ids: ReadonlyArray<string>; summary: string; toggle: (id: string) => void; clear: () => void }
type Collab = { key: string; title: string; keys: ReadonlyArray<string> }
type EmblemSelection = {
  selected: ReadonlyMap<string, SelectedEmblem>
  add: (key: string) => void
  remove: (key: string) => void
  clear: () => void
  setPriority?: (key: string, priority: EmblemPriority) => void
}

const STANDARD_COSTS = [null, 1, 2, 3, 4, 5]
const SET_19_COSTS = [...STANDARD_COSTS, 7]
const STANDARD_TABS: ReadonlyArray<Tab> = ['emblems', 'include', 'exclude']
const SET_19_TABS: ReadonlyArray<Tab> = [...STANDARD_TABS, 'collab']
const LABELS = { emblems: 'Emblems', include: 'Include', exclude: 'Exclude', collab: 'Collab' }
const CARD = 'min-w-0 rounded-lg border border-white/10 p-1 text-xs hover:bg-white/10 aria-pressed:border-amber-400 aria-pressed:bg-amber-500/15 disabled:opacity-40'

export function UnlockBadge() {
  return <span aria-hidden="true" className="pointer-events-none absolute bottom-1 right-1 z-[2] rounded bg-gray-950/90 px-1 text-[10px] leading-none text-white ring-1 ring-white/20">🔒</span>
}

/** Non-included units use the tool's defaults rather than a saved override. */
export function getIncludedStars(champions: ReadonlyArray<Doc<'champions'>>, ids: ReadonlyArray<string>, planned: Readonly<Record<string, ChampionStar>>) {
  const stars: Record<string, ChampionStar> = {}
  for (const { _id, key } of champions) {
    if (!key) continue
    const star = planned[key]
    if (Object.hasOwn(planned, key) && ids.includes(_id)) stars[key] = star
  }
  return stars
}

export function TeamInputs({ heading = 'Team inputs', setKey, locked, champions, emblems, emblem, include, exclude, collabs, collabKey, setCollab, disableInclude, starPlanning }: {
  heading?: string
  setKey?: string
  locked: boolean
  champions: ReadonlyArray<Doc<'champions'>>
  emblems: ReadonlyArray<Doc<'items'>>
  emblem: EmblemSelection
  include: Selection
  exclude: Selection
  collabs?: ReadonlyArray<Collab>
  collabKey?: string
  setCollab?: (key: string) => void
  disableInclude?: (champion: Doc<'champions'>) => boolean
  starPlanning?: {
    stars: Readonly<Partial<Record<string, ChampionStar>>>
    set: (key: string, star: ChampionStar) => void
    defaultStar?: (champion: Doc<'champions'>) => ChampionStar
    hint?: string
  }
}) {
  const id = useId()
  const [tab, setTab] = useState<Tab>('emblems')
  const [search, setSearch] = useState('')
  const [cost, setCost] = useState<number | null>(null)
  const isSet19 = setKey === 'TFTSet19'
  const tabs = isSet19 ? SET_19_TABS : STANDARD_TABS
  const active = !isSet19 && tab === 'collab' ? 'emblems' : tab
  const group = collabs?.find(entry => entry.key === collabKey)
  const term = search.trim().toLowerCase()
  const matches = (text?: string) => !term || text?.toLowerCase().includes(term)
  const emblemCount = [...emblem.selected.values()].reduce((sum, { copies }) => sum + copies, 0)
  const count = { emblems: emblemCount, include: include.ids.length, exclude: exclude.ids.length, collab: group ? 1 : 0 }
  const summary = { emblems: `${emblemCount} selected`, include: include.summary, exclude: exclude.summary, collab: group?.title ?? 'No group selected' }
  const visibleEmblems = active === 'emblems' ? emblems.filter(item => matches(item.name)) : []
  const fallbackTraits = useQuery(api.queries.getTraits, setKey && visibleEmblems.some(item => !item.iconPath) ? { setKey } : 'skip')
  const championTab = active === 'include' || active === 'exclude'
  const choices = championTab ? champions.filter(champ => matches(champ.name) && (cost === null || cost === champ.cost)) : []
  const byKey = active === 'collab' ? new Map(champions.map(champ => [champ.key, champ])) : null
  const visibleGroups = byKey ? collabs?.filter(entry => matches(entry.title) || entry.keys.some(key => matches(byKey.get(key)?.name))) : undefined

  function clear() {
    if (active === 'emblems') emblem.clear()
    else if (active === 'collab') setCollab?.('')
    else (active === 'include' ? include : exclude).clear()
  }

  return <section aria-labelledby={`${id}-heading`}>
    <h2 id={`${id}-heading`} className="mb-2 text-sm font-bold">{heading}</h2>
    <div role="tablist" aria-label="Team inputs" className="tf-segment" onKeyDown={event => {
      const current = tabs.indexOf(active)
      const length = tabs.length
      const next = event.key === 'ArrowRight' ? (current + 1) % length : event.key === 'ArrowLeft' ? (current + length - 1) % length
        : event.key === 'Home' ? 0 : event.key === 'End' ? length - 1 : null
      if (next === null) return
      event.preventDefault()
      const button = event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]
      button.focus()
      button.click()
    }}>
      {tabs.map(kind => <button key={kind} id={`${id}-${kind}`} type="button" role="tab" aria-selected={active === kind}
        aria-controls={`${id}-panel-${kind}`} tabIndex={active === kind ? 0 : -1} className="tf-segment-item"
        onClick={() => { if (kind !== active) { setTab(kind); setSearch(''); setCost(null) } }}>
        {LABELS[kind]}{count[kind] > 0 && <span className="ml-1 text-[0.7rem]">· {count[kind]}</span>}
      </button>)}
    </div>
    {tabs.map(kind => <div key={kind} id={`${id}-panel-${kind}`} role="tabpanel" aria-labelledby={`${id}-${kind}`} hidden={kind !== active}>
      {kind === active && <div className="mt-2 space-y-2">
        <input type="search" className="tf-input text-base sm:text-sm"
          aria-label={active === 'emblems' ? 'Search emblems' : active === 'collab' ? 'Search Collab groups' : 'Search champions'}
          placeholder={active === 'emblems' ? 'Search emblems…' : active === 'collab' ? 'Search group or champion…' : 'Search champions…'}
          value={search} onChange={event => setSearch(event.currentTarget.value)} />
        {championTab && <div className="flex flex-wrap gap-1" role="group" aria-label="Champion cost">
          {(isSet19 ? SET_19_COSTS : STANDARD_COSTS).map(gold => <button key={gold ?? 'all'} type="button" aria-pressed={cost === gold}
            onClick={() => setCost(gold)} className="rounded-md border border-white/10 px-2 py-1 text-xs font-bold text-gray-300 aria-pressed:border-amber-500/50 aria-pressed:bg-amber-500/15 aria-pressed:text-amber-200">
            {gold === null ? 'All' : `$${gold}`}
          </button>)}
        </div>}
        <div tabIndex={0} role="region" aria-label={`${LABELS[active]} list`} className="custom-scrollbar h-40 overflow-y-auto rounded-lg border border-white/10 bg-gray-950/40 p-2 sm:h-44">
          {active === 'collab' ? <div className="space-y-1">
            {visibleGroups === undefined ? <p className="text-xs text-gray-400">Loading Collab groups…</p> : visibleGroups.length === 0 ? <p className="text-xs text-gray-400">No groups found.</p> : visibleGroups.map(entry => <button key={entry.key} type="button" aria-pressed={collabKey === entry.key} disabled={locked}
              onClick={() => setCollab?.(entry.key)} className="block w-full rounded-lg border border-white/10 px-2 py-1.5 text-left text-xs hover:bg-white/10 aria-pressed:border-amber-400 aria-pressed:bg-amber-500/15">
              <span className="block font-bold">{entry.title}</span>
              <span aria-hidden="true" className="my-1 flex flex-wrap gap-1">{entry.keys.map(key => {
                const champ = byKey?.get(key)
                return champ?.iconPath ? <img key={key} src={getImageUrl(champ.iconPath)} alt="" title={champ.name} loading="lazy" className="size-8 rounded border border-white/15 object-cover" /> : null
              })}</span>
              <span className="text-gray-300">{entry.keys.map(key => byKey?.get(key)?.name ?? key).join(', ')}</span>
            </button>)}
          </div> : !visibleEmblems.length && !choices.length ? <p className="py-5 text-center text-sm text-gray-400">No matches.</p> : <div className="grid grid-cols-4 gap-2 sm:grid-cols-8 lg:grid-cols-4">
            {visibleEmblems.map(item => {
              const key = item.key!
              const copies = emblem.selected.get(key)?.copies ?? 0
              const name = item.name?.replace(/ emblem$/i, '')
              const icon = item.iconPath || fallbackTraits?.find(trait => trait.name?.toLowerCase() === name?.toLowerCase())?.iconPath
              return <div key={key} className="relative min-w-0">
                <button type="button" title={item.name} aria-label={`Add ${item.name}`} aria-pressed={copies > 0} disabled={locked}
                  onClick={() => emblem.add(key)} className={`${CARD} w-full`}>
                  {icon ? <img src={getImageUrl(icon)} alt="" loading="lazy" className="aspect-square w-full rounded" />
                    : <span aria-hidden="true" className="grid aspect-square w-full place-items-center rounded bg-white/5 text-gray-400">—</span>}
                  <span className="block truncate">{name}</span>
                  {copies > 0 && <span className="absolute right-1 top-1 rounded bg-amber-400 px-1 text-xs font-bold text-black">{copies}</span>}
                </button>
                {copies > 0 && <button type="button" aria-label={`Remove one ${item.name}`} disabled={locked} onClick={() => emblem.remove(key)}
                  className="absolute left-1 top-1 flex size-6 items-center justify-center rounded bg-gray-950 text-sm font-bold text-white hover:bg-red-700">−</button>}
              </div>
            })}
            {choices.map(champ => {
              const selection = active === 'include' ? include : exclude
              const selected = selection.ids.includes(champ._id)
              const guest = champ.key !== undefined && group?.keys.includes(champ.key)
              const name = champ.name ?? champ.key
              const title = [name, champ.isLocked ? `Unlock required${champ.unlock?.level ? ` · Lv.${champ.unlock.level}+` : ''}` : undefined,
                ...(champ.unlock?.conditions ?? []), guest ? `Collab: ${group?.title}` : undefined].filter(Boolean).join('\n')
              return <button key={champ._id} type="button" title={title} aria-label={guest ? `${name} · Collab` : name} aria-pressed={selected}
                disabled={locked || (active === 'include' && !selected && disableInclude?.(champ))} onClick={() => selection.toggle(champ._id)} className={CARD}>
                <span className="relative block"><img src={getImageUrl(champ.iconPath)} alt="" loading="lazy" className="aspect-square w-full rounded object-cover" />{champ.isLocked && <UnlockBadge />}</span>
                <span className="block truncate">{name}</span>
                {guest && <span className="mt-0.5 block rounded bg-violet-400/20 px-0.5 text-[10px] font-bold leading-4 text-violet-200">Collab</span>}
              </button>
            })}
          </div>}
        </div>
        <div className="flex items-center justify-between gap-2 text-xs">
          <span aria-live="polite" className="text-gray-300">{summary[active]}</span>
          <button type="button" disabled={locked || !count[active]} onClick={clear} className="text-amber-300 underline disabled:text-gray-500 disabled:no-underline">Clear selection</button>
        </div>
        {active === 'include' && starPlanning && include.ids.length > 0 && <fieldset className="space-y-1.5 rounded-lg border border-white/10 px-2.5 pb-2">
          <legend className="px-1 text-xs font-bold text-gray-100">Champion stars</legend>
          <p className="text-xs text-gray-400">{starPlanning.hint ?? 'K/DA counts stars, including on the holder of a K/DA Emblem. Unset units are 1★.'}</p>
          {champions.flatMap(champion => {
            const key = champion.key
            if (!key || !include.ids.includes(champion._id)) return []
            const name = champion.name ?? key
            return <label key={key} className="flex items-center justify-between gap-2 text-xs">
              <span className="truncate">{name}</span>
              <select aria-label={`${name} star level`} className="tf-input w-auto min-h-8" disabled={locked}
                value={starPlanning.stars[key] ?? starPlanning.defaultStar?.(champion) ?? 1} onChange={event => starPlanning.set(key, Number(event.currentTarget.value) as ChampionStar)}>
                <option value={1}>1★</option><option value={2}>2★</option><option value={3}>3★</option>
              </select>
            </label>
          })}
        </fieldset>}
        {active === 'emblems' && emblem.setPriority && emblem.selected.size > 0 && <fieldset className="space-y-1.5 rounded-lg border border-white/10 px-2.5 pb-2">
          <legend className="px-1 text-xs font-bold text-gray-100">Emblem priority</legend>
          <p className="text-xs text-gray-400">Set one or more to High or Focus to favor their trait breakpoints.</p>
          {[...emblem.selected].map(([key, { copies, priority }]) => {
            const name = emblems.find(item => item.key === key)?.name?.replace(/ emblem$/i, '') ?? key
            return <label key={key} className="flex items-center justify-between gap-2 text-xs">
              <span className="min-w-0 truncate" title={name}>{name} <span className="text-gray-400">×{copies}</span></span>
              <select aria-label={`${name} emblem priority`} disabled={locked} value={priority}
                onChange={event => emblem.setPriority?.(key, Number(event.currentTarget.value) as EmblemPriority)}
                className={`h-8 shrink-0 rounded-md border bg-gray-950 px-2 text-xs font-semibold ${priority === 1 ? 'border-white/15 text-gray-300' : 'border-amber-500/60 text-amber-300'}`}>
                <option value={1}>1 · Normal</option><option value={2}>2 · High</option><option value={3}>3 · Focus</option>
              </select>
            </label>
          })}
        </fieldset>}
      </div>}
    </div>)}
  </section>
}
