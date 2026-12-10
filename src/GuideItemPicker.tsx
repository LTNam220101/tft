import { useId, useRef, useState } from 'react'
import { getImageUrl } from '~/utils'

type ItemOption = { key: string; name: string; iconPath?: string }

function ItemLabel({ option }: { option: ItemOption }) {
    return <>
        {option.iconPath && <img src={getImageUrl(option.iconPath)} loading="lazy" alt="" className="size-7 shrink-0 rounded object-cover" />}
        <span className="min-w-0 break-words">{option.name}</span>
    </>
}

export function GuideItemPicker({ options, selected, onSelect }: {
    options: ReadonlyArray<ItemOption>
    selected: string
    onSelect: (key: string) => void
}) {
    const id = useId()
    const menu = useRef<HTMLDetailsElement>(null)
    const trigger = useRef<HTMLElement>(null)
    const [search, setSearch] = useState('')
    const current = options.find(option => option.key === selected)
    const term = search.trim().toLowerCase()
    const visible = term ? options.filter(option => option.name.toLowerCase().includes(term)) : options

    function close(key?: string) {
        if (key !== undefined) onSelect(key)
        if (menu.current) menu.current.open = false
        setSearch('')
        trigger.current?.focus()
    }

    return <details ref={menu} className="relative min-w-0 flex-1 basis-52" onKeyDown={event => {
        if (event.key === 'Escape' && menu.current?.open) {
            event.preventDefault()
            close()
        }
    }} onBlur={event => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget) && event.currentTarget.open) {
            event.currentTarget.open = false
            setSearch('')
        }
    }}>
        <summary ref={trigger} className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg border border-white/15 bg-gray-950 px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-amber-300" aria-controls={id}>
            <span className="sr-only">Item: </span>{current ? <ItemLabel option={current} /> : <span>Choose an item…</span>}
            <span aria-hidden="true" className="ml-auto text-gray-400">▾</span>
        </summary>
        <div id={id} className="absolute inset-x-0 top-full z-20 mt-1 rounded-xl border border-white/15 bg-[#16161f] p-2 shadow-xl">
            <input aria-label="Search item options" type="search" value={search} onChange={event => setSearch(event.target.value)}
                placeholder="Search items…" className="mb-2 w-full rounded-md border border-white/15 bg-gray-950 px-2 py-1.5 text-base sm:text-sm" />
            <ul aria-label="Item options" className="max-h-64 space-y-0.5 overflow-y-auto">
                {current && !term && <li><button type="button" onClick={() => close('')} className="w-full rounded-md px-2 py-2 text-left text-xs text-gray-300 hover:bg-white/10">Clear item</button></li>}
                {visible.map(option => <li key={option.key}>
                    <button type="button" aria-pressed={option.key === selected} onClick={() => close(option.key)}
                        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-white/10 aria-pressed:bg-amber-500/15 aria-pressed:text-amber-200">
                        <ItemLabel option={option} />
                    </button>
                </li>)}
            </ul>
            {!visible.length && <p role="status" className="p-2 text-xs text-gray-300">No items match.</p>}
        </div>
    </details>
}
