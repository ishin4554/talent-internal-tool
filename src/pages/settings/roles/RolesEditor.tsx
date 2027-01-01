import { uid } from '../../../../shared/defaults.ts'
import type { EventInput } from '../../../../shared/eventConfig.ts'
import { rolesOf, syncRoleField } from '../../../../shared/roles.ts'
import type { RecruitRole } from '../../../../shared/types.ts'
import { api, type StaffUser } from '../../../api.ts'
import { useAsync } from '../../../useAsync.ts'
import type { Patch } from '../EventSettings.tsx'

interface Props {
  eventId: string
  draft: EventInput
  patch: Patch
  /** role id → number of applicants who picked it (such a role cannot be removed) */
  applicants: ReadonlyMap<string, number>
  hasError?: boolean
}

const replaceAt = <T,>(list: T[], i: number, item: T) => list.map((x, j) => (j === i ? item : x))

/** Roles this event recruits for and who interviews each (MIN-95). The 報名角色 question follows the roles. */
export function RolesEditor({ eventId, draft, patch, applicants, hasError = false }: Props) {
  const staffQ = useAsync(() => api.staff(eventId), [eventId])
  const staff = staffQ.data ?? []
  const roles = rolesOf(draft)
  const setRoles = (next: RecruitRole[]) => {
    const synced = syncRoleField({ ...draft, roles: next })
    patch({ roles: next, formFields: synced.formFields })
  }
  const timeQuestions = draft.formFields.filter((f) => f.type === 'availability')

  return (
    <section className={`settings-sec roles-sec${hasError ? ' has-error' : ''}`} aria-labelledby="roles-title">
      <h2 id="roles-title">招募角色</h2>
      <p className="muted small">
        同一個角色的報名者一起面試，由這個角色的面試官打分。設定角色後，報名表會自動出現必填的「報名角色」單選題；沒有設定角色時一切照舊。
      </p>
      {roles.length > 0 && (
        <ol className="role-list">
          {roles.map((r, i) => (
            <RoleRow
              key={r.id}
              role={r}
              staff={staff}
              applicants={applicants.get(r.id) ?? 0}
              onChange={(next) => setRoles(replaceAt(roles, i, next))}
              onRemove={() => setRoles(roles.filter((_, j) => j !== i))}
            />
          ))}
        </ol>
      )}
      <button type="button" className="btn" onClick={() => setRoles([...roles, { id: uid('role'), name: `角色 ${roles.length + 1}`, interviewerIds: [] }])}>
        新增角色
      </button>
      {roles.length > 0 && <ScheduleQuestion draft={draft} patch={patch} questions={timeQuestions.map((f) => ({ key: f.key, label: f.label }))} />}
      {staffQ.error && <p className="error small">無法載入使用者名單：{staffQ.error}</p>}
    </section>
  )
}

function ScheduleQuestion({ draft, patch, questions }: { draft: EventInput; patch: Patch; questions: { key: string; label: string }[] }) {
  if (questions.length === 0) {
    return <p className="muted small role-note">報名表還沒有「可面試時段」題。要依角色排面試時間，請在下面的報名表新增一題。</p>
  }
  if (questions.length === 1) {
    return <p className="muted small role-note">面試時間會依報名表的「{questions[0].label}」彙整。</p>
  }
  return (
    <label className="field role-schedule-field">
      <span>排面試時間用的題目</span>
      <select value={draft.scheduleFieldKey ?? ''} onChange={(e) => patch({ scheduleFieldKey: e.target.value || undefined })}>
        <option value="">請選擇</option>
        {questions.map((q) => <option key={q.key} value={q.key}>{q.label}</option>)}
      </select>
    </label>
  )
}

interface RowProps {
  role: RecruitRole
  staff: StaffUser[]
  applicants: number
  onChange: (next: RecruitRole) => void
  onRemove: () => void
}

function RoleRow({ role, staff, applicants, onChange, onRemove }: RowProps) {
  const byId = new Map(staff.map((u) => [u.id, u]))
  const chosen = role.interviewerIds.map((id) => byId.get(id) ?? { id, name: '（已刪除的使用者）', email: '', role: null })
  const available = staff.filter((u) => !role.interviewerIds.includes(u.id))
  const revoked = available.filter((u) => u.revoked)
  const newcomers = chosen.filter((u) => u.email && u.role === null)
  return (
    <li className="role-row">
      <div className="role-head">
        <input aria-label="角色名稱" className="role-name" value={role.name} maxLength={40} onChange={(e) => onChange({ ...role, name: e.target.value })} />
        <span className="muted small">{applicants > 0 ? `${applicants} 人報名` : '還沒有人報名'}</span>
        <button
          type="button"
          className="link-btn danger"
          disabled={applicants > 0}
          title={applicants > 0 ? '已經有人報名這個角色，不能刪除' : undefined}
          onClick={onRemove}
        >
          刪除角色
        </button>
      </div>
      <div className="role-interviewers" role="group" aria-label={`${role.name || '角色'}的面試官`}>
        <span className="muted small">面試官</span>
        {chosen.length === 0 && <span className="muted small">還沒指定</span>}
        {chosen.map((u) => (
          <span key={u.id} className="chip">
            {u.name}
            <button type="button" aria-label={`移除面試官 ${u.name}`} onClick={() => onChange({ ...role, interviewerIds: role.interviewerIds.filter((x) => x !== u.id) })}>×</button>
          </span>
        ))}
        <select
          aria-label={`指定${role.name || '角色'}的面試官`}
          value=""
          onChange={(e) => e.target.value && onChange({ ...role, interviewerIds: [...role.interviewerIds, e.target.value] })}
        >
          <option value="">＋ 指定面試官</option>
          {available.map((u) => (
            <option key={u.id} value={u.id} disabled={u.revoked}>{u.name}（{u.email}）{u.revoked ? '　管理員已移除權限' : ''}</option>
          ))}
        </select>
      </div>
      {revoked.length > 0 && <p className="muted small role-note">{revoked.map((u) => u.name).join('、')} 的權限被管理員移除了，要先請管理員重新開權限才能指定。</p>}
      {newcomers.length > 0 && (
        <p className="muted small role-note">
          {newcomers.map((u) => u.name).join('、')} 目前沒有這場招募的權限，儲存後會自動成為「打分者」：看得到這個角色的報名者、可以打分，但不能改設定。
        </p>
      )}
    </li>
  )
}
