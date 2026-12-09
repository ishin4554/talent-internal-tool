import type { MiddlewareHandler } from 'hono'
import { fail } from './http.ts'

interface Options {
  limit: number
  windowMs: number
  now?: () => number
  /** Upper bound on tracked clients; expired windows are evicted first. */
  maxKeys?: number
}

/** Fixed-window in-memory limiter; good enough for a single-process internal tool. */
export function createRateLimiter({ limit, windowMs, now = Date.now, maxKeys = 10_000 }: Options) {
  const windows = new Map<string, { start: number; count: number }>()
  const evict = (t: number) => {
    for (const [k, w] of windows) if (t - w.start > windowMs) windows.delete(k)
    // Still full: drop oldest entries (Map keeps insertion order).
    for (const k of windows.keys()) {
      if (windows.size < maxKeys) break
      windows.delete(k)
    }
  }
  return {
    size: () => windows.size,
    hit(key: string): boolean {
      const t = now()
      const w = windows.get(key)
      if (!w || t - w.start > windowMs) {
        if (!w && windows.size >= maxKeys) evict(t)
        windows.set(key, { start: t, count: 1 })
        return true
      }
      windows.set(key, { ...w, count: w.count + 1 })
      return w.count + 1 <= limit
    },
  }
}

export function rateLimit(opts: Options): MiddlewareHandler {
  const limiter = createRateLimiter(opts)
  return async (c, next) => {
    const env = c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined
    // Only the socket peer is trusted; X-Forwarded-For is client-controlled unless a proxy is configured.
    const key = env?.incoming?.socket?.remoteAddress ?? 'unknown'
    if (!limiter.hit(key)) return fail(c, 429, '操作太頻繁，請稍後再試')
    await next()
  }
}
