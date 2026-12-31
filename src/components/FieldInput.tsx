import { useId } from 'react'
import type { FormField } from '../../shared/types.ts'
import { RichText } from './RichText.tsx'

export type FieldValue = string | boolean | string[]

interface Props {
  field: FormField
  value: FieldValue | undefined
  error?: string
  onChange: (v: FieldValue) => void
}

const INPUT_TYPE: Partial<Record<FormField['type'], string>> = { number: 'number', email: 'email', url: 'url' }

function Label({ f }: { f: FormField }) {
  return <span className="field-label">{f.label}{f.required && <span className="req" aria-label="必填">＊</span>}</span>
}

function Help({ f, id }: { f: FormField; id: string }) {
  return f.description ? <span id={id} className="field-help">{f.description}</span> : null
}

const Err = ({ error, id }: { error?: string; id: string }) => (error ? <em id={id} className="field-error">{error}</em> : null)

/** ids for aria-describedby: help text and error stay out of the accessible name. */
function useDescribedBy(f: FormField, error?: string) {
  const base = useId()
  const help = `${base}-help`
  const err = `${base}-err`
  const describedBy = [f.description ? help : '', error ? err : ''].filter(Boolean).join(' ') || undefined
  return { base, help, err, describedBy }
}

/** Radio buttons or multi-select checkboxes, grouped in a fieldset so screen readers read the question. */
function Choices({ field: f, value, error, onChange }: Props) {
  const ids = useDescribedBy(f, error)
  const multi = f.type === 'checkboxes'
  const picked = Array.isArray(value) ? value : []
  const toggle = (o: string, on: boolean) => onChange(on ? [...picked, o] : picked.filter((x) => x !== o))
  return (
    <fieldset className="field choices" aria-invalid={Boolean(error)} aria-describedby={ids.describedBy}>
      <legend><Label f={f} /></legend>
      <Help f={f} id={ids.help} />
      {f.requireAll && <span className="field-help">每一項都需要勾選</span>}
      {(f.options ?? []).map((o) => (
        <label key={o} className="choice">
          {multi ? (
            <input type="checkbox" checked={picked.includes(o)} onChange={(e) => toggle(o, e.target.checked)} />
          ) : (
            <input type="radio" name={ids.base} checked={value === o} onChange={() => onChange(o)} />
          )}
          <span>{o}</span>
        </label>
      ))}
      <Err error={error} id={ids.err} />
    </fieldset>
  )
}

export function FieldInput(props: Props) {
  const f = props.field
  if (f.type === 'section') {
    return (
      <div className="form-section">
        <h2>{f.label}</h2>
        {f.description && <RichText text={f.description} />}
      </div>
    )
  }
  if (f.type === 'radio' || f.type === 'checkboxes') return <Choices {...props} />
  return <SingleInput {...props} />
}

function SingleInput({ field: f, value, error, onChange }: Props) {
  const ids = useDescribedBy(f, error)
  const a11y = { id: ids.base, 'aria-invalid': Boolean(error), 'aria-describedby': ids.describedBy }
  if (f.type === 'checkbox') {
    return (
      <div className="field">
        <label className="check">
          <input type="checkbox" checked={value === true} onChange={(e) => onChange(e.target.checked)} {...a11y} />
          <Label f={f} />
        </label>
        <Help f={f} id={ids.help} />
        <Err error={error} id={ids.err} />
      </div>
    )
  }
  const common = { ...a11y, value: typeof value === 'string' ? value : '', onChange: (e: { target: { value: string } }) => onChange(e.target.value) }
  return (
    <div className="field">
      <label htmlFor={ids.base}><Label f={f} /></label>
      <Help f={f} id={ids.help} />
      {f.type === 'textarea' ? (
        <textarea rows={5} {...common} />
      ) : f.type === 'select' ? (
        <select {...common}>
          <option value="">請選擇</option>
          {f.options?.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      ) : (
        <input type={INPUT_TYPE[f.type] ?? 'text'} {...common} />
      )}
      <Err error={error} id={ids.err} />
    </div>
  )
}
