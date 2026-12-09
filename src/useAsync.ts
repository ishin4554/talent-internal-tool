import { useCallback, useEffect, useRef, useState } from 'react'

/** Load data on mount / when deps change; exposes reload for after mutations. Stale responses are dropped. */
export function useAsync<T>(load: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const latest = useRef(0)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(load, deps)

  const reload = useCallback(async () => {
    const ticket = ++latest.current
    setLoading(true)
    try {
      const value = await run()
      if (ticket === latest.current) {
        setData(value)
        setError(null)
      }
    } catch (err) {
      if (ticket === latest.current) setError(err instanceof Error ? err.message : '載入失敗')
    } finally {
      if (ticket === latest.current) setLoading(false)
    }
  }, [run])

  useEffect(() => {
    setData(null)
    void reload()
  }, [reload])

  return { data, error, loading, reload, setData }
}
