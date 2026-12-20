export type ApiErrorStatus = 400 | 401 | 403 | 404 | 409 | 500

export class ApiError extends Error {
  readonly status: ApiErrorStatus
  readonly code: string

  constructor(status: ApiErrorStatus, code: string, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}
