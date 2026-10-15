import { createFileRoute } from '@tanstack/react-router'
import { AuthenticateWithRedirectCallback } from '@clerk/clerk-react'
import { useAppAuth } from '~/auth'

export const Route = createFileRoute('/sso-callback')({
  component: SsoCallbackPage,
})

function SsoCallbackPage() {
  const { isClerkConfigured } = useAppAuth()

  return (
    <div className="min-h-[70vh] flex flex-col items-center justify-center p-6 text-center">
      <div className="w-8 h-8 border-2 border-amber-400 border-t-transparent rounded-full animate-spin mb-4" />
      <p className="text-sm text-gray-300 font-semibold">
        Đang hoàn tất đăng nhập Google...
      </p>
      {isClerkConfigured && <AuthenticateWithRedirectCallback />}
    </div>
  )
}
