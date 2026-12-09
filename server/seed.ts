import { randomUUID } from 'node:crypto'
import { openDb } from './db.ts'
import { createRepo } from './repo.ts'
import { defaultEventInput } from '../shared/defaults.ts'
import type { StageChange } from '../shared/types.ts'

// Demo data for local development / recording. Usage: DB_PATH=demo.db pnpm seed
const repo = createRepo(openDb(process.env.DB_PATH ?? 'data.db'))
if (repo.listUsers().length > 0) {
  process.stdout.write('DB already seeded, skip.\n')
  process.exit(0)
}
repo.createUser({ email: 'admin@mentorship.org', name: '招募組長 Mia', isAdmin: true })
const op = repo.createUser({ email: 'op@mentorship.org', name: '招募組 Ken' })
const scorer = repo.createUser({ email: 'judge@mentorship.org', name: '面試官 Ivy' })
const event = repo.createEvent({
  ...defaultEventInput(),
  title: '第九屆引水人招募',
  targetRole: '第九屆引水人（mentor）',
  headcount: 12,
  status: 'open',
  jd: '引水人會帶一組 5–6 位學員，在 16 週內完成一個產品專案。\n\n・每週固定 1 次小組會議（約 2 小時）\n・期中、期末 Demo Day 擔任講評\n・有 3 年以上 PM、設計或工程經驗',
})
repo.setPermission(op.id, event.id, 'operator')
repo.setPermission(scorer.id, event.id, 'scorer')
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
  repo.insertCandidate({
    id: randomUUID(), eventId: event.id, stageId, name, email, createdAt: at, history,
    answers: { name, email, track, years, motivation: `想把 ${years} 年的${track}經驗帶給下一屆學員。` },
  })
}
process.stdout.write(`Seeded event ${event.id}\n`)
