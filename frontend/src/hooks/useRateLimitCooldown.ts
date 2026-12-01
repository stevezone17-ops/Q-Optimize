import { useState, useEffect, useCallback } from 'react'
import { ApiError } from '../services/api'

export function useRateLimitCooldown() {
  const [cooldownSeconds, setCooldownSeconds] = useState<number>(0)
  const [isRateLimited, setIsRateLimited] = useState<boolean>(false)

  useEffect(() => {
    if (cooldownSeconds <= 0) {
      setIsRateLimited(false)
      return
    }
    const timer = setInterval(() => {
      setCooldownSeconds((prev) => (prev <= 1 ? 0 : prev - 1))
    }, 1000)
    return () => clearInterval(timer)
  }, [cooldownSeconds])

  const processError = useCallback((err: unknown, fallbackMessage: string): string => {
    if (err instanceof ApiError && err.status === 429) {
      const waitSec = err.retryAfterSeconds ?? 30
      setCooldownSeconds(waitSec)
      setIsRateLimited(true)
      return `Rate limit reached for this operation. Please wait ${waitSec}s before retrying.`
    }
    setIsRateLimited(false)
    return (err as Error)?.message || fallbackMessage
  }, [])

  const clearRateLimit = useCallback(() => {
    setCooldownSeconds(0)
    setIsRateLimited(false)
  }, [])

  return {
    cooldownSeconds,
    isRateLimited,
    isCoolingDown: cooldownSeconds > 0,
    processError,
    clearRateLimit,
  }
}
