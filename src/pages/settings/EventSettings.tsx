import { useState } from 'react'
import type { EventInput } from '../../../shared/eventConfig.ts'
import { validateEventConfig } from '../../../shared/eventConfig.ts'
import { api, ApiError, type CandidateRow, type EventWithRole } from '../../api.ts'
import { useSession } from '../../auth.tsx'
import { BasicInfo } from './BasicInfo.tsx'
import { FormBuilder } from './FormBuilder.tsx'
import { StagesEditor } from './StagesEditor.tsx'
import { TransitionsEditor } from './TransitionsEditor.tsx'

interface Props {
  event: EventWithRole
  candidates: CandidateRow[]
  onSaved: () => Promise<void>
}

function toInput(e: EventWithRole): EventInput {
  const { id: _id, createdAt: _c, role: _r, candidateCount: _n, ...rest } = e
  return rest
}

export type Patch = (next: Partial<EventInput>) => void

export function EventSettings({ event, candidates, onSaved }: Props) {
  const { refresh } = useSession()
  const [draft, setDraft] = useState<EventInput>(() => toInput(event))
  const [errors, setErrors] = useState<string[]>([])
  const [saved, setSaved] = useState(false)
  const patch: Patch = (next) => {
    setDraft((d) => ({ ...d, ...next }))
    setSaved(false)
  }
  const occupied = new Set(candidates.map((c) => c.stageId))

  async function save() {
    const problems = validateEventConfig(draft)
    setErrors(problems)
    if (problems.length > 0) return
    try {
      await api.saveEvent(event.id, draft)
      setSaved(true)
      await Promise.all([onSaved(), refresh()])
    } catch (err) {
      const details = err instanceof ApiError && Array.isArray(err.details) && typeof err.details[0] === 'string' ? (err.details as string[]) : null
      setErrors(details ?? [err instanceof Error ? err.message : '儲存失敗'])
    }
  }

  return (
    <div className="settings">
      <BasicInfo draft={draft} patch={patch} />
      <StagesEditor draft={draft} patch={patch} occupied={occupied} />
      <TransitionsEditor draft={draft} patch={patch} />
      <FormBuilder draft={draft} patch={patch} />
      <div className="save-bar">
        {errors.length > 0 && (
          <ul className="error" role="alert">{errors.map((e) => <li key={e}>{e}</li>)}</ul>
        )}
        {saved && <span className="notice">設定已儲存</span>}
        <button className="btn primary" onClick={save}>儲存設定</button>
      </div>
    </div>
  )
}
