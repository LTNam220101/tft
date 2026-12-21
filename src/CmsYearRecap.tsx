import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '@clerk/clerk-react'
import { Link } from '@tanstack/react-router'
import { useMutation, useQueries } from 'convex/react'
import { ConvexError } from 'convex/values'
import { api } from '../convex/_generated/api'
import type { RequestForQueries } from 'convex/react'
import type { FormEvent } from 'react'
import type { Id } from '../convex/_generated/dataModel'
import type { RecapProgress } from '../convex/yearRecapModel'
import { PLAYER_REGIONS } from '~/playerRegions'
import { Button, Panel } from '~/ui/primitives'

type JobId = Id<'tftYearRecaps'>

function loadLastJob(storageKey: string): JobId | null {
    try {
        return window.sessionStorage.getItem(storageKey) as JobId | null
    } catch {
        return null
    }
}

function saveLastJob(storageKey: string, id: JobId) {
    try {
        window.sessionStorage.setItem(storageKey, id)
    } catch {
        // The live status still works when browser storage is unavailable.
    }
}

export function CmsYearRecap() {
    const { sessionId } = useAuth()
    const storageKey = sessionId ? `cms:year-recap:2026:${sessionId}` : null
    const start = useMutation(api.yearRecap.start)
    const [id, setId] = useState<JobId | null>(() => storageKey ? loadLastJob(storageKey) : null)
    const [draft, setDraft] = useState<{ riotId: string; platform: string } | null>(null)
    const [pending, setPending] = useState(false)
    const [error, setError] = useState<{ message: string; invalidRiotId?: boolean } | null>(null)
    // Convex keys its subscription on this object's identity, including when no job is selected.
    const queries = useMemo((): RequestForQueries => id ? { job: { query: api.yearRecap.job, args: { id } } } : {}, [id])
    const { job }: { job?: RecapProgress | Error | null } = useQueries(queries)
    const activeJob = job instanceof Error ? null : job
    const riotId = draft?.riotId ?? (activeJob ? `${activeJob.name}#${activeJob.tag}` : '')
    const platform = draft?.platform ?? activeJob?.platform ?? PLAYER_REGIONS[0].value
    const loadingJob = id !== null && job === undefined
    const running = activeJob?.status === 'running'
    const busy = pending || loadingJob || running

    useEffect(() => {
        // Clerk access can resolve after the router first attempts to scroll to the anchor.
        if (window.location.hash === '#year-recap') document.getElementById('year-recap')?.scrollIntoView({ block: 'start' })
    }, [])

    function edit(nextRiotId: string, nextPlatform: string) {
        setDraft({ riotId: nextRiotId, platform: nextPlatform })
        setError(null)
    }

    async function publish(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (busy) return
        const parts = riotId.split('#')
        const [name, tag] = parts.map(part => part.trim())
        if (parts.length !== 2 || !name || !tag || /[/\\]/.test(name + tag)) {
            setError({ message: 'Enter a Riot ID in GameName#Tag format.', invalidRiotId: true })
            return
        }

        setPending(true)
        setError(null)
        try {
            const nextId = await start({ platform, name, tag })
            if (storageKey) saveLastJob(storageKey, nextId)
            setId(nextId)
        } catch (cause) {
            setError({ message: cause instanceof ConvexError && typeof cause.data === 'string'
                ? cause.data : 'Could not start recap generation. Try again.' })
        } finally {
            setPending(false)
        }
    }

    return <Panel id="year-recap" aria-labelledby="year-recap-title" className="scroll-mt-24 space-y-4">
        <div>
            <h2 id="year-recap-title" className="font-bold">TFT 2026 Year Recap</h2>
            <p id="year-recap-publish-note" className="mt-1 text-sm text-gray-300">
                Generate &amp; publish fetches a player’s 2026 TFT matches and creates a public, unlisted snapshot. Anyone with the link can view it.
            </p>
        </div>
        <form aria-describedby="year-recap-publish-note" onSubmit={publish} className="space-y-2">
            <div className="grid gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto] sm:items-end">
                <label className="space-y-1 text-sm text-gray-300">
                    <span>Riot ID</span>
                    <input name="riotId" className="tf-input" placeholder="GameName#Tag" value={riotId} maxLength={80} autoComplete="off" spellCheck={false}
                        aria-invalid={error?.invalidRiotId} aria-describedby={error?.invalidRiotId ? 'year-recap-form-error' : undefined}
                        disabled={busy} onChange={event => edit(event.currentTarget.value, platform)} />
                </label>
                <label className="space-y-1 text-sm text-gray-300">
                    <span>Platform</span>
                    <select name="platform" className="tf-input" value={platform} disabled={busy} onChange={event => edit(riotId, event.currentTarget.value)}>
                        {PLAYER_REGIONS.map(region => <option key={region.value} value={region.value}>{region.label}</option>)}
                    </select>
                </label>
                <Button type="submit" variant="primary" disabled={busy}>
                    {pending ? 'Starting…' : running ? 'Generating…' : 'Generate & publish'}
                </Button>
            </div>
            <p className="text-xs text-gray-400">
                Submit the same Riot ID and platform to retry or refresh. A recent snapshot may be reused, and the previous link stays live during a refresh.
            </p>
            {error && <p id="year-recap-form-error" role="alert" className="text-sm text-red-300">{error.message}</p>}
        </form>
        {pending && <p role="status" className="text-sm text-gray-300">Starting recap generation…</p>}
        {loadingJob && <p role="status" className="text-sm text-gray-300">Loading recap job status…</p>}
        {job instanceof Error && <p role="alert" className="text-sm text-red-300">
            Could not load the recap job. Reload this page to try again, or submit the Riot ID again.
        </p>}
        {job === null && <p role="alert" className="text-sm text-red-300">The last recap job was not found. Submit the Riot ID again.</p>}
        {id === null && !pending && <p className="text-sm text-gray-400">No recap job selected.</p>}
        {activeJob && <JobStatus job={activeJob} />}
    </Panel>
}

function JobStatus({ job }: { job: RecapProgress }) {
    const { platform, name, tag, status, checked, skipped, message, hasSnapshot } = job
    const failed = status === 'failed'
    return <div className="space-y-2 border-t border-white/10 pt-3 text-sm">
        <p className="break-words font-semibold">{name}#{tag} <span className="text-gray-400">· {platform.toUpperCase()}</span></p>
        <div role={failed ? 'alert' : 'status'} className="space-y-1">
            <p className={`font-semibold ${failed ? 'text-red-300' : status === 'ready' ? 'text-emerald-300' : 'text-amber-300'}`}>
                {failed ? 'Generation failed' : status === 'ready' ? 'Recap published' : 'Generation in progress'}
            </p>
            {message && <p className="text-gray-300">{message}</p>}
            <p className="text-gray-300">Matches checked: {checked.toLocaleString()} · Skipped: {skipped.toLocaleString()}</p>
        </div>
        {hasSnapshot && <Link className="font-semibold text-amber-300 underline underline-offset-2" to="/recap/2026/$platform/$name/$tag" params={{ platform, name, tag }}>
            {status === 'ready' ? 'View published recap' : 'View the previous published recap'}
        </Link>}
    </div>
}
