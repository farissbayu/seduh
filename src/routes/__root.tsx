import { Outlet, createRootRoute } from '@tanstack/react-router'
import { APP_NAME } from '@shared'
import { GoogleSignInButton } from '@/features/auth/components/GoogleSignInButton'
import { useLogout, useSession } from '@/features/auth/hooks/useSession'

export const Route = createRootRoute({
  component: Root,
})

function Root() {
  const { user, isLoading } = useSession()

  return (
    <div className="min-h-svh bg-cream text-espresso">
      {isLoading ? (
        <div className="grid min-h-svh place-items-center p-6 text-sm text-muted-foreground">
          Memuat…
        </div>
      ) : !user ? (
        <LoginScreen />
      ) : (
        <>
          <header className="border-b border-line bg-paper">
            <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3">
              <span className="font-display text-lg font-semibold">{APP_NAME}</span>
              <div className="flex items-center gap-3">
                <span className="hidden text-sm text-muted-foreground sm:inline">
                  {user.name ?? user.email}
                </span>
                <LogoutButton />
              </div>
            </div>
          </header>
          <Outlet />
        </>
      )}
    </div>
  )
}

function LogoutButton() {
  const logout = useLogout()
  return (
    <button
      type="button"
      onClick={() => logout.mutate()}
      disabled={logout.isPending}
      className="h-12 rounded-lg border border-line px-4 text-sm font-medium text-espresso transition-colors hover:bg-sand disabled:opacity-50"
    >
      Keluar
    </button>
  )
}

function LoginScreen() {
  return (
    <main className="grid min-h-svh place-items-center p-6">
      <div className="w-full max-w-sm rounded-card border border-line bg-paper p-8 text-center shadow-card">
        <h1 className="font-display text-4xl font-semibold tracking-tight">{APP_NAME}</h1>
        <p className="mt-2 text-sm text-muted-foreground">V60 Manual Brew Journal</p>
        <p className="mt-6 text-sm text-espresso-700">
          Masuk untuk menyimpan resep, inventori kopi, dan catatan seduhanmu.
        </p>
        <div className="mt-6 flex justify-center">
          <GoogleSignInButton />
        </div>
      </div>
    </main>
  )
}
