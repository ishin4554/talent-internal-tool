import { useEffect, useMemo, useState } from 'react'
import { useBlocker } from 'react-router-dom'
import type { ConfigIssue, EventInput } from '../../../shared/eventConfig.ts'
import { eventConfigIssues } from '../../../shared/eventConfig.ts'
import { api, ApiError, type CandidateRow, type EventWithRole } from '../../api.ts'
import { useSession } from '../../auth.tsx'
import { ConfirmDialog } from '../../components/ConfirmDialog.tsx'
import { DuplicateEventButton } from '../../components/DuplicateEventButton.tsx'
import { isDraftDirty } from '../../settingsDraft.ts'
import { BasicInfo } from './BasicInfo.tsx'
import { FormBuilder } from './FormBuilder.tsx'
import { lockedKeys } from './form/formOps.ts'
import { issueIndex } from './issues.ts'
import { RolesEditor } from './roles/RolesEditor.tsx'
import { WorkflowEditor } from './workflow/WorkflowEditor.tsx'

interface Props {
  event: EventWithRole
  candidates: CandidateRow[]
  onSaved: () => Promise<void>
}

function toInput(e: EventWithRole): EventInput {
  const { id: _id, createdAt: _c, role: _r, candidateCount: _n, revokedInterviewerIds: _rv, ...rest } = e
  return rest
}

export type Patch = (next: Partial<EventInput>) => void

/** Brings the first marked field into view after a failed save. */
function revealFirstError() {
  const el = document.querySelector<HTMLElement>('.settings [aria-invalid="true"], .settings .has-error')
  if (!el) return
  el.scrollIntoView({ block: 'center' })
  el.focus({ preventScroll: true })
}

export function EventSettings({ event, candidates, onSaved }: Props) {
  const { user, refresh } = useSession()
  const [baseline, setBaseline] = useState<EventInput>(() => toInput(event))
  const [draft, setDraft] = useState<EventInput>(baseline)
  const [attempted, setAttempted] = useState(false)
  const [serverErrors, setServerErrors] = useState<string[]>([])
  const [saved, setSaved] = useState(false)
  const [revealTick, setRevealTick] = useState(0)
  const dirty = isDraftDirty(draft, baseline)
  // After the first failed save, problems update live so a fixed field clears its mark right away.
  const issues: ConfigIssue[] = useMemo(() => (attempted ? eventConfigIssues(draft) : []), [attempted, draft])
  const marks = useMemo(() => issueIndex(issues), [issues])
  const hasApplicants = candidates.length > 0 || (event.candidateCount ?? 0) > 0
  const frozenKeys = useMemo(() => lockedKeys(hasApplicants, baseline.formFields), [hasApplicants, baseline])

  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname)

  useEffect(() => {
    if (!dirty) return
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [dirty])

  useEffect(() => {
    if (revealTick > 0) revealFirstError()
  }, [revealTick])

  const patch: Patch = (next) => {
    setDraft((d) => ({ ...d, ...next }))
    setSaved(false)
    setServerErrors([])
  }
  const byRole = candidates.reduce((m, c) => (c.roleId ? new Map(m).set(c.roleId, (m.get(c.roleId) ?? 0) + 1) : m), new Map<string, number>())
  const counts = candidates.reduce((m, c) => new Map(m).set(c.stageId, (m.get(c.stageId) ?? 0) + 1), new Map<string, number>())

  async function save() {
    setAttempted(true)
    if (eventConfigIssues(draft).length > 0) {
      setRevealTick((n) => n + 1)
      return
    }
    try {
      await api.saveEvent(event.id, draft)
      setBaseline(draft)
      setSaved(true)
      await Promise.all([onSaved(), refresh()])
    } catch (err) {
      const details = err instanceof ApiError && Array.isArray(err.details) && typeof err.details[0] === 'string' ? (err.details as string[]) : null
      setServerErrors(details ?? [err instanceof Error ? err.message : '儲存失敗'])
    }
  }

  const messages = [...issues.map((i) => i.message), ...serverErrors]

  return (
    <div className="settings">
      {user.isAdmin && (
        <div className="settings-toolbar">
          <span className="muted">想用同樣的設定開新的招募？</span>
          <DuplicateEventButton
            eventId={event.id}
            title={event.title}
            note={dirty ? '目前還沒儲存的修改不會被複製；複製完離開這頁時會再問你要不要放棄這些修改。' : undefined}
          />
        </div>
      )}
      <BasicInfo draft={draft} patch={patch} errors={marks.fields} />
      <RolesEditor eventId={event.id} draft={draft} patch={patch} applicants={byRole} hasError={marks.roles} />
      <WorkflowEditor draft={draft} patch={patch} counts={counts} errorStages={marks.stages} errorTransitions={marks.transitions} applyEmailsError={marks.applyEmails} />
      <FormBuilder draft={draft} patch={patch} errorRows={marks.formFields} lockedKeys={frozenKeys} />
      <div className="save-bar">
        {messages.length > 0 && (
          <ul className="error" role="alert">{messages.map((m, i) => <li key={`${i}-${m}`}>{m}</li>)}</ul>
        )}
        {dirty && messages.length === 0 && <span className="dirty-note">有未儲存的修改</span>}
        {saved && !dirty && <span className="notice">設定已儲存</span>}
        <button className="btn primary" onClick={save}>儲存設定</button>
      </div>
      {blocker.state === 'blocked' && (
        <ConfirmDialog
          message="有未儲存的修改，離開後這些修改會消失。"
          confirmLabel="放棄修改並離開"
          cancelLabel="留下來繼續編輯"
          danger
          onConfirm={() => blocker.proceed()}
          onCancel={() => blocker.reset()}
        />
      )}
    </div>
  )
}
