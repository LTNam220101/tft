import { ConvexError, v } from 'convex/values'
import { mutation, query } from './_generated/server'
import { cmsRole } from './contentModel'
import type { QueryCtx } from './_generated/server'
import type { CmsRole } from './contentModel'

type CmsContext = Pick<QueryCtx, 'auth' | 'db'>
type CmsMember = { email: string; role: CmsRole; bootstrap: boolean }

function normalizeEmail(email: string) {
    return email.trim().toLowerCase()
}

function bootstrapEmail() {
    return normalizeEmail(process.env.CMS_BOOTSTRAP_ADMIN_EMAIL ?? '')
}

async function getAccess({ auth, db }: CmsContext): Promise<{ email: string; role: CmsRole | null } | null> {
    const identity = await auth.getUserIdentity()
    const issuer = process.env.CLERK_JWT_ISSUER_DOMAIN?.trim().replace(/\/+$/, '')
    if (!issuer || !identity || identity.issuer.replace(/\/+$/, '') !== issuer || identity.emailVerified !== true || !identity.email) return null
    const email = normalizeEmail(identity.email)
    if (email === bootstrapEmail()) return { email, role: 'admin' }
    const member = await db.query('cmsRoles').withIndex('by_email', q => q.eq('email', email)).unique()
    return { email, role: member?.role ?? null }
}

export async function requireCmsRole(ctx: CmsContext, adminOnly = false) {
    const access = await getAccess(ctx)
    if (!access?.role || (adminOnly && access.role !== 'admin')) throw new ConvexError('CMS access denied.')
    return access
}

export const viewer = query({
    args: {},
    handler: ctx => getAccess(ctx),
})

export const members = query({
    args: {},
    handler: async ctx => {
        await requireCmsRole(ctx, true)
        const bootstrap = bootstrapEmail()
        const rows = await ctx.db.query('cmsRoles').collect()
        const result: Array<CmsMember> = rows.filter(row => row.email !== bootstrap)
            .map(({ email, role }) => ({ email, role, bootstrap: false }))
        if (bootstrap) result.unshift({ email: bootstrap, role: 'admin', bootstrap: true })
        return result
    },
})

export const setRole = mutation({
    args: { email: v.string(), role: v.union(cmsRole, v.null()) },
    handler: async (ctx, { email: rawEmail, role }) => {
        const admin = await requireCmsRole(ctx, true)
        const email = normalizeEmail(rawEmail)
        if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ConvexError('Enter a valid Google account email.')
        if (email === bootstrapEmail()) throw new ConvexError('The bootstrap admin is managed in Convex environment variables.')
        if (email === admin.email) throw new ConvexError('You cannot change your own role.')
        const existing = await ctx.db.query('cmsRoles').withIndex('by_email', q => q.eq('email', email)).unique()
        if (role === null) {
            if (existing) await ctx.db.delete('cmsRoles', existing._id)
        } else if (existing) {
            await ctx.db.patch('cmsRoles', existing._id, { role, updatedBy: admin.email })
        } else {
            await ctx.db.insert('cmsRoles', { email, role, updatedBy: admin.email })
        }
        return null
    },
})
