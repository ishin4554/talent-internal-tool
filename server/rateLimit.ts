import type { MiddlewareHandler } from 'hono'
import { fail } from './http.ts'

interface Options {
  limit: number
  windowMs: number
  now?: () => number
}

/** Fixed-window in-memory limiter; good enough for a single-process internal tool. */
export function createRateLimiter({ limit, windowMs, now = Date.now }: Options) {
  const windows = new Map<string, { start: number; count: number }>()
  return {
    hit(key: string): boolean {
      const t = now()
      const w = windows.get(key)
      if (!w || t - w.start > windowMs) {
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
    const key = env?.incoming?.socket?.remoteAddress ?? c.req.header('x-forwarded-for') ?? 'local'
    if (!limiter.hit(key)) return fail(c, 429, '操作太頻繁，請稍後再試')
    await next()
  }
}
