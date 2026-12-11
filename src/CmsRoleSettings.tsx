import { useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { ConvexError } from 'convex/values'
import { api } from '../convex/_generated/api'
import type { CmsRole } from '../convex/contentModel'

const inputClass = 'rounded-lg border border-white/15 bg-gray-950/60 px-3 py-2 text-sm'
const actionClass = 'rounded-lg border border-white/15 px-3 py-2 text-xs font-semibold hover:bg-white/10 disabled:opacity-40'
const labels: Record<CmsRole, string> = { admin: 'Admin', content_writer: 'Content Writer' }

export function CmsRoleSettings({ currentEmail }: { currentEmail: string }) {
    const members = useQuery(api.cmsAccess.members, {})
    const setRole = useMutation(api.cmsAccess.setRole)
    const [email, setEmail] = useState('')
    const [role, setSelectedRole] = useState<CmsRole>('content_writer')
    const [busy, setBusy] = useState(false)
    const [revoke, setRevoke] = useState<string | null>(null)
    const [status, setStatus] = useState<{ error: boolean; message: string } | null>(null)

    async function apply(address: string, next: CmsRole | null) {
        if (busy) return
        setBusy(true)
        setStatus(null)
        try {
            await setRole({ email: address, role: next })
            setStatus({ error: false, message: next ? `${labels[next]} access saved.` : 'CMS access removed.' })
            setRevoke(null)
            setEmail('')
        } catch (error) {
            setStatus({ error: true, message: error instanceof ConvexError && typeof error.data === 'string' ? error.data : 'Could not update access.' })
        } finally { setBusy(false) }
    }

    return <section aria-labelledby="cms-access-title" className="space-y-4 rounded-xl border border-white/10 bg-[#16161f] p-4 sm:p-5">
        <div>
            <h2 id="cms-access-title" className="font-bold">Manage access</h2>
            <p className="mt-1 text-sm text-gray-300">Grant access to an exact Gmail or Google Workspace address. Content Writers can edit and publish content; only Admins can manage access.</p>
        </div>
        <form className="flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); void apply(email, role) }}>
            <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs font-semibold">
                Google account email
                <input className={inputClass} type="email" required maxLength={254} value={email} onChange={event => setEmail(event.target.value)} disabled={busy} />
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold">
                Role
                <select className={inputClass} value={role} onChange={event => setSelectedRole(event.target.value === 'admin' ? 'admin' : 'content_writer')} disabled={busy}>
                    <option value="content_writer">Content Writer</option><option value="admin">Admin</option>
                </select>
            </label>
            <button className="rounded-lg bg-amber-400 px-3 py-2 text-sm font-bold text-black disabled:opacity-40" disabled={busy || !email.trim()}>Save role</button>
        </form>
        {status && <p role={status.error ? 'alert' : 'status'} className={`text-sm ${status.error ? 'text-red-300' : 'text-emerald-300'}`}>{status.message}</p>}
        {members === undefined ? <p role="status" className="text-sm text-gray-300">Loading role assignments…</p> :
            <ul className="divide-y divide-white/10">
                {members.map(member => <li className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm" key={member.email}>
                    <div className="min-w-0 break-all"><span className="font-semibold">{member.email}</span>
                        <span className="ml-2 text-xs text-gray-300">{labels[member.role]}{member.bootstrap ? ' · Bootstrap' : ''}{member.email === currentEmail ? ' · You' : ''}</span></div>
                    {!member.bootstrap && member.email !== currentEmail && (revoke === member.email ?
                        <div className="flex gap-2">
                            <button type="button" className={`${actionClass} text-red-300`} disabled={busy} onClick={() => apply(member.email, null)}>Confirm revoke</button>
                            <button type="button" className={actionClass} disabled={busy} onClick={() => setRevoke(null)}>Cancel</button>
                        </div> : <div className="flex gap-2">
                            <button type="button" className={actionClass} disabled={busy} onClick={() => { setEmail(member.email); setSelectedRole(member.role) }}>Edit role</button>
                            <button type="button" className={`${actionClass} text-red-300`} disabled={busy} onClick={() => setRevoke(member.email)}>Revoke</button>
                        </div>)}
                </li>)}
            </ul>}
    </section>
}
