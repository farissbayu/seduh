import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { fetchMe, loginGoogle, logout } from '../api'

export const sessionKey = ['auth', 'me'] as const

export function useSession() {
  const query = useQuery({
    queryKey: sessionKey,
    queryFn: fetchMe,
    staleTime: Infinity,
  })
  return { user: query.data ?? null, isLoading: query.isLoading }
}

export function useLogin() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: loginGoogle,
    onSuccess: (user) => {
      queryClient.setQueryData(sessionKey, user)
    },
  })
}

export function useLogout() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: logout,
    onSuccess: () => {
      queryClient.setQueryData(sessionKey, null)
      queryClient.clear()
    },
  })
}
