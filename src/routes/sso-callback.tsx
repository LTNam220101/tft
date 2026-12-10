import { AuthenticateWithRedirectCallback } from '@clerk/clerk-react'
import { createFileRoute } from '@tanstack/react-router'
import { CmsClerkProvider } from '../cmsGoogleAuth'

export const Route = createFileRoute('/sso-callback')({
    head: () => ({ meta: [{ title: 'Signing in | T-Flex-T' }, { name: 'robots', content: 'noindex' }] }),
    component: CallbackPage,
})

function CallbackPage() {
    return <main className="mx-auto max-w-6xl px-4 py-8 text-gray-100">
        <CmsClerkProvider>
            <p role="status" className="text-sm text-gray-300">Finishing Google Sign-In…</p>
            <AuthenticateWithRedirectCallback signInForceRedirectUrl="/cms" signUpForceRedirectUrl="/cms" />
        </CmsClerkProvider>
    </main>
}
