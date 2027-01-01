import type { ConfigIssue } from '../../../shared/eventConfig.ts'

export interface IssueMarks {
  /** basic-info field name → first message */
  fields: Record<string, string>
  stages: ReadonlySet<string>
  transitions: ReadonlySet<string>
  /** form field index → first message */
  formFields: ReadonlyMap<number, string>
  applyEmails: boolean
  roles: boolean
}

/** Groups config problems by the item they belong to, keeping the first message per item. */
export function issueIndex(issues: ConfigIssue[]): IssueMarks {
  const fields: Record<string, string> = {}
  const formFields = new Map<number, string>()
  const stages = new Set<string>()
  const transitions = new Set<string>()
  let applyEmails = false
  let roles = false
  for (const { message, target } of issues) {
    if (target?.kind === 'field' && !(target.name in fields)) fields[target.name] = message
    if (target?.kind === 'formField' && !formFields.has(target.index)) formFields.set(target.index, message)
    if (target?.kind === 'stage') stages.add(target.id)
    if (target?.kind === 'transition') transitions.add(target.id)
    if (target?.kind === 'applyEmails') applyEmails = true
    if (target?.kind === 'roles') roles = true
  }
  return { fields, stages, transitions, formFields, applyEmails, roles }
}
