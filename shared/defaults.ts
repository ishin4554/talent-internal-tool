import type { EventInput } from './eventConfig.ts'

export const uid = (prefix: string) => `${prefix}-${crypto.randomUUID().slice(0, 8)}`

/** Starting template for a new recruiting event: a typical mentorship pipeline. */
export function defaultEventInput(): EventInput {
  return {
    title: '新的招募',
    targetRole: '',
    jd: '',
    headcount: 1,
    status: 'draft',
    formFields: [
      { key: 'name', label: '姓名', type: 'text', required: true, system: true },
      { key: 'email', label: 'Email', type: 'email', required: true, system: true },
      { key: 'track', label: '想參加的組別', type: 'select', required: true, options: ['PM', '設計', '工程'] },
      { key: 'years', label: '工作年資', type: 'number', required: false },
      { key: 'portfolio', label: '作品集或 LinkedIn', type: 'url', required: false },
      { key: 'motivation', label: '為什麼想加入？', type: 'textarea', required: true },
    ],
    stages: [
      { id: 'applied', name: '已報名', criteria: [] },
      { id: 'review', name: '書審', criteria: [{ id: 'fit', label: '動機與適配', max: 5 }] },
      {
        id: 'interview',
        name: '面試',
        criteria: [
          { id: 'comm', label: '溝通表達', max: 5 },
          { id: 'exp', label: '相關經驗', max: 5 },
          { id: 'commit', label: '投入時間', max: 5 },
        ],
      },
      { id: 'offer', name: '錄取', criteria: [] },
      { id: 'rejected', name: '未錄取', criteria: [] },
    ],
    transitions: [
      { id: 't-review', from: 'applied', to: 'review', actions: [] },
      {
        id: 't-interview',
        from: 'review',
        to: 'interview',
        actions: [
          {
            type: 'email',
            recipient: 'candidate',
            subject: '{{event}}｜面試邀請',
            body: '{{name}} 你好，\n\n謝謝你報名{{event}}，想邀請你參加面試，我們會依你在報名表填的時段安排，再寄送面試時間與方式。\n\n招募組',
          },
        ],
      },
      {
        id: 't-offer',
        from: 'interview',
        to: 'offer',
        actions: [{ type: 'email', recipient: 'candidate', subject: '{{event}}｜錄取通知', body: '{{name}} 你好，\n\n恭喜你錄取{{role}}！\n\n招募組' }],
      },
      { id: 't-rej-review', from: 'review', to: 'rejected', actions: [] },
      {
        id: 't-rej-interview',
        from: 'interview',
        to: 'rejected',
        actions: [{ type: 'email', recipient: 'candidate', subject: '{{event}}｜面試結果', body: '{{name}} 你好，\n\n謝謝你參加面試，這次很可惜沒能一起合作。\n\n招募組' }],
      },
    ],
  }
}
