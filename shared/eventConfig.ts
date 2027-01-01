import { availabilityIssues } from './availability.ts'
import { isPlainEmail } from './mailSafety.ts'
import { hasRoles, ROLE_FIELD_KEY, rolesOf } from './roles.ts'
import { blockedInterviewerVars } from './workflow.ts'
import { type EmailAction, OPTION_TYPES, type RecruitEvent } from './types.ts'

export type EventInput = Omit<RecruitEvent, 'id' | 'createdAt'>


function duplicates(ids: string[]): string[] {
  return ids.filter((id, i) => ids.indexOf(id) !== i)
}

/** Where a config problem lives, so the settings page can mark and scroll to it. */
export type IssueTarget =
  | { kind: 'field'; name: 'title' | 'headcount' }
  | { kind: 'stage'; id: string }
  | { kind: 'formField'; index: number }
  | { kind: 'transition'; id: string }
  | { kind: 'applyEmails' }
  | { kind: 'roles' }

export interface ConfigIssue {
  message: string
  target?: IssueTarget
}

/** Variables of the removed time survey stage (MIN-62); they would silently render empty. */
const REMOVED_VARS = ['availabilityLink', 'availabilityDeadline']
const removedVars = (a: EmailAction) => REMOVED_VARS.filter((v) => new RegExp(`\\{\\{\\s*${v}\\s*\\}\\}`).test(`${a.subject}\n${a.body}`))

/** Config problems with the item each one belongs to; empty array means valid. */
export function eventConfigIssues(e: EventInput): ConfigIssue[] {
  const issues: ConfigIssue[] = []
  const add = (message: string, target?: IssueTarget) => issues.push(target ? { message, target } : { message })
  const stageIds = new Set(e.stages.map((s) => s.id))
  if (!e.title.trim()) add('事件名稱必填', { kind: 'field', name: 'title' })
  if (!Number.isInteger(e.headcount) || e.headcount < 1) add('招募人數需為正整數', { kind: 'field', name: 'headcount' })
  if (e.stages.length === 0) add('至少需要一個狀態')
  const nameIndex = e.formFields.findIndex((f) => f.key === 'name')
  const emailIndex = e.formFields.findIndex((f) => f.key === 'email')
  const nameField = e.formFields[nameIndex]
  const emailField = e.formFields[emailIndex]
  const fieldAt = (i: number): IssueTarget | undefined => (i >= 0 ? { kind: 'formField', index: i } : undefined)
  if (!nameField?.required || nameField.type !== 'text') add('報名表需包含必填的 name（短文字）欄位', fieldAt(nameIndex))
  if (!emailField?.required || emailField.type !== 'email') add('報名表需包含必填的 email（Email）欄位', fieldAt(emailIndex))
  for (const d of duplicates(e.transitions.map((t) => `${t.from}→${t.to}`))) {
    add(`狀態切換重複：${d}`, { kind: 'transition', id: e.transitions.filter((t) => `${t.from}→${t.to}` === d).at(-1)!.id })
  }
  for (const d of duplicates(e.formFields.map((f) => f.key))) add(`欄位 key 重複：${d}`, fieldAt(e.formFields.map((f) => f.key).lastIndexOf(d)))
  for (const d of duplicates(e.stages.map((s) => s.id))) add(`狀態 id 重複：${d}`)
  e.formFields.forEach((f, i) => {
    if (f.type === 'availability') for (const message of availabilityIssues(f.label, f.availability)) add(message, fieldAt(i))
    // The role question's options are the role names, checked (with a clearer message) under roles below.
    if (!OPTION_TYPES.includes(f.type) || f.key === ROLE_FIELD_KEY) return
    const options = f.options ?? []
    if (options.length === 0) add(`「${f.label}」需至少一個選項`, fieldAt(i))
    if (options.some((o) => !o.trim())) add(`「${f.label}」有空白選項`, fieldAt(i))
    for (const d of new Set(duplicates(options.map((o) => o.trim()).filter(Boolean)))) add(`「${f.label}」選項重複：${d}`, fieldAt(i))
  })
  for (const s of e.stages) {
    if (!s.name.trim()) add('狀態名稱不可空白', { kind: 'stage', id: s.id })
    for (const c of s.criteria) {
      if (!c.label.trim() || !Number.isInteger(c.max) || c.max < 1) add(`「${s.name}」打分項目設定不正確`, { kind: 'stage', id: s.id })
    }
  }
  roleIssues(e).forEach((m) => add(m, { kind: 'roles' }))
  const checkActions = (actions: EmailAction[], target: IssueTarget, allowInterviewers = true) => {
    for (const a of actions) {
      if (a.recipient === 'interviewers' && !allowInterviewers) add('報名送出時的信不能寄給「該角色的面試官」', target)
      else if (a.recipient === 'interviewers' && !hasRoles(e)) add('寄信對象選了「該角色的面試官」，但這場招募還沒有設定角色', target)
      const blocked = blockedInterviewerVars(a)
      if (blocked.length > 0) add(`寄給面試官的信可能一次包含多位人選，不能用 ${blocked.map((v) => `{{${v}}}`).join('、')}（可以用 {{candidates}}）`, target)
      for (const v of removedVars(a)) add(`信件用了已移除的 {{${v}}}（時間調查連結改成報名表的「可面試時段」題），請從內容拿掉`, target)
      if (a.recipient !== 'custom') continue
      const to = (a.customTo ?? '').split(',').map((s) => s.trim()).filter(Boolean)
      if (to.length === 0) add('寄信動作缺少收件人', target)
      else if (!to.every((addr) => isPlainEmail(addr))) add('寄信動作的收件人 Email 格式不正確', target)
    }
  }
  for (const t of e.transitions) {
    const target: IssueTarget = { kind: 'transition', id: t.id }
    if (!stageIds.has(t.from) || !stageIds.has(t.to)) add('狀態切換指向不存在的狀態', target)
    else if (t.from === t.to) add('狀態切換的起訖不可相同', target)
    checkActions(t.actions, target)
  }
  if (e.applyEmails?.enabled) {
    const target: IssueTarget = { kind: 'applyEmails' }
    if (e.applyEmails.actions.length === 0) add('「報名送出時寄信」已開啟，但還沒有設定要寄的信', target)
    checkActions(e.applyEmails.actions, target, false)
  }
  return issues
}

function roleIssues(e: EventInput): string[] {
  const roles = rolesOf(e)
  const names = roles.map((r) => r.name.trim())
  const issues: string[] = []
  if (names.some((n) => !n)) issues.push('角色名稱不可空白')
  for (const d of new Set(duplicates(names.filter(Boolean)))) issues.push(`角色名稱重複：${d}`)
  for (const d of new Set(duplicates(roles.map((r) => r.id)))) issues.push(`角色 id 重複：${d}`)
  if (e.scheduleFieldKey && !e.formFields.some((f) => f.key === e.scheduleFieldKey && f.type === 'availability')) {
    issues.push('排面試時間用的題目需為「可面試時段」題')
  }
  return issues
}

/** Returns human-readable config problems; empty array means valid. */
export function validateEventConfig(e: EventInput): string[] {
  return eventConfigIssues(e).map((i) => i.message)
}
