import { beforeEach, describe, expect, it } from 'vitest'
import { redactFor } from '../server/access.ts'
import { createApp } from '../server/app.ts'
import { createMemoryMailer, type Mailer, type MemoryMailer } from '../server/mailer.ts'
import type { Repo } from '../server/repo.ts'
import { eventSchema } from '../server/schemas.ts'
import { duplicateEventInput } from '../shared/duplicate.ts'
import { validateEventConfig } from '../shared/eventConfig.ts'
import type { ApplyEmails } from '../shared/types.ts'
import { applyEmailsFor } from '../shared/workflow.ts'
import { makeCandidate, makeEvent } from './fixtures.ts'
import { createBackground, makeRepo, STORE } from './store.ts'

const CONFIRM: ApplyEmails = {
  enabled: true,
  actions: [
    { type: 'email', recipient: 'candidate', subject: '{{event}}｜已收到{{name}}的報名', body: '{{name}} 你好，你選了 {{track}}，目前在「{{to}}」。' },
    { type: 'email', recipient: 'custom', customTo: 'hr@m.org', subject: '新報名：{{name}}', body: '{{email}}' },
  ],
}

describe('applyEmailsFor', () => {
  it('renders every action with the applicant variables', () => {
    const emails = applyEmailsFor(makeEvent({ applyEmails: CONFIRM }), makeCandidate())
    expect(emails).toEqual([
      { to: 'ming@x.com', subject: '第九屆引水人招募｜已收到王小明的報名', body: '王小明 你好，你選了 ，目前在「已報名」。' }, // form answers never reach the applicant's email,
      { to: 'hr@m.org', subject: '新報名：王小明', body: 'ming@x.com' },
    ])
  })

  it('returns nothing when switched off or never configured', () => {
    expect(applyEmailsFor(makeEvent({ applyEmails: { ...CONFIRM, enabled: false } }), makeCandidate())).toEqual([])
    expect(applyEmailsFor(makeEvent(), makeCandidate())).toEqual([])
  })

  it('keeps applicant input from adding mail headers', () => {
    const cand = makeCandidate({ name: 'A\r\nBcc: x@evil.org', answers: { name: 'A\r\nBcc: x@evil.org' } })
    const [mail] = applyEmailsFor(makeEvent({ applyEmails: CONFIRM }), cand)
    expect(mail.subject).not.toMatch(/[\r\n]/)
  })
})

describe('apply email config', () => {
  it('flags an enabled setting without emails and bad custom recipients', () => {
    expect(validateEventConfig(makeEvent({ applyEmails: { enabled: true, actions: [] } }))).toHaveLength(1)
    const bad = { enabled: true, actions: [{ ...CONFIRM.actions[1], customTo: 'not-an-email' }] }
    expect(validateEventConfig(makeEvent({ applyEmails: bad }))).toHaveLength(1)
    expect(validateEventConfig(makeEvent({ applyEmails: { enabled: false, actions: [] } }))).toEqual([])
    expect(validateEventConfig(makeEvent({ applyEmails: CONFIRM }))).toEqual([])
  })

  it('survives the save API schema', () => {
    const { id: _i, createdAt: _d, ...body } = makeEvent({ applyEmails: CONFIRM })
    expect(eventSchema.parse(body).applyEmails).toEqual(CONFIRM)
  })

  it('is hidden from scorers, like transition email templates', () => {
    const event = makeEvent({ applyEmails: CONFIRM })
    expect(redactFor(event, 'scorer').applyEmails).toBeUndefined()
    expect(redactFor(event, 'operator').applyEmails).toEqual(CONFIRM)
  })

  it('is copied when an event is duplicated', () => {
    expect(duplicateEventInput(makeEvent({ applyEmails: CONFIRM })).applyEmails).toEqual(CONFIRM)
  })
})

describe(`apply sends confirmation emails (${STORE})`, () => {
  let repo: Repo
  let mailer: MemoryMailer
  let bg: ReturnType<typeof createBackground>
  let app: ReturnType<typeof createApp>
  const { id: _id, createdAt: _c, ...input } = makeEvent()

  beforeEach(() => {
    repo = makeRepo()
    mailer = createMemoryMailer()
    bg = createBackground()
    app = createApp(repo, { mailer, background: bg.run })
  })

  const apply = (eventId: string, email = 'ming@x.com') =>
    app.request(`/api/public/events/${eventId}/apply`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ answers: { name: '王小明', email, track: 'PM', agree: true } }),
    })

  async function openEvent(applyEmails?: ApplyEmails) {
    return repo.createEvent({ ...input, ...(applyEmails ? { applyEmails } : {}) })
  }

  it('sends right away (no review step) and records each email as sent', async () => {
    const event = await openEvent(CONFIRM)
    expect((await apply(event.id)).status).toBe(201)
    await bg.flush()
    expect(mailer.sent.map((m) => m.to).sort()).toEqual(['hr@m.org', 'ming@x.com'])
    expect(mailer.sent.find((m) => m.to === 'ming@x.com')?.subject).toBe('第九屆引水人招募｜已收到王小明的報名')
    const outbox = await repo.outboxForEvent(event.id)
    expect(outbox.map((m) => m.status)).toEqual(['sent', 'sent'])
    const [cand] = await repo.listCandidates(event.id)
    expect(outbox.every((m) => m.candidateId === cand.id)).toBe(true)
  })

  it('sends nothing when the setting is off', async () => {
    const event = await openEvent({ ...CONFIRM, enabled: false })
    expect((await apply(event.id)).status).toBe(201)
    await bg.flush()
    expect(mailer.sent).toEqual([])
    expect(await repo.outboxForEvent(event.id)).toEqual([])
  })

  it('a repeated application with the same email gets no second email', async () => {
    const event = await openEvent(CONFIRM)
    await apply(event.id)
    await bg.flush()
    expect((await apply(event.id, 'MING@x.com')).status).toBe(201)
    await bg.flush()
    expect(mailer.sent).toHaveLength(2)
    expect(await repo.listCandidates(event.id)).toHaveLength(2)
  })

  it('two simultaneous applications with the same email send only once', async () => {
    const event = await openEvent(CONFIRM)
    const res = await Promise.all([apply(event.id), apply(event.id)])
    expect(res.map((r) => r.status)).toEqual([201, 201])
    await bg.flush()
    expect(mailer.sent).toHaveLength(2)
  })

  it('a failed send does not fail the application; the email is kept as failed for a resend', async () => {
    const failing: Mailer = { delivers: true, send: async () => Promise.reject(new Error('SMTP down')) }
    app = createApp(repo, { mailer: failing, background: bg.run })
    const event = await openEvent(CONFIRM)
    expect((await apply(event.id)).status).toBe(201)
    await bg.flush()
    const outbox = await repo.outboxForEvent(event.id)
    expect(outbox.map((m) => m.status)).toEqual(['failed', 'failed'])
    expect(outbox[0].error).toBe('SMTP down')
    expect(await repo.listCandidates(event.id)).toHaveLength(1)
  })

  it('without a mail service the emails are recorded as logged', async () => {
    const logOnly: Mailer = { delivers: false, send: async () => {} }
    app = createApp(repo, { mailer: logOnly, background: bg.run })
    const event = await openEvent(CONFIRM)
    await apply(event.id)
    await bg.flush()
    expect((await repo.outboxForEvent(event.id)).map((m) => m.status)).toEqual(['logged', 'logged'])
  })
})

describe(`repo.claimApplyMail (${STORE})`, () => {
  it('is true once per event and email', async () => {
    const repo = makeRepo()
    expect(await repo.claimApplyMail('e1', 'a@x.com')).toBe(true)
    expect(await repo.claimApplyMail('e1', 'a@x.com')).toBe(false)
    expect(await repo.claimApplyMail('e2', 'a@x.com')).toBe(true)
    expect(await repo.claimApplyMail('e1', 'b@x.com')).toBe(true)
    const race = await Promise.all([repo.claimApplyMail('e3', 'c@x.com'), repo.claimApplyMail('e3', 'c@x.com')])
    expect(race.filter(Boolean)).toHaveLength(1)
  })
})
