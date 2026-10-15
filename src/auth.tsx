import * as React from 'react'
import { createPortal } from 'react-dom'
import {
  ClerkProvider,
  UserButton,
  useClerk,
  useAuth as useClerkAuth,
  useSignIn,
  useUser,
} from '@clerk/clerk-react'
import { ConvexProvider, useMutation, useQuery } from 'convex/react'
import { ConvexProviderWithClerk } from 'convex/react-clerk'
import { api } from '../convex/_generated/api'
import type { ConvexReactClient } from 'convex/react'

export const FREE_OPTIMIZER_LIMIT = 5
const STORAGE_ANON_ID_KEY = 'tflext_anon_id'
const STORAGE_USES_KEY = 'tflext_optimizer_uses'

export interface AuthUser {
  id: string
  name: string | null
  email: string | null
  imageUrl: string | null
}

export type AuthModalReason = 'limit_reached' | 'manual'

export interface AuthContextValue {
  isLoaded: boolean
  isSignedIn: boolean
  isClerkConfigured: boolean
  user: AuthUser | null
  anonId: string
  freeUsesLimit: number
  freeUsesUsed: number
  remainingFreeUses: number | null
  canUseOptimizer: boolean
  consumeLocalUse: () => boolean
  markLimitReached: () => void
  openAuthModal: (reason?: AuthModalReason) => void
  closeAuthModal: () => void
  signInWithGoogle: () => Promise<void>
  openClerkSignIn: () => void
  signOut: () => Promise<void>
}

const AuthContext = React.createContext<AuthContextValue | null>(null)

export function useAppAuth(): AuthContextValue {
  const ctx = React.useContext(AuthContext)
  if (!ctx) {
    throw new Error('useAppAuth must be used within AppAuthProvider')
  }
  return ctx
}

function getOrCreateAnonId(): string {
  if (typeof window === 'undefined') return ''
  try {
    let existing = window.localStorage.getItem(STORAGE_ANON_ID_KEY)
    if (!existing) {
      existing =
        typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? crypto.randomUUID()
          : `anon_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
      window.localStorage.setItem(STORAGE_ANON_ID_KEY, existing)
    }
    return existing
  } catch {
    return ''
  }
}

function readLocalUses(): number {
  if (typeof window === 'undefined') return 0
  try {
    const raw = window.localStorage.getItem(STORAGE_USES_KEY)
    if (!raw) return 0
    const parsed = parseInt(raw, 10)
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0
  } catch {
    return 0
  }
}

function writeLocalUses(count: number) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(STORAGE_USES_KEY, String(count))
  } catch {
    // ignore storage errors
  }
}

export function GoogleIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
      />
    </svg>
  )
}

function AuthModal({
  isOpen,
  reason,
  onClose,
  onGoogleSignIn,
  onOpenClerkModal,
  isClerkConfigured,
  freeUsesUsed,
  freeUsesLimit,
  isRedirecting,
  authError,
}: {
  isOpen: boolean
  reason: AuthModalReason
  onClose: () => void
  onGoogleSignIn: () => Promise<void>
  onOpenClerkModal: () => void
  isClerkConfigured: boolean
  freeUsesUsed: number
  freeUsesLimit: number
  isRedirecting: boolean
  authError: string | null
}) {
  if (!isOpen || typeof document === 'undefined') return null

  const isLimitReached = reason === 'limit_reached'

  return createPortal(
    <div
      className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-md rounded-3xl border border-amber-500/30 bg-gradient-to-b from-[#1a1929] to-[#0f0f18] p-6 sm:p-8 text-gray-100 shadow-2xl ring-1 ring-white/10"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 w-8 h-8 rounded-full bg-white/5 hover:bg-white/10 text-gray-400 hover:text-white flex items-center justify-center transition cursor-pointer"
          aria-label="Đóng"
        >
          ✕
        </button>

        <div className="flex flex-col items-center text-center">
          <div
            className={`mb-4 inline-flex items-center gap-2 rounded-full px-3.5 py-1 text-xs font-bold border ${
              isLimitReached
                ? 'bg-red-500/15 text-red-300 border-red-500/30'
                : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
            }`}
          >
            <span>{isLimitReached ? '🔒' : '✨'}</span>
            <span>
              {isLimitReached
                ? `ĐÃ HẾT LƯỢT MIỄN PHÍ (${freeUsesUsed}/${freeUsesLimit})`
                : 'TÀI KHOẢN T-FLEX-T'}
            </span>
          </div>

          <h2 className="text-2xl font-black tracking-tight text-white mb-2">
            {isLimitReached
              ? 'Đăng nhập để tiếp tục sử dụng'
              : 'Đăng nhập vào T-Flex-T'}
          </h2>

          <p className="text-sm text-gray-400 leading-relaxed mb-6">
            {isLimitReached
              ? `Bạn đã sử dụng hết ${freeUsesLimit} lượt dùng Optimizer miễn phí. Vui lòng đăng nhập bằng tài khoản Google để mở khóa không giới hạn lượt tạo đội hình và AI Suggest!`
              : 'Đăng nhập nhanh bằng Google để sử dụng TFT Team Optimizer & AI Suggest không giới hạn số lần.'}
          </p>

          <div className="w-full rounded-2xl bg-white/[0.03] border border-white/10 p-4 mb-6 text-left space-y-2.5 text-xs text-gray-300">
            <div className="flex items-center gap-2.5">
              <span className="text-amber-400 text-sm">⚡</span>
              <span>
                Sử dụng <strong>GENERATE TEAMS</strong> &{' '}
                <strong>AI Suggest</strong> không giới hạn
              </span>
            </div>
            <div className="flex items-center gap-2.5">
              <span className="text-emerald-400 text-sm">✓</span>
              <span>Đăng nhập 1 chạm an toàn bằng tài khoản Google</span>
            </div>
            <div className="flex items-center gap-2.5">
              <span className="text-purple-400 text-sm">★</span>
              <span>Hoàn toàn miễn phí 100% cho mọi kỳ thủ TFT</span>
            </div>
          </div>

          {authError && (
            <div className="w-full mb-4 rounded-xl bg-red-500/10 border border-red-500/30 p-3 text-xs text-red-300 text-left">
              {authError}
            </div>
          )}

          {isClerkConfigured ? (
            <div className="w-full space-y-3">
              <button
                type="button"
                disabled={isRedirecting}
                onClick={onGoogleSignIn}
                className="w-full py-3.5 px-4 rounded-xl bg-white hover:bg-gray-100 active:scale-[0.99] text-gray-900 font-bold text-sm shadow-lg transition flex items-center justify-center gap-3 cursor-pointer disabled:opacity-60"
              >
                {isRedirecting ? (
                  <>
                    <span className="w-4 h-4 border-2 border-gray-900 border-t-transparent rounded-full animate-spin" />
                    <span>Đang chuyển hướng tới Google...</span>
                  </>
                ) : (
                  <>
                    <GoogleIcon className="w-5 h-5 shrink-0" />
                    <span>Tiếp tục với Google</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={onOpenClerkModal}
                className="w-full py-2.5 px-4 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 hover:text-white font-semibold text-xs transition cursor-pointer"
              >
                Hoặc mở cửa sổ đăng nhập đầy đủ
              </button>
            </div>
          ) : (
            <div className="w-full space-y-3 text-left">
              <button
                type="button"
                onClick={onGoogleSignIn}
                className="w-full py-3.5 px-4 rounded-xl bg-white hover:bg-gray-100 text-gray-900 font-bold text-sm shadow-lg transition flex items-center justify-center gap-3 cursor-pointer"
              >
                <GoogleIcon className="w-5 h-5 shrink-0" />
                <span>Tiếp tục với Google</span>
              </button>
              <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 text-[11px] text-amber-200 leading-relaxed">
                <p className="font-bold text-amber-300 mb-1">
                  ⚙️ Chưa cấu hình VITE_CLERK_PUBLISHABLE_KEY
                </p>
                <p className="text-amber-200/80">
                  Thêm <code className="text-amber-300">VITE_CLERK_PUBLISHABLE_KEY=pk_test_...</code> vào file{' '}
                  <code className="text-amber-300">.env.local</code> và bật Google provider trên Clerk Dashboard để kích hoạt đăng nhập Google.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}

function useSharedQuotaState({
  isLoaded,
  isSignedIn,
  isClerkConfigured,
  user,
  onTriggerGoogleSignIn,
  onTriggerClerkModal,
  onTriggerSignOut,
}: {
  isLoaded: boolean
  isSignedIn: boolean
  isClerkConfigured: boolean
  user: AuthUser | null
  onTriggerGoogleSignIn: () => Promise<void>
  onTriggerClerkModal: () => void
  onTriggerSignOut: () => Promise<void>
}): {
  contextValue: AuthContextValue
  modalElement: React.ReactNode
} {
  const [anonId, setAnonId] = React.useState<string>('')
  const [localUsedCount, setLocalUsedCount] = React.useState<number>(0)
  const [modalOpen, setModalOpen] = React.useState(false)
  const [modalReason, setModalReason] = React.useState<AuthModalReason>('manual')
  const [isRedirecting, setIsRedirecting] = React.useState(false)
  const [authError, setAuthError] = React.useState<string | null>(null)

  React.useEffect(() => {
    setAnonId(getOrCreateAnonId())
    setLocalUsedCount(readLocalUses())
  }, [])

  const serverQuota = useQuery(
    api.users.getOptimizerQuota,
    anonId || user?.id
      ? { anonId: anonId || undefined, clerkId: user?.id }
      : 'skip',
  )

  const serverUsedCount =
    !isSignedIn && serverQuota && !serverQuota.isAuthenticated
      ? serverQuota.usedCount
      : 0

  React.useEffect(() => {
    if (!isSignedIn && serverUsedCount > localUsedCount) {
      setLocalUsedCount(serverUsedCount)
      writeLocalUses(serverUsedCount)
    }
  }, [isSignedIn, serverUsedCount, localUsedCount])

  React.useEffect(() => {
    if (isSignedIn && modalOpen) {
      setModalOpen(false)
      setIsRedirecting(false)
      setAuthError(null)
    }
  }, [isSignedIn, modalOpen])

  const freeUsesUsed = isSignedIn
    ? 0
    : Math.min(FREE_OPTIMIZER_LIMIT, Math.max(localUsedCount, serverUsedCount))

  const remainingFreeUses = isSignedIn
    ? null
    : Math.max(0, FREE_OPTIMIZER_LIMIT - freeUsesUsed)

  const canUseOptimizer = isSignedIn || freeUsesUsed < FREE_OPTIMIZER_LIMIT

  const openAuthModal = React.useCallback((reason: AuthModalReason = 'manual') => {
    setModalReason(reason)
    setAuthError(null)
    setModalOpen(true)
  }, [])

  const closeAuthModal = React.useCallback(() => {
    setModalOpen(false)
    setIsRedirecting(false)
    setAuthError(null)
  }, [])

  const consumeLocalUse = React.useCallback((): boolean => {
    if (isSignedIn) return true
    const current = Math.max(localUsedCount, serverUsedCount, readLocalUses())
    if (current >= FREE_OPTIMIZER_LIMIT) {
      setModalReason('limit_reached')
      setModalOpen(true)
      return false
    }
    const next = Math.min(FREE_OPTIMIZER_LIMIT, current + 1)
    setLocalUsedCount(next)
    writeLocalUses(next)
    return true
  }, [isSignedIn, localUsedCount, serverUsedCount])

  const markLimitReached = React.useCallback(() => {
    if (isSignedIn) return
    setLocalUsedCount(FREE_OPTIMIZER_LIMIT)
    writeLocalUses(FREE_OPTIMIZER_LIMIT)
    setModalReason('limit_reached')
    setModalOpen(true)
  }, [isSignedIn])

  const signInWithGoogle = React.useCallback(async () => {
    setAuthError(null)
    if (!isClerkConfigured) {
      setAuthError(
        'Vui lòng cấu hình VITE_CLERK_PUBLISHABLE_KEY trong file .env.local để đăng nhập bằng Google.',
      )
      return
    }
    try {
      setIsRedirecting(true)
      await onTriggerGoogleSignIn()
    } catch (err) {
      setIsRedirecting(false)
      setAuthError(
        err instanceof Error
          ? err.message
          : 'Không thể khởi tạo đăng nhập Google. Hãy thử mở cửa sổ đăng nhập.',
      )
    }
  }, [isClerkConfigured, onTriggerGoogleSignIn])

  const openClerkSignIn = React.useCallback(() => {
    setModalOpen(false)
    onTriggerClerkModal()
  }, [onTriggerClerkModal])

  const contextValue = React.useMemo<AuthContextValue>(
    () => ({
      isLoaded,
      isSignedIn,
      isClerkConfigured,
      user,
      anonId,
      freeUsesLimit: FREE_OPTIMIZER_LIMIT,
      freeUsesUsed,
      remainingFreeUses,
      canUseOptimizer,
      consumeLocalUse,
      markLimitReached,
      openAuthModal,
      closeAuthModal,
      signInWithGoogle,
      openClerkSignIn,
      signOut: onTriggerSignOut,
    }),
    [
      isLoaded,
      isSignedIn,
      isClerkConfigured,
      user,
      anonId,
      freeUsesUsed,
      remainingFreeUses,
      canUseOptimizer,
      consumeLocalUse,
      markLimitReached,
      openAuthModal,
      closeAuthModal,
      signInWithGoogle,
      openClerkSignIn,
      onTriggerSignOut,
    ],
  )

  const modalElement = (
    <AuthModal
      isOpen={modalOpen}
      reason={modalReason}
      onClose={closeAuthModal}
      onGoogleSignIn={signInWithGoogle}
      onOpenClerkModal={openClerkSignIn}
      isClerkConfigured={isClerkConfigured}
      freeUsesUsed={freeUsesUsed}
      freeUsesLimit={FREE_OPTIMIZER_LIMIT}
      isRedirecting={isRedirecting}
      authError={authError}
    />
  )

  return { contextValue, modalElement }
}

function ClerkAuthBridge({ children }: { children: React.ReactNode }) {
  const { isLoaded, isSignedIn, user: clerkUser } = useUser()
  const { signIn, isLoaded: isSignInLoaded } = useSignIn()
  const clerk = useClerk()
  const upsertUser = useMutation(api.users.upsertUser)
  const syncedUserIdRef = React.useRef<string | null>(null)

  const mappedUser = React.useMemo<AuthUser | null>(() => {
    if (!isSignedIn) return null
    return {
      id: clerkUser.id,
      name: clerkUser.fullName ?? clerkUser.username ?? clerkUser.firstName ?? null,
      email: clerkUser.primaryEmailAddress?.emailAddress ?? null,
      imageUrl: clerkUser.imageUrl || null,
    }
  }, [isSignedIn, clerkUser])

  React.useEffect(() => {
    if (!isSignedIn || !mappedUser) {
      syncedUserIdRef.current = null
      return
    }
    if (syncedUserIdRef.current === mappedUser.id) return
    syncedUserIdRef.current = mappedUser.id
    upsertUser({
      clerkId: mappedUser.id,
      email: mappedUser.email ?? undefined,
      name: mappedUser.name ?? undefined,
      imageUrl: mappedUser.imageUrl ?? undefined,
    }).catch((err) => {
      console.error('Failed to sync user to Convex:', err)
    })
  }, [isSignedIn, mappedUser, upsertUser])

  const handleGoogleSignIn = React.useCallback(async () => {
    if (isSignInLoaded && typeof window !== 'undefined') {
      await signIn.authenticateWithRedirect({
        strategy: 'oauth_google',
        redirectUrl: `${window.location.origin}/sso-callback`,
        redirectUrlComplete: window.location.pathname + window.location.search,
      })
      return
    }
    clerk.openSignIn()
  }, [isSignInLoaded, signIn, clerk])

  const handleOpenClerkModal = React.useCallback(() => {
    clerk.openSignIn()
  }, [clerk])

  const handleSignOut = React.useCallback(async () => {
    await clerk.signOut()
  }, [clerk])

  const { contextValue, modalElement } = useSharedQuotaState({
    isLoaded,
    isSignedIn: Boolean(isSignedIn),
    isClerkConfigured: true,
    user: mappedUser,
    onTriggerGoogleSignIn: handleGoogleSignIn,
    onTriggerClerkModal: handleOpenClerkModal,
    onTriggerSignOut: handleSignOut,
  })

  return (
    <AuthContext.Provider value={contextValue}>
      {children}
      {modalElement}
    </AuthContext.Provider>
  )
}

function FallbackAuthBridge({ children }: { children: React.ReactNode }) {
  const noopAsync = React.useCallback(async () => {}, [])
  const noop = React.useCallback(() => {}, [])

  const { contextValue, modalElement } = useSharedQuotaState({
    isLoaded: true,
    isSignedIn: false,
    isClerkConfigured: false,
    user: null,
    onTriggerGoogleSignIn: noopAsync,
    onTriggerClerkModal: noop,
    onTriggerSignOut: noopAsync,
  })

  return (
    <AuthContext.Provider value={contextValue}>
      {children}
      {modalElement}
    </AuthContext.Provider>
  )
}

export function AppAuthProvider({
  convexClient,
  children,
}: {
  convexClient: ConvexReactClient
  children: React.ReactNode
}) {
  const publishableKey = (
    (import.meta as any).env.VITE_CLERK_PUBLISHABLE_KEY as string | undefined
  )?.trim()

  if (publishableKey) {
    return (
      <ClerkProvider publishableKey={publishableKey}>
        <ConvexProviderWithClerk client={convexClient} useAuth={useClerkAuth}>
          <ClerkAuthBridge>{children}</ClerkAuthBridge>
        </ConvexProviderWithClerk>
      </ClerkProvider>
    )
  }

  return (
    <ConvexProvider client={convexClient}>
      <FallbackAuthBridge>{children}</FallbackAuthBridge>
    </ConvexProvider>
  )
}

export function HeaderAuthControls() {
  const {
    isLoaded,
    isSignedIn,
    isClerkConfigured,
    user,
    remainingFreeUses,
    freeUsesLimit,
    openAuthModal,
    signOut,
  } = useAppAuth()

  if (!isLoaded) {
    return (
      <div className="ml-auto flex items-center gap-2">
        <div className="h-8 w-28 rounded-xl bg-white/5 animate-pulse" />
      </div>
    )
  }

  if (isSignedIn && user) {
    return (
      <div className="ml-auto flex items-center gap-3">
        <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 px-3 py-1 text-xs font-bold text-emerald-300">
          <span>✨</span>
          <span>Không giới hạn</span>
        </span>
        <div className="flex items-center gap-2 rounded-full bg-white/5 border border-white/10 pl-2.5 pr-1.5 py-1">
          <span className="text-xs font-semibold text-gray-200 max-w-[140px] truncate hidden md:inline">
            {user.name || user.email || 'Kỳ thủ'}
          </span>
          {isClerkConfigured ? (
            <UserButton />
          ) : (
            <button
              type="button"
              onClick={() => signOut()}
              className="text-xs text-gray-400 hover:text-white px-2 py-0.5 cursor-pointer"
            >
              Thoát
            </button>
          )}
        </div>
      </div>
    )
  }

  const isExhausted = (remainingFreeUses ?? freeUsesLimit) <= 0

  return (
    <div className="ml-auto flex items-center gap-2 sm:gap-3">
      <button
        type="button"
        onClick={() => openAuthModal(isExhausted ? 'limit_reached' : 'manual')}
        className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold border transition cursor-pointer ${
          isExhausted
            ? 'bg-red-500/15 text-red-300 border-red-500/30 hover:bg-red-500/25'
            : 'bg-amber-500/10 text-amber-300 border-amber-500/25 hover:bg-amber-500/20'
        }`}
        title="Số lượt sử dụng Optimizer miễn phí còn lại (Đăng nhập để dùng không giới hạn)"
      >
        <span>{isExhausted ? '🔒' : '⚡'}</span>
        <span>
          {remainingFreeUses ?? freeUsesLimit}/{freeUsesLimit} lượt miễn phí
        </span>
      </button>

      <button
        type="button"
        onClick={() => openAuthModal('manual')}
        className="inline-flex items-center gap-2 rounded-xl bg-white hover:bg-gray-100 text-gray-900 font-bold text-xs px-3.5 py-2 shadow-md transition active:scale-95 cursor-pointer"
      >
        <GoogleIcon className="w-4 h-4 shrink-0" />
        <span>Đăng nhập</span>
      </button>
    </div>
  )
}
