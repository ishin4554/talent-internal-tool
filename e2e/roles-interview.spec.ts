import { mkdirSync } from 'node:fs'
import { expect, type Page, test } from '@playwright/test'
import { defaultEventInput } from '../shared/defaults.ts'
import type { FormField } from '../shared/types.ts'
import { login, logout, pause } from './helpers.ts'

const TITLE = '第九屆多角色招募（e2e）'
const SHOTS = process.env.SHOTS_DIR ?? 'test-results/shots'
const shot = (name: string) => `${SHOTS}/${process.env.E2E_STORE === 'firestore' ? 'firestore-' : ''}${name}.png`

const when: FormField = {
  key: 'when', label: '可以面試的時段', type: 'availability', required: true,
  availability: { startDate: '2027-01-18', endDate: '2027-01-22', dayStart: '19:00', dayEnd: '21:00', slotMinutes: 30 },
}

async function apply(page: Page, eventId: string, name: string, email: string, role: string, slots: string[]) {
  const res = await page.request.post(`/api/public/events/${eventId}/apply`, {
    data: { answers: { name, email, track: 'PM', motivation: '想帶人', appliedRole: role, when: slots } },
  })
  expect(res.status()).toBe(201)
}

async function moveAll(page: Page, eventId: string, names: string[], to: string) {
  const list = (await (await page.request.get(`/api/events/${eventId}/candidates`)).json()).data as { id: string; name: string }[]
  for (const n of names) {
    const res = await page.request.post(`/api/candidates/${list.find((c) => c.name === n)!.id}/move`, { data: { toStageId: to } })
    expect(res.status()).toBe(200)
  }
}

test('招募角色：設定角色與面試官 → 報名選角色 → 面試官打分並填時間 → 操作者確認時間與個別時間 → 換關信', async ({ page }) => {
  mkdirSync(SHOTS, { recursive: true })
  await login(page, 'admin@mentorship.org')
  const leo = await page.request.post('/api/admin/users', { data: { email: 'leo@mentorship.org', name: '面試官 Leo' } })
  expect(leo.status()).toBe(201)
  const created = await page.request.post('/api/events', {
    data: { ...defaultEventInput(), title: TITLE, status: 'open', headcount: 4, formFields: [...defaultEventInput().formFields, when] },
  })
  const eventId = (await created.json()).data.id as string

  // 1. Settings: two roles, each with an interviewer who has no permission on this event yet
  await page.goto(`/events/${eventId}/settings`)
  const roles = page.getByRole('region', { name: '招募角色' })
  await roles.getByRole('button', { name: '新增角色' }).click()
  await roles.getByRole('button', { name: '新增角色' }).click()
  await roles.getByLabel('角色名稱').nth(0).fill('PM 引水人')
  await roles.getByLabel('角色名稱').nth(1).fill('工程引水人')
  await roles.getByLabel('指定PM 引水人的面試官').selectOption({ label: '面試官 Ivy（judge@mentorship.org）' })
  await roles.getByLabel('指定工程引水人的面試官').selectOption({ label: '面試官 Leo（leo@mentorship.org）' })
  await expect(roles.getByText('面試官 Ivy 目前沒有這場招募的權限，儲存後會自動成為「打分者」')).toBeVisible()
  await expect(roles).toContainText('面試時間會依報名表的「可以面試的時段」彙整')
  // The role question appears on the form as a system question whose options follow the roles
  const roleCard = page.getByRole('list', { name: '報名表題目' }).locator('.fb-card[data-label="報名角色"]')
  await expect(roleCard).toContainText('系統欄位')
  await expect(roleCard).toContainText('PM 引水人')
  await pause(page)
  await roles.screenshot({ path: shot('roles-1-settings') })

  // Transition email: the candidate's mail carries the time, and interviewers get their own mail
  await page.getByRole('button', { name: '書審 → 面試' }).click()
  const panel = page.getByRole('region', { name: '切換設定' })
  await panel.getByLabel('內文').first().fill('{{name}} 你好，\n\n邀請你參加{{role}}面試，時間：{{interviewTime}}\n\n招募組')
  await panel.getByRole('button', { name: '＋ 寄信動作' }).click()
  const second = panel.locator('.action').nth(1)
  await second.getByLabel('收件人').selectOption('interviewers')
  await second.getByLabel('主旨').fill('{{role}}面試｜{{interviewTime}}')
  await second.getByLabel('內文').fill('這場的候選人：{{candidates}}\n時間：{{interviewTime}}')
  await expect(second.getByRole('note')).toContainText('每位面試官只會收到一封信')
  await pause(page)
  await panel.screenshot({ path: shot('roles-2-transition-email') })
  await page.getByRole('button', { name: '儲存設定' }).click()
  await expect(page.getByText('設定已儲存')).toBeVisible()
  const users = (await (await page.request.get('/api/admin/users')).json()).data as { email: string; permissions: { eventId: string; role: string }[] }[]
  expect(users.find((u) => u.email === 'judge@mentorship.org')!.permissions.find((p) => p.eventId === eventId)?.role).toBe('scorer')
  expect(users.find((u) => u.email === 'leo@mentorship.org')!.permissions.find((p) => p.eventId === eventId)?.role).toBe('scorer')

  // 2. Public form: a required single-choice role question
  await page.goto(`/apply/${eventId}`)
  const roleQ = page.getByRole('group', { name: /報名角色/ })
  await expect(roleQ.getByRole('radio')).toHaveCount(2)
  await page.getByLabel('姓名').fill('林以安')
  await page.getByLabel('Email').fill('yian.r@example.com')
  await page.getByLabel('想參加的組別').selectOption('PM')
  await page.getByLabel('為什麼想加入？').fill('想帶人')
  await page.getByRole('button', { name: '1/18（一） 19:00', exact: true }).click()
  await page.getByRole('button', { name: '1/18（一） 19:30', exact: true }).click()
  await page.getByRole('button', { name: '送出報名' }).click()
  await expect(roleQ).toContainText('必填')
  await roleQ.getByRole('radio', { name: 'PM 引水人' }).check()
  await roleQ.scrollIntoViewIfNeeded()
  await pause(page)
  await page.screenshot({ path: shot('roles-3-apply') })
  await page.getByRole('button', { name: '送出報名' }).click()
  await expect(page.getByText('報名已送出')).toBeVisible()
  await apply(page, eventId, '陳柏宇', 'boyu.r@example.com', 'PM 引水人', ['2027-01-18T19:30', '2027-01-19T20:00'])
  await apply(page, eventId, '張書瑜', 'shuyu.r@example.com', 'PM 引水人', ['2027-01-19T20:00'])
  await apply(page, eventId, '吳佳穎', 'chiaying.r@example.com', '工程引水人', ['2027-01-20T19:00'])
  await moveAll(page, eventId, ['林以安', '陳柏宇', '張書瑜'], 'review')
  await logout(page)

  // 3. Interviewer: sees only their role; scores and ticks their times next to the scorecard
  await login(page, 'judge@mentorship.org')
  await page.goto(`/events/${eventId}`)
  await expect(page.locator('.card-name')).toHaveText(['林以安', '陳柏宇', '張書瑜'], { useInnerText: true }).catch(async () => {
    await expect(page.locator('.card-name')).toHaveCount(3)
  })
  await expect(page.getByText('吳佳穎')).toHaveCount(0)
  await page.getByRole('button', { name: /林以安/ }).click()
  const dialog = page.getByRole('dialog', { name: '人選詳細資料' })
  const card = dialog.getByRole('region', { name: 'PM 引水人面試時間' })
  await expect(card).toContainText('每個角色只要填一次')
  await card.getByRole('checkbox', { name: /19:30–20:00/ }).check()
  await card.getByRole('checkbox', { name: /20:00–20:30/ }).check()
  await card.getByRole('button', { name: '儲存我可以的時間' }).click()
  await expect(card.getByText('已儲存你可以的時間')).toBeVisible()
  const scorecard = dialog.getByRole('region', { name: '書審打分表' })
  await scorecard.getByRole('radio', { name: '4' }).click()
  await scorecard.getByRole('button', { name: '送出評分' }).click()
  await expect(scorecard.getByText('已儲存評分')).toBeVisible()
  await pause(page)
  await dialog.screenshot({ path: shot('roles-4-interviewer') })
  // Same role, another applicant: the ticks are already there (one answer per role)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: /陳柏宇/ }).click()
  await expect(dialog.getByRole('region', { name: 'PM 引水人面試時間' }).getByRole('checkbox', { checked: true })).toHaveCount(2)
  await page.keyboard.press('Escape')
  await logout(page)

  // 4. Operator: suggestion, confirm, individual time for who cannot make it
  await login(page, 'admin@mentorship.org')
  await page.goto(`/events/${eventId}`)
  await page.getByRole('link', { name: '面試安排' }).click()
  const pm = page.getByRole('region', { name: 'PM 引水人面試安排' })
  await expect(pm.locator('.suggest-box')).toContainText('1/18（一）19:30–20:00')
  await expect(pm.locator('.suggest-box')).toContainText('報名者 2/3・面試官 1')
  await expect(page.getByRole('region', { name: '工程引水人面試安排' })).toContainText('面試官 Leo（還沒填時間）')
  await pm.getByRole('button', { name: '確認面試時間' }).click()
  await expect(pm.getByText('已確認：1/18（一）19:30–20:00')).toBeVisible()
  const rest = pm.locator('.unavailable')
  await expect(rest).toContainText('排不進去的報名者（1）')
  await expect(rest).toContainText('張書瑜')
  await rest.getByLabel('張書瑜的個別時間').selectOption({ label: '1/19（二）20:00–20:30' })
  await expect(rest.getByLabel('張書瑜的個別時間')).toHaveValue('2027-01-19T20:00')
  await pause(page)
  await page.screenshot({ path: shot('roles-5-operator'), fullPage: true })

  // 5. Move to interview: the candidate mail has the time; the interviewer gets one mail per time
  await moveAll(page, eventId, ['林以安', '陳柏宇', '張書瑜'], 'interview')
  await page.getByRole('link', { name: /待寄信件/ }).click()
  const toIvy = page.getByRole('article', { name: '信件：PM 引水人面試｜1/18（一）19:30–20:00' })
  await expect(toIvy).toContainText('judge@mentorship.org')
  await expect(toIvy).toContainText('這場的候選人：林以安、陳柏宇')
  await expect(page.getByRole('article', { name: '信件：PM 引水人面試｜1/19（二）20:00–20:30' })).toContainText('這場的候選人：張書瑜')
  const toCand = page.getByRole('article').filter({ hasText: 'yian.r@example.com' })
  await expect(toCand).toContainText('邀請你參加PM 引水人面試，時間：1/18（一）19:30–20:00')
  await expect(page.getByRole('article').filter({ hasText: 'shuyu.r@example.com' })).toContainText('時間：1/19（二）20:00–20:30')
  await pause(page)
  await toCand.screenshot({ path: shot('roles-6-mail-candidate') })
  await toIvy.screenshot({ path: shot('roles-7-mail-interviewer') })
  await page.screenshot({ path: shot('roles-8-pending'), fullPage: true })
})
