import { Outlet, createRootRoute } from '@tanstack/react-router'

export const Route = createRootRoute({
  component: () => (
    <div className="min-h-svh bg-cream text-espresso">
      <Outlet />
    </div>
  ),
})
