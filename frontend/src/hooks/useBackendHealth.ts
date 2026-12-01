import { useState, useEffect, useCallback, useRef } from 'react'
import { healthService } from '../services/healthService'
import { ApiError } from '../services/api'
import { BackendHealthResponse } from '../types'

export type HealthStatus = 'online' | 'connecting' | 'offline' | 'degraded'

const DEFAULT_POLL_INTERVAL_MS = 30000
const MAX_BACKOFF_MS = 300000 // 5 minutes
const MAX_CONSECUTIVE_FAILURES = 8

export function useBackendHealth(pollIntervalMs: number = DEFAULT_POLL_INTERVAL_MS) {
  const [health, setHealth] = useState<BackendHealthResponse | null>(null)
  const [status, setStatus] = useState<HealthStatus>('connecting')
  const [error, setError] = useState<string | null>(null)
  const [lastChecked, setLastChecked] = useState<Date | null>(null)

  const isMountedRef = useRef(true)
  const statusRef = useRef<HealthStatus>('connecting')
  const inFlightRef = useRef(false)
  const failureCountRef = useRef(0)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const abortControllerRef = useRef<AbortController | null>(null)

  const updateStatus = (next: HealthStatus) => {
    statusRef.current = next
    setStatus(next)
  }

  const clearScheduledPoll = () => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }

  const checkHealth = useCallback(
    async (isManual = false) => {
      if (!isMountedRef.current || inFlightRef.current) return

      clearScheduledPoll()
      inFlightRef.current = true

      if (isManual) {
        failureCountRef.current = 0
        updateStatus('connecting')
      }

      const controller = new AbortController()
      abortControllerRef.current = controller

      let nextDelayMs = pollIntervalMs

      try {
        const data = await healthService.getHealth(controller.signal)
        if (!isMountedRef.current) return

        failureCountRef.current = 0
        setHealth(data)
        updateStatus(data.status === 'degraded' ? 'degraded' : 'online')
        setError(null)
        setLastChecked(new Date())
      } catch (err) {
        if (!isMountedRef.current) return
        if ((err as Error).name === 'AbortError') return

        const apiErr = err instanceof ApiError ? err : null
        setLastChecked(new Date())

        if (apiErr?.status === 429) {
          // Rate-limited: backend is reachable; respect Retry-After and do not mark offline
          const retrySec = apiErr.retryAfterSeconds ?? 30
          nextDelayMs = Math.max(retrySec * 1000, pollIntervalMs)
          updateStatus('degraded')
          setError(`Health check rate-limited. Retrying in ${retrySec}s.`)
        } else {
          failureCountRef.current += 1
          updateStatus('offline')
          setError((err as Error).message || 'Backend unreachable')
          nextDelayMs = Math.min(
            pollIntervalMs * Math.pow(2, failureCountRef.current - 1),
            MAX_BACKOFF_MS
          )
        }
      } finally {
        inFlightRef.current = false
        abortControllerRef.current = null

        if (
          isMountedRef.current &&
          failureCountRef.current < MAX_CONSECUTIVE_FAILURES
        ) {
          timerRef.current = setTimeout(() => {
            void checkHealth(false)
          }, nextDelayMs)
        }
      }
    },
    [pollIntervalMs]
  )

  useEffect(() => {
    isMountedRef.current = true
    void checkHealth(true)

    return () => {
      isMountedRef.current = false
      clearScheduledPoll()
      if (abortControllerRef.current) {
        abortControllerRef.current.abort()
        abortControllerRef.current = null
      }
      inFlightRef.current = false
    }
  }, [checkHealth])

  return {
    health,
    status,
    error,
    lastChecked,
    refetch: () => checkHealth(true),
  }
}
