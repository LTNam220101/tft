import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { encodeComp } from './rollGame/compParam'
import { getImageUrl } from '~/utils'

type Star = 1 | 2 | 3
export type BoardUnit = { key: string; hex: number; star?: Star; items: Array<string> }
type SavedBoard = { id: string; name: string; units: Array<BoardUnit> }

function isBoardUnit(value: unknown): value is BoardUnit {
    if (typeof value !== 'object' || value === null) return false
    const { key, hex, star, items } = value as Partial<Record<keyof BoardUnit, unknown>>
    return typeof key === 'string' && typeof hex === 'number' && Number.isInteger(hex) && hex >= 0 && hex < 28 &&
        (star === undefined || star === 1 || star === 2 || star === 3) &&
        Array.isArray(items) && items.length <= 3 && items.every((item: unknown) => typeof item === 'string')
}

function isSavedBoard(value: unknown): value is SavedBoard {
    if (typeof value !== 'object' || value === null) return false
    const { id, name, units } = value as Partial<SavedBoard>
    return typeof id === 'string' && typeof name === 'string' &&
        Array.isArray(units) && units.length > 0 && units.length <= 28 && units.every(isBoardUnit) &&
        new Set(units.map(unit => unit.hex)).size === units.length &&
        new Set(units.map(unit => unit.key)).size === units.length
}

export function SavedBoards({ setKey, boardUnits, champions, busy, onLoad }: {
    setKey: string
    boardUnits: Array<BoardUnit>
    champions: ReadonlyMap<string, { name?: string; iconPath?: string }>
    busy: boolean
    onLoad: (units: Array<BoardUnit>) => string
}) {
    const storageKey = `tft:saved-boards:v1:${setKey}`
    const [boards, setBoards] = useState<Array<SavedBoard>>([])
    const [name, setName] = useState('')
    const [notice, setNotice] = useState('')
    const [storageUnavailable, setStorageUnavailable] = useState(false)
    const refresh = () => {
        try {
            const raw = localStorage.getItem(storageKey)
            const data: unknown = raw ? JSON.parse(raw) : []
            setBoards(Array.isArray(data) ? data.filter(isSavedBoard) : [])
            setStorageUnavailable(false)
            setNotice('')
        } catch {
            setBoards([])
            setStorageUnavailable(true)
            setNotice('Could not read saved boards on this device.')
        }
    }
    const save = (next: Array<SavedBoard>, success: string) => {
        try {
            localStorage.setItem(storageKey, JSON.stringify(next))
            setBoards(next)
            setNotice(success)
            return true
        } catch {
            setNotice('Could not save changes. Check your browser storage settings.')
            return false
        }
    }

    return <>
        <button type="button" popoverTarget="saved-boards"
            className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-xs font-bold text-amber-200 hover:bg-amber-500/20">
            Saved boards
        </button>
        <section id="saved-boards" popover="auto" aria-labelledby="saved-boards-title"
            onToggle={(event) => { if (event.newState === 'open') refresh() }}
            className="fixed m-auto max-h-[calc(100dvh_-_2rem)] w-[min(34rem,calc(100vw_-_2rem))] overflow-hidden rounded-2xl border border-amber-500/25 bg-[#16161f] text-gray-100 shadow-2xl backdrop:bg-black/60 open:flex open:flex-col">
            <header className="border-b border-white/10 p-4">
                <div className="flex items-center justify-between gap-2">
                    <h2 id="saved-boards-title" className="text-lg font-bold">Saved boards</h2>
                    <button type="button" popoverTarget="saved-boards" popoverTargetAction="hide" aria-label="Close saved boards"
                        className="rounded-md px-2 text-lg text-gray-300 hover:bg-white/10">×</button>
                </div>
                <p className="mt-1 text-xs text-gray-300">Saved on this browser for the current set. Loading replaces the current board.</p>
                <form className="mt-3 flex gap-2" onSubmit={(event) => {
                    event.preventDefault()
                    const label = name.trim()
                    if (storageUnavailable || !label || !boardUnits.length) return
                    if (save([{ id: crypto.randomUUID(), name: label, units: boardUnits }, ...boards], `Saved ${label}.`)) setName('')
                }}>
                    <input aria-label="Board name" placeholder="Name this board…" maxLength={60} value={name}
                        onChange={(event) => setName(event.target.value)}
                        className="min-w-0 flex-1 rounded-lg border border-white/15 bg-gray-950/60 px-3 py-2 text-base sm:text-sm" />
                    <button type="submit" disabled={storageUnavailable || !name.trim() || !boardUnits.length}
                        className="rounded-lg bg-amber-400 px-3 py-2 text-xs font-bold text-black hover:bg-amber-300 disabled:opacity-40">Save current</button>
                </form>
                {!boardUnits.length && <p className="mt-2 text-xs text-gray-400">Place a champion to save a board.</p>}
                <p role="status" className="mt-2 text-xs text-amber-200">{notice}</p>
            </header>
            <div className="min-h-0 overflow-y-auto p-4 custom-scrollbar">
                {boards.length === 0 && !storageUnavailable && <p className="text-sm text-gray-300">No saved boards yet.</p>}
                <ul className="space-y-2">
                    {boards.map((board) => {
                        const available = board.units.filter(unit => champions.has(unit.key))
                        const comp = encodeComp(available.map(unit => ({ key: unit.key, star: unit.star ?? 2 })))
                        return <li key={board.id} className="rounded-xl border border-white/10 bg-gray-950/40 p-3">
                            <h3 className="break-words text-sm font-bold">{board.name}</h3>
                            <div className="mt-2 flex flex-wrap gap-1">
                                {available.map((unit) => {
                                    const champ = champions.get(unit.key)
                                    return champ?.iconPath && <img key={unit.key} src={getImageUrl(champ.iconPath)} alt={champ.name ?? unit.key}
                                        title={champ.name} className="size-7 rounded-md object-cover" />
                                })}
                            </div>
                            {available.length !== board.units.length && <p className="mt-2 text-xs text-amber-200">Some champions are no longer available.</p>}
                            <div className="mt-2 flex flex-wrap items-center gap-3 text-xs font-semibold">
                                <button type="button" disabled={busy || !available.length} className="text-amber-200 hover:underline disabled:text-gray-500"
                                    onClick={() => {
                                        const detail = onLoad(board.units)
                                        setNotice(`Loaded ${board.name}.${detail ? ` ${detail}` : ''}`)
                                    }}>Load board</button>
                                {available.length > 0 && <Link to="/roll" search={{ comp }} className="text-gray-200 hover:underline">Practice roll →</Link>}
                                <button type="button" onClick={() => save(boards.filter(entry => entry.id !== board.id), `Removed ${board.name}.`)}
                                    aria-label={`Remove ${board.name}`} className="ml-auto text-gray-400 hover:text-red-300">Remove</button>
                            </div>
                        </li>
                    })}
                </ul>
            </div>
        </section>
    </>
}
