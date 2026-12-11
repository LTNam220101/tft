import { useMemo, useRef, useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { useConvex, useMutation, useQuery } from 'convex/react'
import { ConvexError } from 'convex/values'
import { api } from '../../convex/_generated/api'
import { COLLAB_TRAIT_ID, getChampionSlotCost, getSetLabel } from '../../convex/gameRules'
import { getCompRoadmapError } from '../../convex/contentModel'
import { CompRoadmapEditor } from '../CompRoadmapEditor'
import { CmsRoleSettings } from '../CmsRoleSettings'
import { CmsGoogleAuth } from '../cmsGoogleAuth'
import type { FormEvent } from 'react'
import type { ContentEntry, ContentKind, ContentValue } from '../../convex/contentModel'
import { getImageUrl } from '~/utils'

export const Route = createFileRoute('/cms')({
    head: () => ({ meta: [{ title: 'Content CMS | T-Flex-T' }, { name: 'robots', content: 'noindex' }] }),
    component: CmsPage,
    errorComponent: ({ reset }) => (
        <main className="mx-auto max-w-6xl px-4 py-8 text-gray-100">
            <p role="alert" className="mb-3 text-red-300">Could not load the content CMS.</p>
            <button type="button" className={secondaryButton} onClick={reset}>Try again</button>
        </main>
    ),
})

const datasets = [
    { kind: 'build', label: 'Champion builds' },
    { kind: 'comp', label: 'Team comps' },
    { kind: 'collab', label: 'Collab groups' },
] as const
const levels = Array.from({ length: 10 }, (_, index) => index + 1)

const panel = 'rounded-xl border border-white/10 bg-[#16161f] p-4 sm:p-5'
const input = 'w-full rounded-lg border border-white/15 bg-[#101018] px-3 py-2 text-sm text-gray-100 placeholder:text-gray-500 focus:border-amber-400 focus:outline-none'
const button = 'rounded-lg px-3 py-2 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40'
const secondaryButton = `${button} border border-white/15 text-gray-200 hover:bg-white/10`
const primaryButton = `${button} bg-amber-400 text-gray-950 hover:bg-amber-300`

function errorMessage(error: unknown, fallback: string) {
    return error instanceof ConvexError && typeof error.data === 'string' ? error.data : fallback
}

function CmsPage() {
    const activeSet = useQuery(api.sets.getActive, {})
    return (
        <main className="mx-auto max-w-6xl space-y-5 px-4 py-8 text-gray-100 sm:py-10">
            <header>
                {activeSet && <p className="text-xs font-bold uppercase tracking-widest text-amber-400">{getSetLabel(activeSet.setKey)}</p>}
                <h1 className="mt-1 text-3xl font-bold">Content CMS</h1>
                <p className="mt-2 text-sm text-gray-400">Review and edit the guides for the active set.</p>
            </header>
            {activeSet === undefined ? <p role="status">Loading the active set…</p> : activeSet === null ? (
                <p role="alert" className="text-red-300">No active set is configured.</p>
            ) : <CmsGoogleAuth key={activeSet.setKey}>
                {(signOut) => <CmsSession setKey={activeSet.setKey} signOut={signOut} />}
            </CmsGoogleAuth>}
        </main>
    )
}

function CmsSession({ setKey, signOut }: { setKey: string; signOut: () => void }) {
    const viewer = useQuery(api.cmsAccess.viewer, {})
    const builds = useQuery(api.content.editList, viewer?.role ? { setKey, kind: 'build' } : 'skip')
    if (viewer === undefined) return <p role="status" className="text-sm text-gray-300">Checking CMS access…</p>
    return <>
        <div className="flex flex-wrap items-center justify-between gap-2">
            {viewer && <p className="text-sm text-gray-300">{viewer.email}{viewer.role && ` · ${viewer.role === 'admin' ? 'Admin' : 'Content Writer'}`}</p>}
            <button type="button" className={secondaryButton} onClick={signOut}>Sign out</button>
        </div>
        {!viewer?.role ? <p role="alert" className="text-sm text-red-300">No CMS access for this account. Verify your email in Clerk and ask an admin to grant access to that address.</p> : <>
            {viewer.role === 'admin' && <details className="space-y-3 rounded-xl border border-white/10 p-3">
                <summary className="cursor-pointer px-1 text-sm font-semibold text-amber-300">Manage CMS access</summary>
                <CmsRoleSettings currentEmail={viewer.email} />
            </details>}
            {builds === undefined ? <p role="status" className="text-sm text-gray-300">Loading content…</p> :
                <Workspace key={viewer.email} setKey={setKey} builds={builds} />}
        </>}
    </>
}

type Dataset = { kind: ContentKind } & (
    { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; entries: Array<ContentEntry> }
)
type EditTarget = { key: string; original?: ContentEntry }
type Choice = { key: string; name: string; iconPath?: string; slots: number; cost?: number }

function Workspace({ setKey, builds }: { setKey: string; builds: Array<ContentEntry> }) {
    const client = useConvex()
    const save = useMutation(api.content.save)
    const [dataset, setDataset] = useState<Dataset>({ kind: 'build', status: 'ready', entries: builds })
    const [search, setSearch] = useState('')
    const [target, setTarget] = useState<EditTarget | null>(null)
    const [saving, setSaving] = useState(false)
    const [feedback, setFeedback] = useState<{ tone: 'error' | 'status'; text: string } | null>(null)
    const request = useRef(0)
    const { kind } = dataset

    const items = useQuery(api.queries.getItems, kind === 'build' ? { setKey } : 'skip')
    const champions = useQuery(api.queries.listChampions, kind !== 'build' ? { setKey } : 'skip')
    const choices = useMemo(() => {
        const rows = kind === 'build' ? items : champions
        if (!rows) return undefined
        const options: Array<Choice> = []
        for (const row of rows) {
            if (!row.key || (kind === 'collab' && 'traits' in row && row.traits?.some(trait => trait.id === COLLAB_TRAIT_ID))) continue
            options.push({
                key: row.key, name: row.name || row.key, iconPath: row.iconPath,
                slots: kind === 'comp' ? getChampionSlotCost(row) : 1, cost: 'cost' in row ? row.cost : undefined,
            })
        }
        options.sort((a, b) => a.name.localeCompare(b.name) || a.key.localeCompare(b.key))
        const byKey = new Map<string, Choice>()
        for (const option of options) byKey.set(option.key, option)
        return byKey
    }, [kind, items, champions])

    async function load(nextKind: ContentKind, focusKey?: string) {
        const id = ++request.current
        setDataset({ kind: nextKind, status: 'loading' })
        setTarget(null)
        try {
            const entries = await client.query(api.content.editList, { setKey, kind: nextKind })
            if (request.current !== id) return
            setDataset({ kind: nextKind, status: 'ready', entries })
            const original = focusKey ? entries.find(entry => entry.key === focusKey) : undefined
            if (original) setTarget({ key: original.key, original })
        } catch (cause) {
            if (request.current !== id) return
            setDataset({ kind: nextKind, status: 'error', message: errorMessage(cause, 'Could not load records. Try again.') })
        }
    }

    function switchDataset(nextKind: ContentKind) {
        if (kind === nextKind || saving) return
        setSearch('')
        setFeedback(null)
        void load(nextKind)
    }

    async function persist(key: string, value: ContentValue | null) {
        if (saving || dataset.status !== 'ready') return
        setSaving(true)
        setFeedback(null)
        try {
            await save({ setKey, kind, key, value })
            setFeedback({ tone: 'status', text: value ? 'Changes saved.' : 'Saved changes reset.' })
            setSearch('')
            await load(kind, key)
        } catch (cause) {
            setFeedback({ tone: 'error', text: errorMessage(cause, value ? 'Could not save changes.' : 'Could not reset saved changes.') })
        } finally {
            setSaving(false)
        }
    }

    const term = search.trim().toLowerCase()
    const entries = dataset.status === 'ready' && (term ? dataset.entries.filter(entry => matches(entry.title, entry.key, term)) : dataset.entries)
    return (
        <section className="space-y-4" aria-label="Content administration">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-2" role="group" aria-label="Content datasets">
                    {datasets.map(tab => (
                        <button key={tab.kind} type="button" className={kind === tab.kind ? primaryButton : secondaryButton}
                            aria-pressed={kind === tab.kind} disabled={saving} onClick={() => switchDataset(tab.kind)}>{tab.label}</button>
                    ))}
                </div>
            </div>
            {saving && <p role="status" className="text-sm text-gray-300">Updating content…</p>}
            {feedback && <p role={feedback.tone === 'error' ? 'alert' : 'status'} className={`text-sm ${feedback.tone === 'error' ? 'text-red-300' : 'text-emerald-300'}`}>{feedback.text}</p>}
            {dataset.status === 'loading' && <p role="status" className="text-sm text-gray-300">Loading records…</p>}
            {dataset.status === 'error' && (
                <div className={`${panel} space-y-3`}>
                    <p role="alert" className="text-sm text-red-300">{dataset.message}</p>
                    <button type="button" className={secondaryButton} disabled={saving} onClick={() => void load(kind)}>Retry</button>
                </div>
            )}
            {entries && (
                <div className="grid items-start gap-4 md:grid-cols-[19rem_minmax(0,1fr)]">
                    <section className={`${panel} space-y-3`} aria-label="Records">
                        <label className="block text-sm font-semibold" htmlFor="cms-record-search">Search records</label>
                        <input id="cms-record-search" type="search" className={input} placeholder="Name or key" value={search}
                            onChange={event => setSearch(event.target.value)} disabled={saving} />
                        {kind === 'comp' && (
                            <button type="button" className={secondaryButton} disabled={saving || (target !== null && !target.original)} onClick={() => {
                                setTarget({ key: `custom-${crypto.randomUUID()}` })
                                setFeedback(null)
                            }}>Add custom comp</button>
                        )}
                        {!entries.length ? <p className="text-sm text-gray-400">{term ? 'No matching records.' : 'No records in this dataset.'}</p> : (
                            <ul className="max-h-[32rem] space-y-1 overflow-y-auto">
                                {entries.map(entry => (
                                    <li key={entry.key}>
                                        <button type="button" aria-pressed={target?.key === entry.key} disabled={saving}
                                            className={`${button} w-full border text-left ${target?.key === entry.key ? 'border-amber-400/60 bg-amber-400/10' : 'border-transparent hover:bg-white/5'}`}
                                            onClick={() => {
                                                if (target?.key === entry.key) return
                                                setTarget({ key: entry.key, original: entry })
                                                setFeedback(null)
                                            }}>
                                            <span className="block break-words">{entry.title}</span>
                                            <span className="text-xs font-normal text-gray-400">{entry.edited ? 'Edited' : 'Generated'}{entry.hidden ? ' · Hidden' : ''}</span>
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </section>
                    {target ? (
                        <RecordEditor key={target.key} setKey={setKey} target={target} choices={choices} saving={saving}
                            save={value => void persist(target.key, value)} cancel={() => { setTarget(null); setFeedback(null) }} />
                    ) : <p className={`${panel} text-sm text-gray-400`}>Select a record to edit.</p>}
                </div>
            )}
        </section>
    )
}

function matches(name: string, key: string, term: string) {
    return name.toLowerCase().includes(term) || key.toLowerCase().includes(term)
}

function toDraft(entry?: ContentEntry): ContentValue {
    if (!entry) return { kind: 'comp', title: '', notes: '', keys: [], level: 8, hidden: false }
    const { title, keys, notes, hidden } = entry
    const fields = { title, keys, notes, hidden }
    return entry.kind === 'comp'
        ? { ...fields, kind: entry.kind, level: entry.level, ...(entry.roadmapSource === 'edited' ? { roadmap: entry.roadmap } : {}) }
        : { ...fields, kind: entry.kind }
}

function RecordEditor({ setKey, target, choices, saving, save, cancel }: {
    setKey: string
    target: EditTarget
    choices: ReadonlyMap<string, Choice> | undefined
    saving: boolean
    save: (value: ContentValue | null) => void
    cancel: () => void
}) {
    const [draft, setDraft] = useState(() => toDraft(target.original))
    const [pickerSearch, setPickerSearch] = useState('')
    const [confirmReset, setConfirmReset] = useState(false)
    const isBuild = draft.kind === 'build'
    const noun = isBuild ? 'items' : 'champions'
    const limit = draft.kind === 'comp' ? draft.level : isBuild ? 12 : 6
    const used = draft.kind === 'comp' ? draft.keys.reduce((total, key) => total + (choices?.get(key)?.slots ?? 1), 0) : draft.keys.length
    const boardIssue = !choices ? 'Loading picker options…'
        : draft.keys.some(key => !choices.has(key)) ? 'Remove unavailable selections before saving.'
        : draft.kind === 'collab' && draft.keys.length < 5 ? 'Select at least five guest champions.'
        : draft.kind === 'comp' && !draft.keys.length ? 'Select at least one champion.'
        : used > limit ? 'Remove selections to fit the current limit.'
        : ''
    const original = target.original
    const cachedRoadmap = original?.kind === 'comp' && original.roadmapSource === 'generated' &&
        draft.kind === 'comp' && draft.keys === original.keys && draft.level === original.level ? original.roadmap : undefined
    const previewArgs = draft.kind === 'comp' && !boardIssue && !draft.roadmap && !cachedRoadmap
        ? { setKey, keys: draft.keys, level: draft.level }
        : 'skip'
    const preview = useQuery(api.content.previewCompRoadmap, previewArgs)
    const invalid = boardIssue || (draft.kind === 'comp' && draft.roadmap
        ? getCompRoadmapError(draft.roadmap, draft.keys, key => choices?.get(key)?.slots)
        : undefined)
    const term = pickerSearch.trim().toLowerCase()
    const { options, matchCount } = useMemo(() => {
        const matchingOptions: Array<Choice> = []
        let totalMatches = 0
        if (choices) {
            for (const option of choices.values()) {
                if (draft.keys.includes(option.key) || (term && !matches(option.name, option.key, term))) continue
                if (matchingOptions.length < 40) matchingOptions.push(option)
                totalMatches++
            }
        }
        return { options: matchingOptions, matchCount: totalMatches }
    }, [choices, draft.keys, term])

    function setKeys(keys: Array<string>) {
        setDraft({ ...draft, keys })
    }

    function move(index: number, offset: number) {
        const keys = [...draft.keys]
        const next = index + offset
        ;[keys[index], keys[next]] = [keys[next], keys[index]]
        setKeys(keys)
    }

    function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (!saving && !invalid && draft.title.trim()) save(draft)
    }

    return (
        <form className={panel} onSubmit={submit}>
            <fieldset disabled={saving} className="min-w-0 space-y-4">
                <div>
                    <h2 className="text-lg font-bold">{target.original ? 'Edit record' : 'New custom comp'}</h2>
                    {target.original && <p className="break-all text-xs text-gray-400">{target.key}</p>}
                </div>
                <label className="block space-y-1 text-sm font-semibold">
                    <span>Name</span>
                    <input className={input} value={draft.title} onChange={event => setDraft({ ...draft, title: event.target.value })} required maxLength={100} />
                </label>
                <label className="block space-y-1 text-sm font-semibold">
                    <span>Notes</span>
                    <textarea className={input} value={draft.notes} onChange={event => setDraft({ ...draft, notes: event.target.value })} rows={4} maxLength={3000} />
                </label>
                {draft.kind === 'comp' && (
                    <label className="flex items-center gap-3 text-sm font-semibold">
                        <span>Level</span>
                        <select className={`${input} max-w-24`} value={draft.level} onChange={event => setDraft({ ...draft, level: Number(event.target.value) })}>
                            {levels.map(level => <option key={level} value={level}>{level}</option>)}
                        </select>
                    </label>
                )}
                {draft.kind !== 'collab' && (
                    <label className="flex items-center gap-2 text-sm">
                        <input type="checkbox" checked={draft.hidden} onChange={event => setDraft({ ...draft, hidden: event.target.checked })} />
                        Hide from public guides
                    </label>
                )}
                <section className="space-y-3" aria-label={`Selected ${noun}`}>
                    <div>
                        <h3 className="text-sm font-semibold">{isBuild ? 'Item priority' : 'Champion order'}</h3>
                        <p className="text-xs text-gray-400">{used} / {limit} {draft.kind === 'comp' ? 'board slots' : noun}{draft.kind === 'collab' && ' · 5–6 guests required'}</p>
                    </div>
                    {draft.keys.length > 0 && (
                        <ol className="space-y-1">
                            {draft.keys.map((key, index) => {
                                const choice = choices?.get(key)
                                const name = choice?.name ?? key
                                return (
                                    <li key={key} className="flex flex-wrap items-center gap-2 rounded-lg bg-white/5 px-2 py-1 text-sm">
                                        <span className="text-xs tabular-nums text-gray-400">{index + 1}.</span>
                                        {choice?.iconPath && <img className="size-6 rounded object-cover" alt="" src={getImageUrl(choice.iconPath)} />}
                                        <span className="min-w-0 flex-1 break-words">{name}</span>
                                        <button type="button" className={secondaryButton} disabled={index === 0} aria-label={`Move ${name} up`} onClick={() => move(index, -1)}>↑</button>
                                        <button type="button" className={secondaryButton} disabled={index === draft.keys.length - 1} aria-label={`Move ${name} down`} onClick={() => move(index, 1)}>↓</button>
                                        <button type="button" className={secondaryButton} aria-label={`Remove ${name}`} onClick={() => setKeys(draft.keys.filter(selected => selected !== key))}>Remove</button>
                                    </li>
                                )
                            })}
                        </ol>
                    )}
                    <label className="block space-y-1 text-sm font-semibold">
                        <span>Add {noun}</span>
                        <input type="search" className={input} placeholder={`Search ${noun} by name or key`} value={pickerSearch}
                            onChange={event => setPickerSearch(event.target.value)} disabled={!choices} />
                    </label>
                    {choices && (options.length ? (
                        <>
                            <ul className="max-h-52 space-y-1 overflow-y-auto">
                                {options.map(option => (
                                    <li key={option.key}>
                                        <button type="button" className={`${secondaryButton} flex w-full items-center gap-2 text-left`} disabled={used + option.slots > limit}
                                            onClick={() => setKeys([...draft.keys, option.key])}>
                                            {option.iconPath && <img className="size-6 rounded object-cover" alt="" src={getImageUrl(option.iconPath)} loading="lazy" />}
                                            <span className="min-w-0 flex-1 break-words">{option.name}</span>
                                            {option.slots > 1 && <span className="text-xs text-gray-400">{option.slots} slots</span>}
                                            <span className="text-amber-300">Add</span>
                                        </button>
                                    </li>
                                ))}
                            </ul>
                            {matchCount > options.length && <p className="text-xs text-gray-400">Showing {options.length} of {matchCount}. Narrow your search to find more.</p>}
                        </>
                    ) : <p className="text-sm text-gray-400">No matching {noun} to add.</p>)}
                </section>
                {draft.kind === 'comp' && <CompRoadmapEditor roadmap={draft.roadmap} generated={cachedRoadmap ?? preview}
                    generating={previewArgs !== 'skip' && preview === undefined} choices={choices} finalKeys={draft.keys}
                    styles={{ input, button: secondaryButton }} onChange={roadmap => {
                        const comp = { ...draft }
                        if (roadmap) comp.roadmap = roadmap
                        else delete comp.roadmap
                        setDraft(comp)
                    }} />}
                {invalid && <p className="text-sm text-gray-400" role="status">{invalid}</p>}
                <div className="flex flex-wrap gap-2">
                    <button type="submit" className={primaryButton} disabled={!!invalid || !draft.title.trim()}>{saving ? 'Updating…' : 'Save'}</button>
                    <button type="button" className={secondaryButton} onClick={cancel}>Discard draft</button>
                    {target.original?.edited && !confirmReset && (
                        <button type="button" className={secondaryButton} onClick={() => setConfirmReset(true)}>Reset saved changes…</button>
                    )}
                </div>
                {confirmReset && (
                    <div className="space-y-2 rounded-lg border border-amber-400/30 p-3 text-sm">
                        <p>Restore the generated record, or delete it if it was added manually. Unsaved changes will be discarded.</p>
                        <div className="flex flex-wrap gap-2">
                            <button type="button" className={primaryButton} onClick={() => { setConfirmReset(false); save(null) }}>Confirm reset</button>
                            <button type="button" className={secondaryButton} onClick={() => setConfirmReset(false)}>Keep editing</button>
                        </div>
                    </div>
                )}
            </fieldset>
        </form>
    )
}
