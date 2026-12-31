import { randomUUID } from 'node:crypto'
import { repoFromEnv } from './store.ts'
import { defaultEventInput } from '../shared/defaults.ts'
import type { StageChange } from '../shared/types.ts'
import { ASSISTANT_FORM, ASSISTANT_INTRO, ASSISTANT_PEOPLE } from './seedAssistantForm.ts'

// Demo data for local development / recording. Usage: DB_PATH=demo.db pnpm seed (or DATA_STORE=firestore with the emulator)
const { repo } = await repoFromEnv(process.env)
if ((await repo.listUsers()).length > 0) {
  process.stdout.write('DB already seeded, skip.\n')
  process.exit(0)
}
await repo.createUser({ email: 'admin@mentorship.org', name: '招募組長 Mia', isAdmin: true })
const op = await repo.createUser({ email: 'op@mentorship.org', name: '招募組 Ken' })
const scorer = await repo.createUser({ email: 'judge@mentorship.org', name: '面試官 Ivy' })
const event = await repo.createEvent({
  ...defaultEventInput(),
  title: '第九屆引水人招募',
  targetRole: '第九屆引水人（mentor）',
  headcount: 12,
  status: 'open',
  jd: '引水人會帶一組 5–6 位學員，在 16 週內完成一個產品專案。\n\n・每週固定 1 次小組會議（約 2 小時）\n・期中、期末 Demo Day 擔任講評\n・有 3 年以上 PM、設計或工程經驗',
})
await repo.setPermission(op.id, event.id, 'operator')
await repo.setPermission(scorer.id, event.id, 'scorer')
const people: [string, string, string, number, string][] = [
  ['林以安', 'yian@example.com', 'PM', 6, 'applied'],
  ['陳柏宇', 'boyu@example.com', '工程', 9, 'applied'],
  ['張書瑜', 'shuyu@example.com', '設計', 4, 'review'],
  ['黃冠廷', 'kuanting@example.com', 'PM', 11, 'review'],
  ['吳佳穎', 'chiaying@example.com', '工程', 7, 'interview'],
]
for (const [name, email, track, years, stageId] of people) {
  const at = repo.now()
  const history: StageChange[] = [{ from: null, to: 'applied', byUserId: null, at }]
  if (stageId !== 'applied') history.push({ from: 'applied', to: 'review', byUserId: op.id, at })
  if (stageId === 'interview') history.push({ from: 'review', to: 'interview', byUserId: op.id, at })
  await repo.insertCandidate({
    id: randomUUID(), eventId: event.id, stageId, name, email, createdAt: at, history,
    answers: { name, email, track, years, motivation: `想把 ${years} 年的${track}經驗帶給下一屆學員。` },
  })
}
const assistant = await repo.createEvent({
  ...defaultEventInput(),
  title: '第八屆曼陀號計畫－助理招募（demo）',
  targetRole: '第八屆助理',
  headcount: 6,
  status: 'open',
  jd: ASSISTANT_INTRO,
  formFields: ASSISTANT_FORM,
})
await repo.setPermission(op.id, assistant.id, 'operator')
for (const p of ASSISTANT_PEOPLE) {
  const at = repo.now()
  await repo.insertCandidate({
    id: randomUUID(), eventId: assistant.id, stageId: 'applied', name: p.name, email: p.email, createdAt: at,
    history: [{ from: null, to: 'applied', byUserId: null, at }],
    answers: {
      ...p, facebook: 'https://facebook.com/demo', volunteer: '讀書會志工一年', why: '想把當學員時收到的幫助傳下去',
      portfolio: 'https://linkedin.com/in/demo', confirm: ['我已確認可以全程協助行政工作', '我已了解助教在曼陀號計畫擔任的角色'],
    },
  })
}
process.stdout.write(`Seeded event ${event.id} and ${assistant.id}\n`)
