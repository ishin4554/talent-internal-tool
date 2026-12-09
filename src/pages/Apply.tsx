import { type FormEvent, useState } from 'react'
import { useParams } from 'react-router-dom'
import type { FormField } from '../../shared/types.ts'
import { api, ApiError } from '../api.ts'
import { useAsync } from '../useAsync.ts'

type Values = Record<string, string | boolean>

export function ApplyPage() {
  const { eventId = '' } = useParams()
  const { data: event, error } = useAsync(() => api.publicEvent(eventId), [eventId])
  const [values, setValues] = useState<Values>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  function update(key: string, v: string | boolean) {
    setValues({ ...values, [key]: v })
    if (errors[key]) setErrors(Object.fromEntries(Object.entries(errors).filter(([k]) => k !== key)))
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    try {
      await api.apply(eventId, values)
      setDone(true)
    } catch (err) {
      const details = err instanceof ApiError && err.details && typeof err.details === 'object' && !Array.isArray(err.details)
      setErrors(details ? ((err as ApiError).details as Record<string, string>) : {})
      setFormError(err instanceof Error ? err.message : '送出失敗')
    }
  }

  if (error) return <div className="apply"><p className="empty">{error}</p></div>
  if (!event) return null
  if (done) {
    return (
      <div className="apply">
        <h1>{event.title}</h1>
        <p className="notice">報名已送出。後續通知會寄到你填的 Email。</p>
      </div>
    )
  }

  return (
    <div className="apply">
      <h1>{event.title}</h1>
      <p className="apply-role">招募 {event.targetRole}，名額 {event.headcount} 人</p>
      {event.jd && <div className="jd">{event.jd}</div>}
      <form onSubmit={submit} noValidate>
        {event.formFields.map((f) => (
          <FieldInput key={f.key} field={f} value={values[f.key]} error={errors[f.key]} onChange={(v) => update(f.key, v)} />
        ))}
        {formError && <p className="error" role="alert">{formError}</p>}
        <button className="btn primary" type="submit">送出報名</button>
      </form>
    </div>
  )
}

function FieldInput({ field: f, value, error, onChange }: { field: FormField; value: string | boolean | undefined; error?: string; onChange: (v: string | boolean) => void }) {
  const label = <span>{f.label}{f.required && <span className="req" aria-label="必填">＊</span>}</span>
  if (f.type === 'checkbox') {
    return (
      <label className="field check">
        <input type="checkbox" checked={value === true} onChange={(e) => onChange(e.target.checked)} />
        {label}
        {error && <em className="field-error">{error}</em>}
      </label>
    )
  }
  const common = { value: typeof value === 'string' ? value : '', onChange: (e: { target: { value: string } }) => onChange(e.target.value), 'aria-invalid': Boolean(error) }
  return (
    <label className="field">
      {label}
      {f.type === 'textarea' ? (
        <textarea rows={5} {...common} />
      ) : f.type === 'select' ? (
        <select {...common}>
          <option value="">請選擇</option>
          {f.options?.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      ) : (
        <input type={f.type === 'number' ? 'number' : f.type === 'email' ? 'email' : f.type === 'url' ? 'url' : 'text'} {...common} />
      )}
      {error && <em className="field-error">{error}</em>}
    </label>
  )
}
