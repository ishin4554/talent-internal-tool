import { mkdirSync } from 'node:fs'
import { expect, type Page, test } from '@playwright/test'
import { defaultEventInput } from '../shared/defaults.ts'
import type { FormField } from '../shared/types.ts'
import { login, logout, pause } from './helpers.ts'

const TITLE = '第九屆面試官頁（e2e）'
const SHOTS = process.env.SHOTS_DIR ?? 'test-results/shots'
const shot = (name: string) => `${SHOTS}/${process.env.E2E_STORE === 'firestore' ? 'firestore-' : ''}${name}.png`

const when: FormField = {
  key: 'when', label: '可以面試的時段', type: 'availability', required: true,
  availability: { startDate: '2027-01-18', endDate: '2027-01-22', dayStart: '19:00', dayEnd: '21:00', slotMinutes: 30 },
}

async function apply(page: Page, eventId: string, name: string, email: string, role: string, slots: string[]) {
  const res = await page.request.post(`/api/public/events/${eventId}/apply`, {
    data: { answers: { name, email, track: 'PM', motivation: `我是${name}，想把經驗帶給學員`, appliedRole: role, when: slots } },
  })
  expect(res.status()).toBe(201)
}

async function candidateIds(page: Page, eventId: string) {
  const list = (await (await page.request.get(`/api/events/${eventId}/candidates`)).json()).data as { id: string; name: string }[]
  return (name: string) => list.find((c) => c.name === name)!.id
}

test('面試官專用頁：只看自己角色的名單 → 勾面試時間 → 打分看評語；沒有看板也不能移動；面試安排讀到時間', async ({ page }) => {
  mkdirSync(SHOTS, { recursive: true })

  // Setup (as admin, through the API): two roles; Ivy and the admin interview PM, Leo interviews Eng
  await login(page, 'admin@mentorship.org')
  const leo = await page.request.post('/api/admin/users', { data: { email: 'leo.review@mentorship.org', name: '面試官 Leo' } })
  const users = (await (await page.request.get('/api/admin/users')).json()).data as { id: string; email: string }[]
  const idOf = (email: string) => users.find((u) => u.email === email)!.id
  const roles = [
    { id: 'r-pm', name: 'PM 引水人', interviewerIds: [idOf('judge@mentorship.org'), idOf('admin@mentorship.org')] },
    { id: 'r-eng', name: '工程引水人', interviewerIds: [(await leo.json()).data.id] },
  ]
  const created = await page.request.post('/api/events', {
    data: { ...defaultEventInput(), title: TITLE, status: 'open', headcount: 4, formFields: [...defaultEventInput().formFields, when], roles },
  })
  expect(created.status()).toBe(201)
  const eventId = (await created.json()).data.id as string
  await apply(page, eventId, '林以安', 'yian.v@example.com', 'PM 引水人', ['2027-01-18T19:00', '2027-01-18T19:30'])
  await apply(page, eventId, '陳柏宇', 'boyu.v@example.com', 'PM 引水人', ['2027-01-18T19:30', '2027-01-19T20:00'])
  await apply(page, eventId, '張書瑜', 'shuyu.v@example.com', 'PM 引水人', ['2027-01-19T20:00'])
  await apply(page, eventId, '吳佳穎', 'chiaying.v@example.com', '工程引水人', ['2027-01-20T19:00'])
  const cid = await candidateIds(page, eventId)
  for (const n of ['林以安', '陳柏宇']) {
    expect((await page.request.post(`/api/candidates/${cid(n)}/move`, { data: { toStageId: 'review' } })).status()).toBe(200)
  }
  const adminScore = await page.request.put(`/api/candidates/${cid('林以安')}/scores`, { data: { stageId: 'review', values: { fit: 4 }, comment: '動機很清楚，帶過新人' } })
  expect(adminScore.status()).toBe(200)
  await page.goto('/')
  await logout(page)

  // 1. Interviewer: opens the event and gets the review page, not the board
  await login(page, 'judge@mentorship.org')
  await page.getByRole('link', { name: new RegExp(TITLE) }).first().click()
  const list = page.getByRole('region', { name: 'PM 引水人待 review 名單' })
  await expect(list).toBeVisible()
  await expect(page.locator('.lane')).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Pipeline' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: '移動到' })).toHaveCount(0)
  await expect(list.locator('.review-row')).toHaveCount(3)
  await expect(page.getByText('吳佳穎')).toHaveCount(0)
  const yian = list.locator('.review-row', { hasText: '林以安' })
  await expect(yian).toContainText('平均 80 分・1 人評')
  await expect(yian).toContainText('還沒打：你')
  await expect(yian).toContainText('待你打分')
  await expect(list.locator('.review-row', { hasText: '張書瑜' })).toContainText('這個階段不用打分')
  await pause(page)
  await page.screenshot({ path: shot('review-1-list-desktop'), fullPage: true })

  // The API refuses applicants of another role too
  expect((await page.request.get(`/api/candidates/${cid('吳佳穎')}`)).status()).toBe(404)
  expect((await page.request.post(`/api/candidates/${cid('林以安')}/move`, { data: { toStageId: 'rejected' } })).status()).toBe(403)

  // 2. Interview times for the role: pick every slot I can make, once for the role
  const time = page.getByRole('region', { name: 'PM 引水人面試時間' })
  await expect(time).toContainText('每個角色填一次就好')
  await time.getByRole('checkbox', { name: /19:00–19:30/ }).first().check()
  await time.getByRole('checkbox', { name: /19:30–20:00/ }).first().check()
  await time.getByRole('button', { name: '儲存我可以的時間' }).click()
  await expect(time.getByText('已儲存你可以的時間')).toBeVisible()
  await pause(page)
  await time.screenshot({ path: shot('review-2-interview-time') })

  // 3. Only the ones waiting for me, then score one and read the other interviewer's comment
  await list.getByRole('checkbox', { name: /只看我還沒打分的/ }).check()
  await expect(list.locator('.review-row')).toHaveCount(2)
  await yian.click()
  const panel = page.getByRole('dialog', { name: '報名者評分' })
  await expect(panel).toContainText('動機很清楚，帶過新人')
  await expect(panel).toContainText('我是林以安，想把經驗帶給學員')
  await expect(panel.getByRole('heading', { name: '移動到' })).toHaveCount(0)
  const card = panel.getByRole('region', { name: '書審打分表' })
  await card.getByRole('radio', { name: '5' }).click()
  await card.getByLabel('評語').fill('很適合帶 PM 組')
  await card.getByRole('button', { name: '送出評分' }).click()
  await expect(card.getByText('已儲存評分')).toBeVisible()
  await expect(card).toContainText('很適合帶 PM 組')
  await pause(page)
  await panel.screenshot({ path: shot('review-3-score') })
  await page.keyboard.press('Escape')
  await expect(list.locator('.review-row')).toHaveCount(1)
  await list.getByRole('checkbox', { name: /只看我還沒打分的/ }).uncheck()
  await expect(yian).toContainText('平均 90 分・2 人評')
  await expect(yian).toContainText('面試官都打完了')

  // 4. Phone
  await page.setViewportSize({ width: 390, height: 844 })
  await list.scrollIntoViewIfNeeded()
  await pause(page)
  await page.screenshot({ path: shot('review-4-list-mobile'), fullPage: true })
  await list.locator('.review-row', { hasText: '陳柏宇' }).click()
  await expect(panel.getByRole('region', { name: '書審打分表' })).toBeVisible()
  await pause(page)
  await page.screenshot({ path: shot('review-5-score-mobile') })
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await logout(page)

  // 5. Operator: the interview plan reads the saved times; an operator who interviews gets 我的面試
  await login(page, 'admin@mentorship.org')
  await page.goto(`/events/${eventId}/interviews`)
  const pm = page.getByRole('region', { name: 'PM 引水人面試安排' })
  await expect(pm).toContainText('面試官 Ivy（已填時間）')
  await expect(pm.locator('.suggest-box')).toContainText('1/18（一）19:30–20:00')
  await page.getByRole('link', { name: '我的面試' }).click()
  await expect(page.getByRole('region', { name: 'PM 引水人待 review 名單' })).toBeVisible()
  await page.goto(`/events/${eventId}?c=${cid('林以安')}`)
  const opPanel = page.getByRole('dialog', { name: '人選詳細資料' })
  await expect(opPanel.getByRole('link', { name: '「我的面試」頁' })).toBeVisible()
  await expect(opPanel.getByRole('checkbox', { name: /19:00–19:30/ })).toHaveCount(0)
})
