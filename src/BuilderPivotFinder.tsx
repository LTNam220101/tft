import { useState } from 'react'
import { findPivots } from './pivotSearch'
import type { Pivot } from './pivotSearch'
import type { ComponentProps } from 'react'

type Search = Parameters<typeof findPivots>[0]

export function PivotFinder({ slots, units, champions, setKey, slotsUsed, evaluate, busy, onApply }:
    Omit<Search, 'level' | 'protectInvested'> & { slotsUsed: number; busy: boolean; onApply: (pivot: Pivot) => void }) {
    const [levelChoice, setLevelChoice] = useState<number | null>(null)
    const [protectInvested, setProtectInvested] = useState(true)
    const [search, setSearch] = useState<{ key: string; pivots: Array<Pivot> } | null>(null)
    const [applied, setApplied] = useState('')
    const level = levelChoice ?? Math.min(10, Math.max(1, slotsUsed))
    const snapshot = JSON.stringify([setKey, units, level, protectInvested])
    const pivots = search?.key === snapshot ? search.pivots : null
    const groups = [
        { title: 'Keep everyone', entries: pivots?.filter(pivot => !pivot.remove) ?? [] },
        { title: 'Swap one champion', entries: pivots?.filter(pivot => pivot.remove) ?? [] },
    ]
    const changeLevel: ComponentProps<'select'>['onChange'] = (event) => {
        setLevelChoice(Number(event.target.value))
        setApplied('')
    }

    return <details className="rounded-2xl border border-amber-500/25 bg-[#16161f] p-4">
        <summary className="cursor-pointer text-sm font-bold text-amber-300">Pivot Finder</summary>
        <p className="mt-2 text-xs text-gray-300">Find a trait upgrade with one purchase. New champions start at 1★. This compares trait tiers, not combat strength.</p>
        <form className="mt-3 flex flex-wrap items-center gap-3 text-xs" onSubmit={(event) => {
            event.preventDefault()
            if (!units.length || busy) return
            setApplied('')
            setSearch({ key: snapshot, pivots: findPivots({ slots, units, champions, setKey, level, protectInvested, evaluate }) })
        }}>
            <label className="flex items-center gap-2 text-gray-200">
                Target level
                <select value={level} onChange={changeLevel} className="rounded-lg border border-white/15 bg-gray-950 px-2 py-1.5">
                    {Array.from({ length: 10 }, (_, index) => index + 1).map(value => <option key={value} value={value}>{value}</option>)}
                </select>
            </label>
            <label className="flex items-center gap-2 text-gray-200">
                <input type="checkbox" checked={protectInvested} onChange={(event) => { setProtectInvested(event.target.checked); setApplied('') }} className="accent-amber-400" />
                Keep starred or equipped units
            </label>
            <button type="submit" disabled={!units.length || busy}
                className="rounded-lg bg-amber-400 px-3 py-1.5 font-bold text-black hover:bg-amber-300 disabled:opacity-40">Find pivots</button>
        </form>
        {!units.length ? <p className="mt-3 text-xs text-gray-400">Place a champion to start.</p> :
            pivots?.length === 0 ? <p role="status" className="mt-3 text-xs text-gray-300">No trait upgrade with one purchase at this level. Try another level or allow more units to be swapped.</p> :
                search && !pivots ? <p role="status" className="mt-3 text-xs text-gray-300">Board or settings changed. Run Pivot Finder again.</p> : null}
        {applied && <p role="status" className="mt-3 text-xs font-semibold text-emerald-300">{applied}</p>}
        {groups.map(({ title, entries }) => entries.length > 0 && <section key={title} className="mt-4 border-t border-white/10 pt-3">
            <h3 className="text-xs font-bold uppercase tracking-wide text-gray-300">{title}</h3>
            <ul className="mt-2 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                {entries.map(pivot => {
                    const addName = pivot.add.name ?? pivot.add.key
                    const removeName = pivot.remove && (champions.get(pivot.remove.key)?.name ?? pivot.remove.key)
                    return <li key={`${pivot.add.key}:${pivot.remove?.key ?? ''}`} className="flex flex-col gap-2 rounded-xl border border-white/10 bg-gray-950/40 p-3 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-1">
                            <span className="font-bold text-emerald-300">+{pivot.tierDelta} net trait {pivot.tierDelta === 1 ? 'tier' : 'tiers'}</span>
                            <span className="text-gray-300">{pivot.gold} gold · {pivot.slotsUsed}/{level} slots</span>
                        </div>
                        <div className="space-y-0.5">
                            <p><span className="text-gray-400">Add:</span> <strong>{addName}</strong>{pivot.add.isLocked && <span className="text-amber-300"> · Unlock required</span>}</p>
                            {removeName && <p><span className="text-gray-400">Remove:</span> <strong>{removeName}</strong>
                                {!!pivot.remove?.items.length && <span className="text-amber-300"> · Items unequipped</span>}</p>}
                        </div>
                        <ul className="mt-auto flex flex-wrap gap-1">
                            {pivot.changes.map(({ key, name, from, to }) => <li key={key}
                                className={`rounded-md px-1.5 py-0.5 ${to > from ? 'bg-emerald-400/10 text-emerald-200' : 'bg-red-400/10 text-red-200'}`}>
                                {name} {from} → {to}
                            </li>)}
                        </ul>
                        <button type="button" disabled={busy} onClick={() => {
                            onApply(pivot)
                            setSearch(null)
                            setApplied(removeName ? `Swapped ${removeName} for ${addName}.` : `Added ${addName}.`)
                        }} className="self-start rounded-md border border-amber-400/40 px-2 py-1 font-bold text-amber-200 hover:bg-amber-400/15 disabled:opacity-40">Apply pivot</button>
                    </li>
                })}
            </ul>
        </section>)}
    </details>
}
