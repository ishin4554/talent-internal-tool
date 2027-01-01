const split = (id: string) => [id.slice(0, 10), id.slice(11)] as const

/** Slot ids inside the rectangle spanned by two cells of the day × time grid (When2meet-style drag). */
export function rectangle(days: string[], times: string[], from: string, to: string): string[] {
  const [d1, t1] = split(from)
  const [d2, t2] = split(to)
  const [da, db] = [days.indexOf(d1), days.indexOf(d2)].sort((a, b) => a - b)
  const [ta, tb] = [times.indexOf(t1), times.indexOf(t2)].sort((a, b) => a - b)
  if (da < 0 || ta < 0) return []
  return days.slice(da, db + 1).flatMap((d) => times.slice(ta, tb + 1).map((t) => `${d}T${t}`))
}

/** Selection after dragging from `anchor` to `current`: starting on a picked slot removes, otherwise adds. */
export function dragResult(days: string[], times: string[], value: string[], anchor: string, current: string): string[] {
  const area = rectangle(days, times, anchor, current)
  const adding = !value.includes(anchor)
  const next = adding ? new Set([...value, ...area]) : new Set(value.filter((id) => !area.includes(id)))
  return [...next].sort()
}
