import { useMemo, useState } from 'react'
import { Link, createFileRoute } from '@tanstack/react-router'
import { useQuery } from 'convex/react'
import { api } from '../../convex/_generated/api'
import { getSetLabel } from '../../convex/gameRules'
import { buildItemCatalog, changeComponent, craftItem, missingParts, undoCraft } from '../itemPlanner'
import type { ItemPlan } from '../itemPlanner'
import type { Doc } from '../../convex/_generated/dataModel'
import { getImageUrl } from '~/utils'

export const Route = createFileRoute('/items')({
    head: () => ({ meta: [
        { title: 'TFT Item Planner — T-Flex-T' },
        { name: 'description', content: 'Find TFT items you can craft now, see which components you are missing, and plan your next item.' },
    ] }),
    component: ItemsPage,
})

const FILTERS = [
    { value: 'all', label: 'All recipes' },
    { value: 'ready', label: 'Craft now' },
    { value: 'close', label: 'One away' },
] as const

function emptyPlan(): ItemPlan {
    return { inventory: new Map(), crafted: [] }
}

function ItemIcon({ path, className }: { path?: string; className: string }) {
    return <span className={`block shrink-0 overflow-hidden rounded-md bg-gray-800 ${className}`}>
        {path && <img src={getImageUrl(path)} alt="" className="size-full object-cover" />}
    </span>
}

function ItemsPage() {
    const items = useQuery(api.queries.getItems, {})
    return (
        <main className="mx-auto max-w-6xl px-4 py-8 text-gray-100 sm:py-10">
            <header className="mb-7">
                {items?.[0] && <p className="text-xs font-bold uppercase tracking-widest text-amber-400">{getSetLabel(items[0].setKey)}</p>}
                <h1 className="mt-1 text-3xl font-black tracking-tight sm:text-4xl">Item Planner</h1>
                <p className="mt-2 text-sm text-gray-300">Add the components you have. See what you can craft now or what’s one component away.</p>
            </header>
            {items === undefined ? <p role="status" className="text-sm text-gray-400">Loading item recipes…</p> :
                <Planner key={items[0]?.setKey} items={items} />}
        </main>
    )
}

function Planner({ items }: { items: ReadonlyArray<Doc<'items'>> }) {
    const { components, recipes } = useMemo(() => buildItemCatalog(items), [items])
    const [plan, setPlan] = useState(emptyPlan)
    const [filter, setFilter] = useState<(typeof FILTERS)[number]['value']>('all')
    const [search, setSearch] = useState('')
    const term = search.trim().toLowerCase()
    const ranked = recipes.map((recipe) => ({ recipe, missing: missingParts(recipe, plan.inventory) }))
    const craftable = ranked.filter(({ missing }) => missing.length === 0).length
    const oneAway = ranked.filter(({ missing }) => missing.length === 1).length
    const visible = ranked.filter(({ recipe, missing }) =>
        (filter === 'all' || missing.length === (filter === 'ready' ? 0 : 1)) &&
        (!term || recipe.item.name?.toLowerCase().includes(term) || recipe.parts.some(({ id }) => id.includes(term))),
    ).sort((a, b) => a.missing.length - b.missing.length)

    const adjust = (id: string, delta: number) => setPlan((previous) => ({
        ...previous, inventory: changeComponent(previous.inventory, id, delta),
    }))

    if (!recipes.length) return <p className="rounded-xl border border-white/10 bg-[#16161f] p-4 text-sm text-gray-300">No item recipes are available for this set.</p>

    return (
        <div className="grid items-start gap-5 lg:grid-cols-[19rem_minmax(0,1fr)]">
            <section aria-labelledby="inventory-heading" className="rounded-2xl border border-white/10 bg-[#16161f] p-4 lg:sticky lg:top-20">
                <div className="mb-3 flex items-baseline justify-between gap-2">
                    <h2 id="inventory-heading" className="font-bold">Your components</h2>
                    <button type="button" disabled={!plan.inventory.size && !plan.crafted.length} onClick={() => setPlan(emptyPlan())}
                        className="text-xs font-semibold text-amber-300 hover:underline disabled:text-gray-500">Reset plan</button>
                </div>
                <ul className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-2">
                    {components.map((component) => {
                        const count = plan.inventory.get(component.id) ?? 0
                        return <li key={component.id} className={`flex min-w-0 flex-col rounded-lg border p-1 ${count ? 'border-amber-500/50 bg-amber-500/10' : 'border-white/10'}`}>
                            <button type="button" onClick={() => adjust(component.id, 1)} aria-label={`Add ${component.name}`}
                                title={component.name} className="flex min-h-9 min-w-0 items-center gap-1.5 rounded-md px-1 text-left hover:bg-white/10">
                                <ItemIcon path={component.iconPath} className="size-6" />
                                <span className="min-w-0 truncate text-xs font-medium">{component.name}</span>
                            </button>
                            <div className="flex items-center justify-between px-1 text-xs tabular-nums">
                                <button type="button" aria-label={`Remove ${component.name}`} disabled={!count} onClick={() => adjust(component.id, -1)}
                                    className="size-7 rounded-md text-base hover:bg-white/10 disabled:text-gray-600">−</button>
                                <span aria-label={`${component.name}: ${count}`}>{count}</span>
                                <button type="button" aria-label={`Add another ${component.name}`} onClick={() => adjust(component.id, 1)}
                                    className="size-7 rounded-md text-base hover:bg-white/10">+</button>
                            </div>
                        </li>
                    })}
                </ul>
                {plan.crafted.length > 0 && <div className="mt-4 border-t border-white/10 pt-3">
                    <div className="flex items-baseline justify-between gap-2">
                        <h3 className="text-sm font-bold">Crafted ({plan.crafted.length})</h3>
                        <button type="button" onClick={() => setPlan(undoCraft)} className="text-xs font-semibold text-amber-300 hover:underline">Undo last craft</button>
                    </div>
                    <ul className="mt-2 flex flex-wrap gap-1.5">
                        {plan.crafted.map(({ item }, index) => <li key={index} title={item.name} aria-label={item.name}>
                            <ItemIcon path={item.iconPath} className="size-7" />
                        </li>)}
                    </ul>
                </div>}
            </section>

            <section aria-labelledby="recipes-heading" className="min-w-0">
                <div className="mb-3 rounded-2xl border border-white/10 bg-[#16161f] p-4">
                    <div className="mb-3 flex flex-wrap items-baseline justify-between gap-1">
                        <h2 id="recipes-heading" className="font-bold">Recipes</h2>
                        <p aria-live="polite" className="text-xs tabular-nums text-gray-300">{craftable} craftable · {oneAway} one away</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                        <input type="search" aria-label="Search items or components" placeholder="Search item or component…" value={search}
                            onChange={(event) => setSearch(event.target.value)}
                            className="min-w-0 basis-full rounded-lg border border-white/15 bg-gray-950/60 px-3 py-2 text-base sm:flex-1 sm:basis-auto sm:text-sm" />
                        <div role="group" aria-label="Recipe availability" className="flex gap-1 rounded-lg bg-gray-950/60 p-1">
                            {FILTERS.map(({ value, label }) => <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}
                                className="rounded-md px-2 py-1.5 text-xs font-semibold text-gray-300 hover:bg-white/10 aria-pressed:bg-amber-400 aria-pressed:text-black">{label}</button>)}
                        </div>
                    </div>
                </div>
                {visible.length === 0 ? <p className="rounded-xl border border-dashed border-white/15 p-5 text-sm text-gray-300">
                    {term ? 'No recipes match this search and filter.' : filter === 'ready' ? 'No craftable items yet. Add more components to your inventory.' : 'No recipe is exactly one component away.'}
                </p> : <ul className="grid gap-2 md:grid-cols-2">
                    {visible.map(({ recipe, missing }) => <li key={recipe.item._id} className="flex min-w-0 flex-col gap-2 rounded-xl border border-white/10 bg-[#16161f] p-3">
                        <div className="flex items-center gap-2.5">
                            <ItemIcon path={recipe.item.iconPath} className="size-9" />
                            <h3 className="text-sm font-bold">{recipe.item.name}</h3>
                        </div>
                        <p className="text-xs text-gray-300">{recipe.parts.map(({ name }) => name).join(' + ')}</p>
                        {recipe.item.key && <Link to="/guides" search={{ item: recipe.item.key }}
                            className="self-start text-xs font-semibold text-amber-200 hover:underline">Who uses this item? →</Link>}
                        <div className="mt-auto flex min-h-7 items-center justify-between gap-2">
                            {missing.length === 0 ? <>
                                <span className="text-xs font-semibold text-emerald-300">Ready to craft</span>
                                <button type="button" aria-label={`Craft ${recipe.item.name}`} onClick={() => setPlan((previous) => craftItem(previous, recipe))}
                                    className="rounded-md bg-amber-400 px-2.5 py-1 text-xs font-bold text-black hover:bg-amber-300">Craft</button>
                            </> : <p className={`text-xs ${missing.length === 1 ? 'text-amber-300' : 'text-gray-400'}`}>
                                {missing.length === 1 ? `Missing: ${missing[0].name}` : 'Missing both components'}
                            </p>}
                        </div>
                    </li>)}
                </ul>}
            </section>
        </div>
    )
}
