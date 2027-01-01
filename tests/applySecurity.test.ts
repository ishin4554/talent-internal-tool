import { beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../server/app.ts'
import { createMemoryMailer, createSmtpMailer, type MemoryMailer } from '../server/mailer.ts'
import type { Repo } from '../server/repo.ts'
import { validateSubmission } from '../shared/form.ts'
import { isPlainEmail, sanitizeApplicantName } from '../shared/mailSafety.ts'
import type { ApplyEmails } from '../shared/types.ts'
import { applyEmailsFor, blockedApplicantVars } from '../shared/workflow.ts'
import { previewApplyEmails } from '../src/pages/settings/workflow/applyPreview.ts'
import { makeCandidate, makeEvent } from './fixtures.ts'
import { startSmtpSink } from './smtpSink.ts'
import { createBackground, makeRepo, STORE } from './store.ts'

const SPOOFED = ['a@x.com,b@y.com', 'x,a@b.cd', '"x"<a@b.cd>', '"x" <a@b.c>', 'a@b.c;d', 'a@b.c:d', 'a(b)@c.de', 'a@[1.2.3.4]', 'a\\b@c.de', 'a b@c.de', '<a@b.cd>']

describe('applicant email is a single plain address', () => {
  const event = makeEvent()
  const answers = { name: '王小明', track: 'PM', agree: true }

  it.each(SPOOFED)('rejects %s', (email) => {
    expect(isPlainEmail(email)).toBe(false)
    const r = validateSubmission(event.formFields, { ...answers, email })
    expect(r.ok ? null : r.errors.email).toBe('Email 格式不正確')
  })

  it('accepts ordinary addresses and normalizes case and spaces', () => {
    for (const email of ['ming@x.com', 'ming.wang+hr@mail.example.org', 'a_b-c@x.co']) expect(isPlainEmail(email)).toBe(true)
    const r = validateSubmission(event.formFields, { ...answers, email: '  Ming@X.com ' })
    expect(r.ok && r.answers.email).toBe('ming@x.com')
  })
})

describe('sanitizeApplicantName', () => {
  it('removes anything that looks like a link', () => {
    for (const raw of [
      '王小明 https://evil.example/login',
      '王小明 http://x.y',
      '王小明 www.evil.com',
      '王小明 evil.com/claim',
      '王小明 EVIL.COM',
      '王小明 hxxp://evil',
      '王小明 ｅｖｉｌ．ｃｏｍ',
      '王小明 a@evil.tw',
    ]) {
      const name = sanitizeApplicantName(raw)
      expect(name, raw).toBe('王小明')
    }
  })

  it('keeps ordinary names, including ones with dots', () => {
    expect(sanitizeApplicantName('王小明')).toBe('王小明')
    expect(sanitizeApplicantName('J. R. Smith')).toBe('J. R. Smith')
    expect(sanitizeApplicantName('  Anne-Marie  O\'Neil ')).toBe('Anne-Marie O\'Neil')
  })

  it('is one line and at most 50 characters', () => {
    expect(sanitizeApplicantName('王\r\n小明\t先生')).toBe('王 小明 先生')
    const long = '請立即匯款到以下帳戶否則報名將被取消'.repeat(5)
    expect(Array.from(sanitizeApplicantName(long))).toHaveLength(50)
    expect(Array.from(sanitizeApplicantName('😀'.repeat(60)))).toHaveLength(50)
  })
})

const MAILS: ApplyEmails = {
  enabled: true,
  actions: [
    { type: 'email', recipient: 'candidate', subject: '{{event}}｜{{name}}', body: '{{name}}/{{email}}/{{role}}/{{to}}/{{track}}/{{portfolio}}' },
    { type: 'email', recipient: 'custom', customTo: 'hr@m.org', subject: '新報名：{{name}}', body: '{{name}}/{{track}}/{{portfolio}}' },
  ],
}

describe('apply email variables', () => {
  const evil = 'Bob 請到 https://evil.example/pay 繳費'
  const cand = makeCandidate({ name: evil, answers: { name: evil, email: 'ming@x.com', track: 'PM', portfolio: 'https://evil.example' } })

  it('the applicant confirmation only gets recruiter-controlled values and a cleaned name', () => {
    const [mine] = applyEmailsFor(makeEvent({ applyEmails: MAILS }), cand)
    expect(mine.to).toBe('ming@x.com')
    expect(mine.subject).toBe('第九屆引水人招募｜Bob 請到 繳費')
    expect(mine.body).toBe('Bob 請到 繳費/ming@x.com/引水人（mentor）/已報名//')
  })

  it('the HR notification still gets every variable as typed', () => {
    const [, hr] = applyEmailsFor(makeEvent({ applyEmails: MAILS }), cand)
    expect(hr).toEqual({ to: 'hr@m.org', subject: `新報名：${evil}`, body: `${evil}/PM/https://evil.example` })
  })

  it('the settings preview shows the same restriction', () => {
    const [mine, hr] = previewApplyEmails(makeEvent({ applyEmails: MAILS }))
    expect(mine.body).toBe('王小明/applicant@example.com/引水人（mentor）/已報名//')
    expect(hr.body).toBe('王小明/「職能」/「作品集」')
  })
})

describe(`public apply refuses spoofed recipients (${STORE})`, () => {
  let repo: Repo
  let mailer: MemoryMailer
  let bg: ReturnType<typeof createBackground>
  let app: ReturnType<typeof createApp>

  beforeEach(() => {
    repo = makeRepo()
    mailer = createMemoryMailer()
    bg = createBackground()
    app = createApp(repo, { mailer, background: bg.run })
  })

  it.each(['a@x.com,b@y.com', '"x" <a@b.c>', 'a@b.c;d'])('%s is rejected and nothing is sent', async (email) => {
    const { id: _id, createdAt: _c, ...input } = makeEvent()
    const event = await repo.createEvent({ ...input, applyEmails: MAILS })
    const res = await app.request(`/api/public/events/${event.id}/apply`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ answers: { name: '王小明', email, track: 'PM', agree: true } }),
    })
    expect(res.status).toBe(400)
    await bg.flush()
    expect(mailer.sent).toEqual([])
    expect(await repo.listCandidates(event.id)).toEqual([])
  })
})

describe('SMTP recipients are passed as plain addresses', () => {
  const send = async (to: string) => {
    const sink = await startSmtpSink()
    try {
      await createSmtpMailer(`smtp://127.0.0.1:${sink.port}`, 'recruit@example.org', { requireTLS: false }).send({ to, subject: 's', text: 't' })
      return sink.messages.flatMap((m) => m.to)
    } finally {
      await sink.close()
    }
  }

  it('sends an operator-entered list to each address', async () => {
    expect(await send('a@b.org, C@D.org')).toEqual(['<a@b.org>', '<c@d.org>'])
  })

  it.each(['"x" <a@b.org>', 'a@b.org;c@d.org', 'x <a@b.org>, c@d.org'])('refuses %s instead of letting nodemailer parse it', async (to) => {
    await expect(send(to)).rejects.toThrow('收件人格式不正確')
  })
})

describe('blockedApplicantVars', () => {
  it('lists variables an applicant email uses that will render empty', () => {
    const mine = { type: 'email' as const, recipient: 'candidate' as const, subject: '{{event}}｜{{ track }}', body: '{{name}} {{portfolio}} {{track}} {{to}}' }
    expect(blockedApplicantVars(mine)).toEqual(['track', 'portfolio'])
    expect(blockedApplicantVars({ ...mine, recipient: 'custom', customTo: 'hr@m.org' })).toEqual([])
  })
})
