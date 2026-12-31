import { type FormEvent, useState } from 'react'
import { useParams } from 'react-router-dom'
import { api, ApiError } from '../api.ts'
import { useAsync } from '../useAsync.ts'
import { FieldInput, type FieldValue } from '../components/FieldInput.tsx'
import { RichText } from '../components/RichText.tsx'

type Values = Record<string, FieldValue>

export function ApplyPage() {
  const { eventId = '' } = useParams()
  const { data: event, error } = useAsync(() => api.publicEvent(eventId), [eventId])
  const [values, setValues] = useState<Values>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  function update(key: string, v: FieldValue) {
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
      {event.jd && <RichText className="jd" text={event.jd} />}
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
