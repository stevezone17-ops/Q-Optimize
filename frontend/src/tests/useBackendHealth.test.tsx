import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useBackendHealth } from '../hooks/useBackendHealth'
import { healthService } from '../services/healthService'
import { ApiError } from '../services/api'

vi.mock('../services/healthService', () => ({
  healthService: {
    getHealth: vi.fn(),
  },
}))

describe('useBackendHealth', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('sets status to online and polls once every 30 seconds without loops', async () => {
    vi.mocked(healthService.getHealth).mockResolvedValue({
      status: 'healthy',
      service: 'Q-Optimize API',
      version: '1.0.0',
      environment: 'development',
      phase: 'Phase 10',
      timestamp: new Date().toISOString(),
      database: { connected: true, engine: 'mongodb' },
      supported_problems: ['max_cut', 'assignment', 'tsp'],
    })

    const { result, unmount } = renderHook(() => useBackendHealth(30000))

    await act(async () => {
      await Promise.resolve()
    })

    expect(result.current.status).toBe('online')
    expect(healthService.getHealth).toHaveBeenCalledTimes(1)

    // Advance 29s -> still 1 call
    await act(async () => {
      vi.advanceTimersByTime(29000)
    })
    expect(healthService.getHealth).toHaveBeenCalledTimes(1)

    // Advance 1s (30s total) -> 2nd call
    await act(async () => {
      vi.advanceTimersByTime(1000)
      await Promise.resolve()
    })
    expect(healthService.getHealth).toHaveBeenCalledTimes(2)

    unmount()
  })

  it('respects Retry-After on HTTP 429 and marks status degraded instead of offline', async () => {
    vi.mocked(healthService.getHealth).mockRejectedValueOnce(
      new ApiError('Rate limit exceeded', 429, null, 47)
    )

    const { result, unmount } = renderHook(() => useBackendHealth(30000))

    await act(async () => {
      await Promise.resolve()
    })

    expect(result.current.status).toBe('degraded')
    expect(result.current.error).toContain('47s')
    expect(healthService.getHealth).toHaveBeenCalledTimes(1)

    // Before 47s elapses, no retry is triggered
    await act(async () => {
      vi.advanceTimersByTime(40000)
    })
    expect(healthService.getHealth).toHaveBeenCalledTimes(1)

    unmount()
  })
})
