import type { EventInput } from '../../../../shared/eventConfig.ts'
import type { Answers, Candidate, RecruitEvent } from '../../../../shared/types.ts'
import { applyEmailsFor } from '../../../../shared/workflow.ts'

export interface PreviewEmail {
  to: string
  subject: string
  body: string
}

const SAMPLE_NAME = '王小明'
const SAMPLE_EMAIL = 'applicant@example.com'

/** A made-up applicant: name / email look real, other answers show the question label in brackets. */
function sampleCandidate(event: EventInput): Candidate {
  const answers: Answers = Object.fromEntries(
    event.formFields.filter((f) => f.type !== 'section').map((f) => [f.key, `「${f.label}」`]),
  )
  const stageId = event.stages[0]?.id ?? ''
  return {
    id: 'preview', eventId: 'preview', stageId, name: SAMPLE_NAME, email: SAMPLE_EMAIL,
    answers: { ...answers, name: SAMPLE_NAME, email: SAMPLE_EMAIL }, history: [], createdAt: '',
  }
}

/** What each configured apply email would look like for a sample applicant (shown whether or not it is switched on). */
export function previewApplyEmails(event: EventInput): PreviewEmail[] {
  const base: RecruitEvent = { ...event, id: 'preview', createdAt: '' }
  const cand = sampleCandidate(event)
  return (event.applyEmails?.actions ?? []).map((action) => {
    // Render once as if sent to the applicant; the preview shows the recipient as a label instead.
    const [mail] = applyEmailsFor({ ...base, applyEmails: { enabled: true, actions: [{ ...action, recipient: 'candidate' }] } }, cand)
    return { to: action.recipient === 'candidate' ? '報名者本人' : (action.customTo ?? '').trim(), subject: mail.subject, body: mail.body }
  })
}
