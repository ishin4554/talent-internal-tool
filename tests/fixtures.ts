import type { Candidate, RecruitEvent, User } from '../shared/types.ts'

export const admin: User = { id: 'u-admin', email: 'admin@m.org', name: 'Admin', isAdmin: true }
export const op: User = { id: 'u-op', email: 'op@m.org', name: 'Op', isAdmin: false }
export const scorer: User = { id: 'u-sc', email: 'sc@m.org', name: 'Scorer', isAdmin: false }
export const outsider: User = { id: 'u-out', email: 'out@m.org', name: 'Out', isAdmin: false }

export function makeEvent(overrides: Partial<RecruitEvent> = {}): RecruitEvent {
  return {
    id: 'e1',
    title: '第九屆引水人招募',
    targetRole: '引水人（mentor）',
    jd: '帶領學員完成專案',
    headcount: 5,
    status: 'open',
    formFields: [
      { key: 'name', label: '姓名', type: 'text', required: true, system: true },
      { key: 'email', label: 'Email', type: 'email', required: true, system: true },
      { key: 'track', label: '職能', type: 'select', required: true, options: ['PM', 'Design', 'Eng'] },
      { key: 'years', label: '年資', type: 'number', required: false },
      { key: 'portfolio', label: '作品集', type: 'url', required: false },
      { key: 'agree', label: '同意條款', type: 'checkbox', required: true },
    ],
    stages: [
      { id: 's-applied', name: '已報名', criteria: [] },
      {
        id: 's-interview',
        name: '面試',
        criteria: [
          { id: 'c-comm', label: '溝通', max: 5 },
          { id: 'c-exp', label: '經驗', max: 5 },
        ],
      },
      { id: 's-offer', name: '錄取', criteria: [] },
      { id: 's-reject', name: '未錄取', criteria: [] },
    ],
    transitions: [
      {
        id: 't1',
        from: 's-applied',
        to: 's-interview',
        actions: [
          { type: 'email', recipient: 'candidate', subject: '{{event}} 面試邀請', body: 'Hi {{name}}，恭喜進入{{to}}' },
          { type: 'email', recipient: 'custom', customTo: 'hr@m.org, lead@m.org', subject: '新面試：{{name}}', body: '{{track}}' },
        ],
      },
      { id: 't2', from: 's-interview', to: 's-offer', actions: [] },
      { id: 't3', from: 's-interview', to: 's-reject', actions: [] },
      { id: 't4', from: 's-applied', to: 's-reject', actions: [] },
    ],
    createdAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  }
}

export function makeCandidate(overrides: Partial<Candidate> = {}): Candidate {
  return {
    id: 'c1',
    eventId: 'e1',
    stageId: 's-applied',
    name: '王小明',
    email: 'ming@x.com',
    answers: { name: '王小明', email: 'ming@x.com', track: 'PM', years: 3, agree: true },
    history: [{ from: null, to: 's-applied', byUserId: null, at: '2026-12-01T00:00:00.000Z' }],
    createdAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  }
}
