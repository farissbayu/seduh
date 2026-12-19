import { createFileRoute } from '@tanstack/react-router'
import { APP_NAME } from '@shared'

export const Route = createFileRoute('/')({
  component: Home,
})

function Home() {
  return (
    <main className="grid min-h-svh place-items-center bg-cream p-6 text-espresso">
      <div className="rounded-card border border-line bg-paper p-8 shadow-card">
        <h1 className="font-display text-4xl font-semibold tracking-tight">{APP_NAME}</h1>
        <p className="mt-2 text-sm text-muted-foreground">V60 Manual Brew Journal</p>
      </div>
    </main>
  )
}
