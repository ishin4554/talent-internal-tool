import type { Candidate, EventRole, FormField, RecruitEvent, RecruitRole } from './types.ts'

/** Recruiting roles (MIN-95). An event without roles behaves exactly as before roles existed. */

/** Key of the system question that asks which role the applicant applies for. */
export const ROLE_FIELD_KEY = 'appliedRole'
const ROLE_FIELD_LABEL = '報名角色'
/** Shown for an applicant without a role (applied before the event had roles). */
export const UNASSIGNED = '未指定'
/** Filter value for applicants without a role. */
export const NO_ROLE = '__none'

type WithRoles = { roles?: RecruitRole[]; formFields: FormField[] }

export const rolesOf = (e: Pick<RecruitEvent, 'roles'>): RecruitRole[] => e.roles ?? []
export const hasRoles = (e: Pick<RecruitEvent, 'roles'>) => rolesOf(e).length > 0

const sameOptions = (a: readonly string[] | undefined, b: readonly string[]) => a?.length === b.length && a.every((o, i) => o === b[i])

function roleField(roles: RecruitRole[], current?: FormField): FormField {
  return {
    key: ROLE_FIELD_KEY,
    label: current?.label.trim() ? current.label : ROLE_FIELD_LABEL,
    type: 'radio',
    required: true,
    system: true,
    options: roles.map((r) => r.name),
    ...(current?.description ? { description: current.description } : {}),
  }
}

const isSynced = (current: FormField, next: FormField) =>
  current.type === next.type && current.required && current.system === true && current.label === next.label &&
  current.description === next.description && sameOptions(current.options, next.options!) && current.availability === undefined

/**
 * Keeps the 報名角色 question in step with the roles: options follow the role names, it stays a required single-choice
 * system question, and the label, help text and position the operator chose are kept. Without roles it is dropped.
 * Returns the same object when nothing changes, so drafts are not marked dirty for nothing.
 */
export function syncRoleField<T extends WithRoles>(e: T): T {
  const roles = e.roles ?? []
  const index = e.formFields.findIndex((f) => f.key === ROLE_FIELD_KEY)
  const current = index >= 0 ? e.formFields[index] : undefined
  if (roles.length === 0) return current ? { ...e, formFields: e.formFields.filter((_, i) => i !== index) } : e
  const next = roleField(roles, current)
  if (current) return isSynced(current, next) ? e : { ...e, formFields: e.formFields.map((f, i) => (i === index ? next : f)) }
  const after = e.formFields.findIndex((f) => f.key === 'email')
  const at = after >= 0 ? after + 1 : e.formFields.length
  return { ...e, formFields: [...e.formFields.slice(0, at), next, ...e.formFields.slice(at)] }
}

export const roleIdForAnswer = (roles: RecruitRole[], answer: unknown): string | undefined => roles.find((r) => r.name === answer)?.id

export const findRole = (e: Pick<RecruitEvent, 'roles'>, roleId: string | undefined) => (roleId ? rolesOf(e).find((r) => r.id === roleId) : undefined)

/** `{{role}}`: the candidate's role; events without roles keep the old free-text target role. */
export function roleNameOf(e: Pick<RecruitEvent, 'roles' | 'targetRole'>, cand: Pick<Candidate, 'roleId'>): string {
  if (!hasRoles(e)) return e.targetRole
  return findRole(e, cand.roleId)?.name ?? ''
}

export const interviewerRoles = (e: Pick<RecruitEvent, 'roles'>, userId: string) => rolesOf(e).filter((r) => r.interviewerIds.includes(userId))

/**
 * Operators (and admins) see every applicant. On events with roles a scorer sees only applicants of the roles they
 * interview; an applicant without a (still existing) role is hidden from scorers (fails closed).
 */
export function canSeeCandidate(e: Pick<RecruitEvent, 'roles'>, role: EventRole | null, userId: string, cand: Pick<Candidate, 'roleId'>): boolean {
  if (role === 'operator') return true
  if (role !== 'scorer') return false
  if (!hasRoles(e)) return true
  return findRole(e, cand.roleId)?.interviewerIds.includes(userId) ?? false
}

/** The 可面試時段 question interviews are scheduled from: the chosen one, or the only one. */
export function scheduleField(e: Pick<RecruitEvent, 'formFields' | 'scheduleFieldKey'>): FormField | undefined {
  const questions = e.formFields.filter((f) => f.type === 'availability' && f.availability)
  if (e.scheduleFieldKey) return questions.find((f) => f.key === e.scheduleFieldKey)
  return questions.length === 1 ? questions[0] : undefined
}
