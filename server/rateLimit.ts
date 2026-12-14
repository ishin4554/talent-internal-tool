import type { Context, MiddlewareHandler } from 'hono'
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

export type ClientIp = (c: Context) => string | undefined

/** Node server: only the socket peer is trusted; X-Forwarded-For is client-controlled unless a proxy is configured. */
export const socketPeer: ClientIp = (c) => (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)?.incoming?.socket?.remoteAddress

/** In-memory, so per instance: on serverless this is a soft brake; the per-email caps in the DB are the real bound. */
export function rateLimit(opts: Options & { clientIp?: ClientIp }): MiddlewareHandler {
  const limiter = createRateLimiter(opts)
  const clientIp = opts.clientIp ?? socketPeer
  return async (c, next) => {
    const key = clientIp(c) ?? 'unknown'
    if (!limiter.hit(key)) return fail(c, 429, '操作太頻繁，請稍後再試')
    await next()
  }
}
