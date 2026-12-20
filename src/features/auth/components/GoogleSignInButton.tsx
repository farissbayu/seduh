import { useEffect, useRef, useState } from 'react'
import { useLogin } from '../hooks/useSession'

type GoogleCredentialResponse = { credential: string }

type GoogleIdentity = {
  accounts: {
    id: {
      initialize: (config: {
        client_id: string
        callback: (res: GoogleCredentialResponse) => void
      }) => void
      renderButton: (el: HTMLElement, options: Record<string, string>) => void
    }
  }
}

declare global {
  interface Window {
    google?: GoogleIdentity
  }
}

const GIS_SRC = 'https://accounts.google.com/gsi/client'
let gisPromise: Promise<void> | null = null

function loadGis(): Promise<void> {
  if (window.google?.accounts?.id) return Promise.resolve()
  if (!gisPromise) {
    gisPromise = new Promise<void>((resolve, reject) => {
      const script = document.createElement('script')
      script.src = GIS_SRC
      script.async = true
      script.defer = true
      script.onload = () => resolve()
      script.onerror = () => {
        gisPromise = null
        reject(new Error('Gagal memuat Google Sign-In'))
      }
      document.head.appendChild(script)
    })
  }
  return gisPromise
}

export function GoogleSignInButton() {
  const buttonRef = useRef<HTMLDivElement>(null)
  const login = useLogin()
  const [loadError, setLoadError] = useState<string | null>(null)
  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID

  const { mutate } = login
  useEffect(() => {
    if (!clientId) return
    let cancelled = false
    loadGis()
      .then(() => {
        if (cancelled || !window.google || !buttonRef.current) return
        window.google.accounts.id.initialize({
          client_id: clientId,
          callback: (res) => mutate(res.credential),
        })
        window.google.accounts.id.renderButton(buttonRef.current, {
          theme: 'outline',
          size: 'large',
          text: 'signin_with',
          shape: 'pill',
        })
      })
      .catch((err: unknown) => {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : 'Gagal memuat Google Sign-In')
      })
    return () => {
      cancelled = true
    }
  }, [clientId, mutate])

  const error = !clientId
    ? 'VITE_GOOGLE_CLIENT_ID belum diisi di .env.local'
    : (loadError ?? (login.isError ? login.error.message : null))

  return (
    <div className="flex flex-col items-center gap-3">
      <div ref={buttonRef} className="min-h-12" />
      {login.isPending && <p className="text-sm text-muted-foreground">Memproses login…</p>}
      {error && (
        <p role="alert" className="max-w-xs text-center text-sm text-brick">
          {error}
        </p>
      )}
    </div>
  )
}
