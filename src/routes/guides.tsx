import { useMemo, useState } from 'react'
import { Link, createFileRoute } from '@tanstack/react-router'
import { useQuery } from 'convex/react'
import { api } from '../../convex/_generated/api'
import { getSetLabel } from '../../convex/gameRules'
import { SET19_BUILD_SOURCE } from '../../convex/set19BuildSamples'
import { CompRoadmapStages } from '../CompRoadmapStages'
import { GuideBoardSummary } from '../GuideBoardSummary'
import { GuideItemPicker } from '../GuideItemPicker'
import type { KeyboardEvent } from 'react'
import type { ContentEntry } from '../../convex/contentModel'
import type { Doc } from '../../convex/_generated/dataModel'
import { COST_COLOR } from '~/arena/theme'
import { encodeComp } from '~/rollGame/compParam'
import { getImageUrl } from '~/utils'

export const Route = createFileRoute('/guides')({
    validateSearch: (search: Record<string, unknown>): { item?: string } =>
        typeof search.item === 'string' ? { item: search.item } : {},
    head: () => ({ meta: [
        { title: 'TFT Guide Library — T-Flex-T' },
        { name: 'description', content: 'Browse TFT comps and champion builds, or look up which builds use an item.' },
    ] }),
    component: GuidesPage,
})

const VIEWS = [
    { id: 'comps', label: 'Comps', search: 'Search comps or champions' },
    { id: 'builds', label: 'Builds', search: 'Search champions or items' },
    { id: 'items', label: 'Item lookup', search: 'Filter matching builds' },
] as const

type View = (typeof VIEWS)[number]
type CatalogRow = { key?: string; name?: string; iconPath?: string }
type Guide = Exclude<ContentEntry, { kind: 'collab' }>

const fieldClass = 'min-w-0 rounded-lg border border-white/15 bg-gray-950 px-3 py-2 text-base text-gray-100 focus-visible:outline-2 focus-visible:outline-amber-300 sm:text-sm'
const alphabet = new Intl.Collator('en', { sensitivity: 'base', numeric: true })

function indexCatalog<TRow extends CatalogRow>(rows: ReadonlyArray<TRow> | undefined) {
    const byKey = new Map<string, TRow>()
    for (const row of rows ?? []) if (row.key) byKey.set(row.key, row)
    return byKey
}

function AssetIcon({ path, large = false }: { path?: string; large?: boolean }) {
    return <span aria-hidden="true" className={`${large ? 'size-9' : 'size-6'} shrink-0 overflow-hidden rounded-md bg-gray-800`}>
        {path && <img src={getImageUrl(path)} alt="" loading="lazy" className="size-full object-cover" />}
    </span>
}

function GuidesPage() {
    const { item } = Route.useSearch()
    const activeSet = useQuery(api.sets.getActive)
    return (
        <main className="mx-auto max-w-6xl px-4 py-8 text-gray-100 sm:py-10">
            <header className="mb-5">
                {activeSet && <p className="text-xs font-bold uppercase tracking-widest text-amber-400">{getSetLabel(activeSet.setKey)}</p>}
                <h1 className="mt-1 text-3xl font-black tracking-tight sm:text-4xl">Guide Library</h1>
                <p className="mt-2 text-sm text-gray-300">Browse comps and builds, or find who uses an item. Generated templates are starting points, not live performance rankings.</p>
            </header>
            {activeSet === undefined ? <p role="status" className="text-sm text-gray-300">Loading guides…</p> :
                activeSet === null ? <p className="text-sm text-gray-300">No active set is configured.</p> :
                    <GuideLibrary key={`${activeSet.setKey}:${item ?? ''}`} setKey={activeSet.setKey} initialItem={item} />}
        </main>
    )
}

function GuideLibrary({ setKey, initialItem }: { setKey: string; initialItem?: string }) {
    const [view, setView] = useState<View['id']>(initialItem ? 'items' : 'comps')
    const [searches, setSearches] = useState({ comps: '', builds: '', items: '' })
    const [itemKey, setItemKey] = useState(initialItem ?? '')
    const kind = view === 'comps' ? 'comp' : 'build'
    const entries = useQuery(api.content.list, { setKey, kind })
    const champions = useQuery(api.queries.listChampions, { setKey })
    const items = useQuery(api.queries.getItems, kind === 'build' ? { setKey } : 'skip')
    const traits = useQuery(api.queries.getTraits, kind === 'comp' ? { setKey } : 'skip')
    const traitByKey = useMemo(() => indexCatalog(traits), [traits])
    const championByKey = useMemo(() => indexCatalog(champions), [champions])
    const itemByKey = useMemo(() => indexCatalog(items), [items])
    const guides = useMemo(() => entries?.filter((entry): entry is Guide => entry.kind === kind), [entries, kind])

    function handleTabs(event: KeyboardEvent<HTMLDivElement>) {
        const current = VIEWS.findIndex(tab => tab.id === view)
        let next: number
        switch (event.key) {
            case 'ArrowLeft': next = (current + VIEWS.length - 1) % VIEWS.length; break
            case 'ArrowRight': next = (current + 1) % VIEWS.length; break
            case 'Home': next = 0; break
            case 'End': next = VIEWS.length - 1; break
            default: return
        }
        event.preventDefault()
        setView(VIEWS[next].id)
        event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next].focus()
    }

    return (
        <>
            <div role="tablist" aria-label="Guide library views" onKeyDown={handleTabs} className="mb-4 flex w-fit flex-wrap gap-1 rounded-lg bg-[#16161f] p-1">
                {VIEWS.map(tab => <button key={tab.id} type="button" role="tab" id={`guide-tab-${tab.id}`}
                    aria-selected={view === tab.id} aria-controls={`guide-panel-${tab.id}`} tabIndex={view === tab.id ? 0 : -1}
                    onClick={() => setView(tab.id)}
                    className="rounded-md px-3 py-2 text-sm font-semibold text-gray-300 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-amber-300 aria-selected:bg-amber-400 aria-selected:text-gray-950 aria-selected:focus-visible:outline-white">
                    {tab.label}
                </button>)}
            </div>
            {VIEWS.map(tab => <section key={tab.id} role="tabpanel" id={`guide-panel-${tab.id}`} aria-labelledby={`guide-tab-${tab.id}`} tabIndex={0}
                className="rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300" hidden={view !== tab.id}>
                {view === tab.id && (guides === undefined || champions === undefined || (kind === 'build' ? items === undefined : traits === undefined)
                    ? <p role="status" className="text-sm text-gray-300">Loading guides…</p>
                    : <GuideResults tab={tab} guides={guides} champions={championByKey} items={itemByKey} traits={traitByKey} sourcedBuilds={setKey === 'TFTSet19'} itemKey={itemKey} selectItem={setItemKey}
                        search={searches[view]} setSearch={search => setSearches(previous => ({ ...previous, [view]: search }))} />)}
            </section>)}
        </>
    )
}

function GuideResults({ tab, guides, champions, items, traits, sourcedBuilds, itemKey, selectItem, search, setSearch }: {
    tab: View
    guides: ReadonlyArray<Guide>
    champions: ReadonlyMap<string, Doc<'champions'>>
    items: ReadonlyMap<string, CatalogRow>
    traits: Map<string, Doc<'traits'>>
    sourcedBuilds: boolean
    itemKey: string
    selectItem: (key: string) => void
    search: string
    setSearch: (search: string) => void
}) {
    const lookup = tab.id === 'items'
    const options = useMemo(() => {
        if (!lookup) return []
        const keys = new Set<string>()
        for (const guide of guides) for (const key of guide.keys) keys.add(key)
        if (itemKey && items.has(itemKey)) keys.add(itemKey)
        return Array.from(keys, key => ({ key, name: items.get(key)?.name ?? key, iconPath: items.get(key)?.iconPath }))
            .sort((a, b) => alphabet.compare(a.name, b.name) || a.key.localeCompare(b.key))
    }, [guides, items, lookup, itemKey])
    const selected = lookup && options.some(option => option.key === itemKey) ? itemKey : ''
    const term = search.trim().toLowerCase()
    const results = []
    for (const guide of guides) {
        const subject = guide.kind === 'build' ? champions.get(guide.key) : undefined
        const name = subject?.name ?? guide.title
        let priority: number | undefined
        if (lookup) {
            if (!selected) break
            const index = guide.keys.indexOf(selected)
            if (index === -1) continue
            if (guide.edited || sourcedBuilds) priority = index + 1
        }
        if (term && !name.toLowerCase().includes(term) && !guide.title.toLowerCase().includes(term) &&
            !guide.notes.toLowerCase().includes(term) && !guide.keys.some(key => {
                const catalog = guide.kind === 'comp' ? champions : items
                return (catalog.get(key)?.name ?? key).toLowerCase().includes(term)
            })) continue
        results.push({ guide, name, priority })
    }
    results.sort((a, b) => Number(b.guide.edited) - Number(a.guide.edited) || (a.priority ?? Number.MAX_SAFE_INTEGER) - (b.priority ?? Number.MAX_SAFE_INTEGER) ||
        alphabet.compare(a.name, b.name) || a.guide.key.localeCompare(b.guide.key))

    const noun = tab.id === 'comps' ? 'comp' : 'build'
    const message = lookup && !options.length ? 'No public builds list items for this set.' :
        lookup && !selected ? 'Choose an item to see which builds include it.' :
            !results.length ? (term ? 'No guides match your search.' : lookup ? 'No builds list this item.' : `No ${noun}s are available for this set.`) :
                `${results.length} ${noun}${results.length === 1 ? '' : 's'}`

    return (
        <>
            {(!lookup || options.length > 0) && <div className="flex flex-wrap items-end gap-3 rounded-xl border border-white/10 bg-[#16161f] p-3">
                {lookup && options.length > 0 && <GuideItemPicker options={options} selected={selected} onSelect={selectItem} />}
                {(!lookup || selected) && <label className="grid min-w-0 flex-1 basis-52 gap-1 text-xs font-semibold text-gray-300">
                    {tab.search}
                    <input type="search" value={search} onChange={event => setSearch(event.target.value)} className={fieldClass} />
                </label>}
                {lookup && selected && <p className="basis-full text-xs text-gray-300">{sourcedBuilds ? 'Edited builds appear first. Item positions follow each build’s listed order.' : 'Edited builds are ordered by item position. Generated templates follow alphabetically.'}</p>}
            </div>}
            {tab.id !== 'comps' && sourcedBuilds && <p className="mt-2 text-xs text-gray-300">Set 19 sample builds: <a href={SET19_BUILD_SOURCE} target="_blank" rel="noreferrer" className="text-amber-200 underline">CoachingTFT</a>. Editorial recommendations, not match statistics.</p>}
            {tab.id === 'comps' && <p className="mt-2 text-xs text-gray-300">Board power is an estimate from 1★ units, trait breakpoints and role balance. It excludes items and match-specific effects.</p>}
            <p role="status" className="my-3 text-sm text-gray-300">{message}</p>
            {results.length > 0 && <ul className="grid items-start gap-2 lg:grid-cols-2">
                {results.map(({ guide, priority }) => <GuideCard key={guide.key} guide={guide} champions={champions} items={items} traits={traits} sourcedBuilds={sourcedBuilds}
                    selectedItem={selected} priority={priority} />)}
            </ul>}
        </>
    )
}

function GuideCard({ guide, champions, items, traits, sourcedBuilds, selectedItem, priority }: {
    guide: Guide
    champions: ReadonlyMap<string, Doc<'champions'>>
    items: ReadonlyMap<string, CatalogRow>
    traits: Map<string, Doc<'traits'>>
    sourcedBuilds: boolean
    selectedItem: string
    priority?: number
}) {
    const [roadmapOpen, setRoadmapOpen] = useState(false)
    const comp = guide.kind === 'comp'
    const subject = comp ? undefined : champions.get(guide.key)
    const rollComp = comp ? encodeComp(guide.keys.map(key => ({ key, star: 2 }))) : undefined
    return (
        <li className="flex min-w-0 flex-col gap-2 rounded-xl border border-white/10 bg-[#16161f] p-3">
            <div className="flex min-w-0 items-center gap-2.5">
                {!comp && <AssetIcon path={subject?.iconPath} large />}
                <div className="min-w-0 flex-1">
                    <h2 className="text-sm font-bold wrap-break-word">{guide.title}</h2>
                    {!comp && subject?.name && subject.name !== guide.title && <p className="text-xs text-gray-300">{subject.name}</p>}
                    {comp && <p className="text-xs text-gray-300">Level {guide.level}</p>}
                </div>
                <span className={`shrink-0 rounded-md px-2 py-1 text-xs font-semibold ${guide.edited ? 'bg-amber-400/15 text-amber-200' : 'bg-white/10 text-gray-200'}`}>
                    {guide.edited ? 'Edited' : !comp && sourcedBuilds ? 'Source sample' : 'Generated template'}
                </span>
            </div>
            {priority !== undefined && <p className="text-xs font-semibold text-amber-200">Item priority: #{priority}</p>}
            {guide.keys.length > 0 ? <ul aria-label={comp ? 'Champions' : guide.edited ? 'Items in priority order' : 'Suggested items'} className="flex flex-wrap gap-1">
                {guide.keys.map((key, index) => {
                    const asset = comp ? champions.get(key) : items.get(key)
                    const cost = comp ? champions.get(key)?.cost : undefined
                    const color = cost === undefined ? undefined : COST_COLOR[cost]
                    return <li key={key} className={`flex min-w-0 items-center gap-1.5 rounded-md border border-transparent px-1 py-0.5 text-xs ${key === selectedItem ? 'bg-amber-400/15 text-amber-200' : 'bg-white/5 text-gray-200'}`}
                        style={color ? { borderColor: color } : undefined}>
                        <AssetIcon path={asset?.iconPath} />
                        <span className="pr-1 wrap-break-word">{!comp && guide.edited && `${index + 1}. `}{asset?.name ?? key}</span>
                        {cost !== undefined && <span className="pr-1 font-bold tabular-nums" style={{ color }} aria-label={`${cost} gold`}>{cost}g</span>}
                    </li>
                })}
            </ul> : <p className="text-xs text-gray-300">No items listed.</p>}
            {comp && <GuideBoardSummary championKeys={guide.keys} champions={champions} traits={traits} level={guide.level} />}
            {comp && <details className="rounded-md border border-white/10" onToggle={event => setRoadmapOpen(event.currentTarget.open)}>
                <summary className="cursor-pointer rounded-md px-2.5 py-2 text-xs font-bold text-gray-100 focus-visible:outline-2 focus-visible:outline-amber-300">
                    Stage 2–4 roadmap <span className="ml-1 font-normal text-gray-300">· {guide.roadmapSource === 'edited' ? 'Curated' : 'Generated starting point'}</span>
                </summary>
                {roadmapOpen && <div className="space-y-2 px-2.5 pb-2.5">
                    {guide.roadmapSource === 'generated' && <p className="text-xs text-gray-300">Example boards, not a fixed plan. Play your upgrades and adjust for your shops and economy.</p>}
                    <CompRoadmapStages roadmap={guide.roadmap} champions={champions} />
                </div>}
            </details>}
            {guide.notes && <p className="text-sm whitespace-pre-wrap text-gray-300 wrap-break-word">{guide.notes}</p>}
            {comp && <div className="mt-auto flex flex-wrap gap-2">
                <Link to="/roll" search={{ comp: rollComp }}
                    className="rounded-md bg-amber-400 px-2.5 py-1.5 text-xs font-bold text-gray-950 hover:bg-amber-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300">
                    Roll this comp<span className="sr-only">: {guide.title}</span>
                </Link>
                <Link to="/roll-odds" search={{ comp: rollComp }}
                    className="rounded-md border border-amber-400/40 px-2.5 py-1.5 text-xs font-bold text-amber-200 hover:bg-amber-400/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300">
                    Calculate roll odds<span className="sr-only">: {guide.title}</span>
                </Link>
            </div>}
        </li>
    )
}
