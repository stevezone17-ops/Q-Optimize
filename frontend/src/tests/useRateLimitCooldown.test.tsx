import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useRateLimitCooldown } from '../hooks/useRateLimitCooldown'
import { ApiError } from '../services/api'

describe('useRateLimitCooldown', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('activates countdown on HTTP 429 and clears automatically', () => {
    const { result } = renderHook(() => useRateLimitCooldown())

    act(() => {
      const msg = result.current.processError(
        new ApiError('Rate limit exceeded', 429, null, 3),
        'Fallback'
      )
      expect(msg).toContain('3s')
    })

    expect(result.current.isRateLimited).toBe(true)
    expect(result.current.isCoolingDown).toBe(true)
    expect(result.current.cooldownSeconds).toBe(3)

    act(() => {
      vi.advanceTimersByTime(1000)
    })
    expect(result.current.cooldownSeconds).toBe(2)

    act(() => {
      vi.advanceTimersByTime(2000)
    })
    expect(result.current.cooldownSeconds).toBe(0)
    expect(result.current.isCoolingDown).toBe(false)
  })

  it('treats non-429 errors without activating rate-limit cooldown', () => {
    const { result } = renderHook(() => useRateLimitCooldown())

    act(() => {
      const msg = result.current.processError(new Error('Network down'), 'Fallback')
      expect(msg).toBe('Network down')
    })

    expect(result.current.isRateLimited).toBe(false)
    expect(result.current.isCoolingDown).toBe(false)
  })
})
