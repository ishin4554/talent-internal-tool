import { describe, expect, it } from 'vitest'
import { previewApplyEmails } from '../src/pages/settings/workflow/applyPreview.ts'
import { makeEvent } from './fixtures.ts'

describe('previewApplyEmails', () => {
  it('fills variables with sample applicant data and labels the recipient', () => {
    const event = makeEvent({
      applyEmails: {
        enabled: false,
        actions: [
          { type: 'email', recipient: 'candidate', subject: '{{event}}｜{{name}}', body: '{{track}} / {{to}}' },
          { type: 'email', recipient: 'custom', customTo: 'hr@m.org, b@m.org', subject: '新報名', body: '{{email}}' },
        ],
      },
    })
    expect(previewApplyEmails(event)).toEqual([
      { to: '報名者本人', subject: '第九屆引水人招募｜王小明', body: ' / 已報名' }, // form answers stay empty in the applicant's email,
      { to: 'hr@m.org, b@m.org', subject: '新報名', body: 'applicant@example.com' },
    ])
  })
})
