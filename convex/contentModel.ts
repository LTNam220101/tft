import { v } from 'convex/values'
import type { Infer } from 'convex/values'

export const contentKind = v.union(v.literal('build'), v.literal('comp'), v.literal('collab'))
export const contentValue = v.union(
    v.object({ kind: v.literal('build'), title: v.string(), keys: v.array(v.string()), notes: v.string(), hidden: v.boolean() }),
    v.object({ kind: v.literal('comp'), title: v.string(), keys: v.array(v.string()), notes: v.string(), hidden: v.boolean(), level: v.number() }),
    v.object({ kind: v.literal('collab'), title: v.string(), keys: v.array(v.string()), notes: v.string(), hidden: v.boolean() }),
)
export type ContentValue = Infer<typeof contentValue>
export type ContentKind = Infer<typeof contentKind>
export type ContentEntry = ContentValue & { key: string; edited: boolean }

export const cmsRole = v.union(v.literal('admin'), v.literal('content_writer'))
export type CmsRole = Infer<typeof cmsRole>
