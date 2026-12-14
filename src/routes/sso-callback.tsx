import { AuthenticateWithRedirectCallback } from '@clerk/clerk-react'
import { createFileRoute } from '@tanstack/react-router'
import { CmsClerkProvider } from '../cmsGoogleAuth'

export const Route = createFileRoute('/sso-callback')({
    validateSearch: (search: Record<string, unknown>) => ({
        destination: search.destination === 'vn-meta' || search.destination === 'rank-history' ? search.destination : undefined,
    }),
    head: () => ({ meta: [{ title: 'Signing in | T-Flex-T' }, { name: 'robots', content: 'noindex' }] }),
    component: CallbackPage,
})

function CallbackPage() {
    const { destination } = Route.useSearch()
    const returnTo = destination === 'vn-meta' ? '/meta/vn' : destination === 'rank-history' ? '/stats/rank-history' : '/cms'
    return <main className="mx-auto max-w-6xl px-4 py-8 text-gray-100">
        <CmsClerkProvider>
            <p role="status" className="text-sm text-gray-300">Finishing Google Sign-In…</p>
            <AuthenticateWithRedirectCallback signInForceRedirectUrl={returnTo} signUpForceRedirectUrl={returnTo} />
        </CmsClerkProvider>
    </main>
}
