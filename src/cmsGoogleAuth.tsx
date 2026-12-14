import { useEffect, useState } from 'react'
import { ClerkProvider, useAuth, useClerk, useSignIn } from '@clerk/clerk-react'
import { ConvexReactClient, useConvex, useConvexAuth } from 'convex/react'
import { ConvexProviderWithClerk } from 'convex/react-clerk'
import type { ReactNode } from 'react'

export function CmsClerkProvider({ children }: { children: ReactNode }) {
    const publishableKey = (import.meta.env.VITE_CLERK_PUBLISHABLE_KEY as string | undefined)?.trim()
    if (!publishableKey) return <p role="status" className="text-sm text-gray-300">Clerk Sign-In is not configured. Set VITE_CLERK_PUBLISHABLE_KEY to enable this CMS.</p>
    return <ClerkProvider publishableKey={publishableKey}>{children}</ClerkProvider>
}

type GoogleSignInOptions = { returnTo: '/cms' | '/meta/vn' | '/stats/rank-history'; description: string }
type SessionProps = GoogleSignInOptions & { children: (signOut: () => void) => ReactNode }

function GoogleButton({ returnTo, description }: GoogleSignInOptions) {
    const { isLoaded, signIn } = useSignIn()
    const [pending, setPending] = useState(false)
    const [error, setError] = useState('')

    async function startGoogleSignIn() {
        if (!isLoaded || pending) return
        setError('')
        setPending(true)
        try {
            await signIn.authenticateWithRedirect({
                strategy: 'oauth_google',
                redirectUrl: returnTo === '/cms' ? '/sso-callback' :
                    returnTo === '/meta/vn' ? '/sso-callback?destination=vn-meta' : '/sso-callback?destination=rank-history',
                redirectUrlComplete: returnTo,
            })
        } catch {
            setPending(false)
            setError('Could not start Google Sign-In. Try again.')
        }
    }

    return <div className="max-w-md space-y-3 rounded-xl border border-white/10 bg-[#16161f] p-4">
        <p className="text-sm text-gray-300">{description}</p>
        <button type="button" onClick={startGoogleSignIn} disabled={!isLoaded || pending}
            className="rounded-lg bg-white px-4 py-2 text-sm font-semibold text-gray-950 hover:bg-gray-200 disabled:opacity-50">
            {pending ? 'Redirecting to Google…' : 'Continue with Google'}
        </button>
        {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
    </div>
}

function CmsSessionGate({ children, returnTo, description }: SessionProps) {
    const { isLoaded, isSignedIn } = useAuth()
    const { isLoading, isAuthenticated } = useConvexAuth()
    const clerk = useClerk()
    const signOut = () => { void clerk.signOut() }
    if (!isLoaded || isLoading) return <p role="status" className="text-sm text-gray-300">Checking sign-in…</p>
    if (!isSignedIn) return <GoogleButton returnTo={returnTo} description={description} />
    if (!isAuthenticated) return <p role="alert" className="text-sm text-red-300">
        Could not verify the Clerk session. <button type="button" className="underline" onClick={signOut}>Sign out and retry</button>
    </p>
    return children(signOut)
}

function ScopedCmsClient(props: SessionProps) {
    const url = useConvex().url
    const [client, setClient] = useState<ConvexReactClient | null>(null)
    useEffect(() => {
        // Keep Clerk authentication off the public player's Convex connection.
        const scoped = new ConvexReactClient(url)
        setClient(scoped)
        return () => { void scoped.close() }
    }, [url])
    if (!client) return <p role="status" className="text-sm text-gray-300">Connecting to the CMS…</p>
    return <ConvexProviderWithClerk client={client} useAuth={useAuth}>
        <CmsSessionGate {...props} />
    </ConvexProviderWithClerk>
}

export function CmsGoogleAuth({
    children, returnTo = '/cms', description = 'Sign in with an authorized Google account to edit content.',
}: Pick<SessionProps, 'children'> & Partial<GoogleSignInOptions>) {
    return <CmsClerkProvider><ScopedCmsClient returnTo={returnTo} description={description}>{children}</ScopedCmsClient></CmsClerkProvider>
}
