/** Centralized API request service with error handling, timeout, and GET deduplication */

const DEFAULT_API_BASE_URL =
  (import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000/api/v1').replace(/\/+$/, '')

const API_URL_STORAGE_KEY = 'q_optimize_api_base_url'

export function getApiBaseUrl(): string {
  if (typeof window !== 'undefined') {
    const stored = localStorage.getItem(API_URL_STORAGE_KEY)
    if (stored && stored.trim()) {
      return stored.trim().replace(/\/+$/, '')
    }
  }
  return DEFAULT_API_BASE_URL
}

export function setApiBaseUrl(url: string): string {
  const normalized = (url || DEFAULT_API_BASE_URL).trim().replace(/\/+$/, '')
  if (typeof window !== 'undefined') {
    if (normalized === DEFAULT_API_BASE_URL) {
      localStorage.removeItem(API_URL_STORAGE_KEY)
    } else {
      localStorage.setItem(API_URL_STORAGE_KEY, normalized)
    }
  }
  return normalized
}

export function resetApiBaseUrl(): string {
  if (typeof window !== 'undefined') {
    localStorage.removeItem(API_URL_STORAGE_KEY)
  }
  return DEFAULT_API_BASE_URL
}

export const API_BASE_URL = DEFAULT_API_BASE_URL

const DEFAULT_TIMEOUT_MS = 15000
const inFlightGets = new Map<string, Promise<unknown>>()

export interface ApiRequestOptions extends RequestInit {
  timeoutMs?: number
}

export class ApiError extends Error {
  status: number
  data?: unknown
  retryAfterSeconds?: number

  constructor(message: string, status: number, data?: unknown, retryAfterSeconds?: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.data = data
    this.retryAfterSeconds = retryAfterSeconds
  }

  get isRateLimited(): boolean {
    return this.status === 429
  }
}

function formatErrorDetail(errorBody: unknown, fallback: string): string {
  if (!errorBody || typeof errorBody !== 'object') {
    return typeof errorBody === 'string' && errorBody.trim() ? errorBody : fallback
  }
  const detail = (errorBody as { detail?: unknown }).detail
  if (typeof detail === 'string' && detail.trim()) {
    return detail
  }
  if (Array.isArray(detail) && detail.length > 0) {
    return detail
      .map((item) => {
        if (item && typeof item === 'object' && 'msg' in item) {
          const loc = Array.isArray((item as { loc?: unknown[] }).loc)
            ? (item as { loc: unknown[] }).loc.join('.')
            : ''
          return loc ? `${loc}: ${(item as { msg: string }).msg}` : String((item as { msg: string }).msg)
        }
        return String(item)
      })
      .join('; ')
  }
  return fallback
}

export async function request<T>(endpoint: string, options: ApiRequestOptions = {}): Promise<T> {
  const baseUrl = getApiBaseUrl()
  const normalizedEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`
  const url = endpoint.startsWith('http') ? endpoint : `${baseUrl}${normalizedEndpoint}`
  const method = (options.method || 'GET').toUpperCase()

  // Deduplicate concurrent identical GET requests without external signal
  if (method === 'GET' && !options.signal && inFlightGets.has(url)) {
    return inFlightGets.get(url) as Promise<T>
  }

  const execute = async (): Promise<T> => {
    const controller = new AbortController()
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs)

    const externalSignal = options.signal
    const onExternalAbort = () => controller.abort()
    if (externalSignal) {
      if (externalSignal.aborted) {
        controller.abort()
      } else {
        externalSignal.addEventListener('abort', onExternalAbort, { once: true })
      }
    }

    const token = typeof window !== 'undefined' ? localStorage.getItem('q_optimize_access_token') : null

    const headers: HeadersInit = {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    }

    try {
      const { timeoutMs: _t, signal: _s, ...fetchOptions } = options
      const response = await fetch(url, {
        ...fetchOptions,
        headers,
        signal: controller.signal,
      })

      clearTimeout(timeoutId)

      if (!response.ok) {
        let errorBody: unknown = null
        try {
          errorBody = await response.json()
        } catch {
          try {
            errorBody = await response.text()
          } catch {
            errorBody = null
          }
        }

        const retryAfterHeader = response.headers?.get?.('Retry-After')
        const parsedRetry = retryAfterHeader ? parseInt(retryAfterHeader, 10) : NaN
        const retryAfterSeconds = Number.isFinite(parsedRetry) && parsedRetry > 0 ? parsedRetry : undefined

        const detail = formatErrorDetail(errorBody, response.statusText || `HTTP ${response.status}`)
        throw new ApiError(detail, response.status, errorBody, retryAfterSeconds)
      }

      if (response.status === 204) {
        return undefined as T
      }

      return (await response.json()) as T
    } catch (err: unknown) {
      clearTimeout(timeoutId)
      if (err instanceof ApiError) {
        throw err
      }
      if ((err as Error).name === 'AbortError') {
        if (externalSignal?.aborted) {
          throw err
        }
        throw new ApiError(`Request timed out after ${Math.round(timeoutMs / 1000)} seconds.`, 408)
      }
      const rawMsg = (err as Error).message || 'Unable to connect to backend service.'
      const friendlyMsg =
        rawMsg === 'Failed to fetch'
          ? `Unable to reach backend at ${baseUrl}. Verify the FastAPI server is running.`
          : rawMsg
      throw new ApiError(friendlyMsg, 0)
    } finally {
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort)
      }
    }
  }

  if (method === 'GET' && !options.signal) {
    const promise = execute().finally(() => {
      inFlightGets.delete(url)
    })
    inFlightGets.set(url, promise)
    return promise
  }

  return execute()
}
