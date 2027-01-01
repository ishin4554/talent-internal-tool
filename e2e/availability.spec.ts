import { mkdirSync } from 'node:fs'
import { type Browser, expect, type Page, test, type TestInfo } from '@playwright/test'
import { defaultEventInput } from '../shared/defaults.ts'
import { login, pause } from './helpers.ts'

const TITLE = '第九屆面試時間調查（e2e）'
// Screenshots for review; SHOTS_DIR lets a run put them somewhere outside test-results (which each run wipes).
const SHOTS = process.env.SHOTS_DIR ?? 'test-results/shots'
const shot = (name: string) => `${SHOTS}/${process.env.E2E_STORE === 'firestore' ? 'firestore-' : ''}${name}.png`
const PEOPLE = [
  ['林以安', 'yian.t@example.com'],
  ['陳柏宇', 'boyu.t@example.com'],
  ['張書瑜', 'shuyu.t@example.com'],
] as const

async function applicantPage(browser: Browser, info: TestInfo, mobile: boolean): Promise<Page> {
  const viewport = mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 }
  const ctx = await browser.newContext({
    viewport, isMobile: mobile, hasTouch: mobile, recordVideo: { dir: info.outputDir, size: viewport },
  })
  return ctx.newPage()
}

async function linksByEmail(page: Page, eventId: string): Promise<Record<string, string>> {
  const mails = (await (await page.request.get(`/api/events/${eventId}/outbox`)).json()).data as { to: string; body: string; createdAt: string }[]
  // Newest first: the latest link per person wins.
  return Object.fromEntries([...mails].reverse().map((m) => [m.to, m.body.match(/https?:\/\/\S+\/availability\/[\w-]+/)?.[0] ?? '']))
}

async function drag(page: Page, from: string, to: string) {
  const a = (await page.getByRole('button', { name: from, exact: true }).boundingBox())!
  const b = (await page.getByRole('button', { name: to, exact: true }).boundingBox())!
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
  await page.mouse.down()
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 })
  await page.mouse.up()
}

test('時間調查：設定 → 移到調查階段寄出連結 → 報名者填寫（桌機、手機）→ 統計與詳細面板', async ({ page, browser }, info) => {
  mkdirSync(SHOTS, { recursive: true })
  await login(page, 'admin@mentorship.org')
  const created = await page.request.post('/api/events', { data: { ...defaultEventInput(), title: TITLE, status: 'open', headcount: 3 } })
  const eventId = (await created.json()).data.id as string
  for (const [name, email] of PEOPLE) {
    const res = await page.request.post(`/api/public/events/${eventId}/apply`, { data: { answers: { name, email, track: 'PM', motivation: '想帶人' } } })
    expect(res.status()).toBe(201)
  }
  const candidates = (await (await page.request.get(`/api/events/${eventId}/candidates`)).json()).data as { id: string; name: string }[]
  const idOf = (name: string) => candidates.find((c) => c.name === name)!.id
  for (const c of candidates) await page.request.post(`/api/candidates/${c.id}/move`, { data: { toStageId: 'review' } })

  // 1. Settings: add a 時間調查 stage, connect 書審 → 時間調查 (with the link in the email) and 時間調查 → 面試
  await page.goto(`/events/${eventId}/settings`)
  await page.getByRole('heading', { name: '招募流程' }).scrollIntoViewIfNeeded()
  await page.getByRole('button', { name: '新增狀態' }).click()
  const stagePanel = page.getByRole('region', { name: '狀態設定' })
  await stagePanel.getByLabel('狀態名稱').fill('時間調查')
  await stagePanel.getByLabel('狀態類型').selectOption('survey')
  const survey = stagePanel.getByRole('group', { name: '時間調查設定' })
  await expect(stagePanel.getByRole('heading', { name: '打分表' })).toHaveCount(0)
  await survey.getByLabel('開始日期').fill('2027-01-18')
  await survey.getByLabel('結束日期').fill('2027-01-22')
  await survey.getByLabel('每天從').fill('19:00')
  await survey.getByLabel('到', { exact: true }).fill('22:00')
  await survey.getByLabel('每格長度').selectOption('30')
  await expect(survey.locator('.survey-count')).toHaveText('共 5 天 × 每天 6 格 = 30 個時段')
  await stagePanel.getByLabel('新增切換到').selectOption({ label: '面試' })
  await page.getByRole('button', { name: '書審 狀態' }).click()
  await stagePanel.getByLabel('新增切換到').selectOption({ label: '時間調查' })
  const transition = page.getByRole('region', { name: '切換設定' })
  await transition.getByRole('button', { name: '＋ 寄信動作' }).click()
  await transition.getByLabel('主旨').fill('{{event}}｜面試時間調查')
  await transition.getByLabel('內文').fill('{{name}} 你好，\n\n請在 {{availabilityDeadline}} 前勾選可以面試的時間：\n{{availabilityLink}}\n\n招募組')
  await page.getByRole('button', { name: '時間調查 狀態' }).click()
  await expect(survey.getByText('信裡有連結')).toBeVisible()
  await pause(page)
  await page.locator('.wf-panel').screenshot({ path: shot('1-settings') })
  await page.getByRole('button', { name: '儲存設定' }).click()
  await expect(page.getByText('設定已儲存')).toBeVisible()

  // 2. Move 林以安 into the survey from the detail panel: the invitation with the link waits for review
  await page.getByRole('link', { name: 'Pipeline' }).click()
  await expect(page.locator('.lane[data-stage="時間調查"]').getByText('時間調查', { exact: true }).last()).toBeVisible()
  await page.locator('.lane[data-stage="書審"]').getByRole('button', { name: /林以安/ }).click()
  const panel = page.getByRole('dialog', { name: '人選詳細資料' })
  await panel.getByRole('button', { name: /^時間調查/ }).click()
  await expect(panel.getByText('1 封信待寄出，請到「待寄信件」確認後寄出')).toBeVisible()
  await expect(panel.getByRole('heading', { name: '可面試時間' })).toBeVisible()
  await expect(panel.getByText('還沒填寫')).toBeVisible()
  await page.keyboard.press('Escape')
  const surveyId = await stageIdOf(page, eventId, '時間調查')
  for (const name of ['陳柏宇', '張書瑜']) await page.request.post(`/api/candidates/${idOf(name)}/move`, { data: { toStageId: surveyId } })
  await page.getByRole('link', { name: /待寄信件/ }).click()
  await expect(page.getByRole('article', { name: `信件：${TITLE}｜面試時間調查` }).first()).toContainText('/availability/')
  const links = await linksByEmail(page, eventId)
  expect(Object.keys(links).sort()).toEqual(PEOPLE.map(([, e]) => e).sort())

  // 3. Applicant on desktop: drag a block, click one more, submit, come back and still see it
  const desk = await applicantPage(browser, info, false)
  await desk.goto(links['yian.t@example.com'])
  await expect(desk.getByRole('heading', { name: '面試時間調查' })).toBeVisible()
  await expect(desk.getByText('林以安 你好')).toBeVisible()
  await drag(desk, '1/18（一） 19:00', '1/19（二） 20:00')
  await desk.getByRole('button', { name: '1/20（三） 21:30', exact: true }).click()
  await expect(desk.locator('.slot.on')).toHaveCount(7)
  await expect(desk.locator('.slot-summary')).toContainText('1/18（一） 19:00–20:30')
  await expect(desk.locator('.slot-summary')).toContainText('1/20（三） 21:30–22:00')
  await desk.getByRole('button', { name: '送出' }).click()
  await expect(desk.getByRole('status')).toContainText('已儲存')
  await pause(desk)
  await desk.screenshot({ path: shot('2-applicant-desktop'), fullPage: true })
  await desk.reload()
  await expect(desk.locator('.slot.on')).toHaveCount(7)
  // Change before the deadline: drag over a picked slot removes the block
  await drag(desk, '1/19（二） 19:00', '1/19（二） 20:00')
  await expect(desk.locator('.slot.on')).toHaveCount(4)
  await desk.getByRole('button', { name: '儲存修改' }).click()
  await expect(desk.getByRole('status')).toContainText('已儲存')
  await desk.context().close()

  // 4. Applicant on a phone: tap slots
  const phone = await applicantPage(browser, info, true)
  await phone.goto(links['boyu.t@example.com'])
  await expect(phone.getByText('陳柏宇 你好')).toBeVisible()
  for (const slot of ['1/18（一） 19:00', '1/18（一） 19:30', '1/21（四） 20:00']) await phone.getByRole('button', { name: slot, exact: true }).tap()
  await expect(phone.locator('.slot.on')).toHaveCount(3)
  await phone.getByRole('button', { name: '送出' }).tap()
  await expect(phone.getByRole('status')).toContainText('已儲存')
  await pause(phone)
  await phone.screenshot({ path: shot('3-applicant-mobile'), fullPage: true })
  // Someone else's link cannot be reached by editing the URL
  await phone.goto(links['boyu.t@example.com'].replace(/[\w-]{6}$/, 'xxxxxx'))
  await expect(phone.getByRole('alert')).toContainText('連結無效')
  await phone.context().close()

  // 5. Operator statistics: heat table, who can make a slot, who has not answered
  await page.getByRole('link', { name: '時間調查', exact: true }).click()
  await expect(page.locator('.stats-line')).toContainText('2 人已填，1 人還沒填')
  await page.getByRole('button', { name: '1/18（一） 19:00，2 人' }).click()
  const detail = page.locator('.heat-detail')
  await expect(detail).toContainText('2 人可以')
  await expect(detail.getByRole('button', { name: '林以安' })).toBeVisible()
  await expect(detail.getByRole('button', { name: '陳柏宇' })).toBeVisible()
  await expect(page.getByRole('button', { name: '1/20（三） 21:30，1 人' })).toBeVisible()
  const pending = page.locator('.stats-sec').filter({ hasText: '還沒填' })
  await expect(pending).toContainText('張書瑜')
  await pause(page)
  await page.screenshot({ path: shot('4-stats'), fullPage: true })

  // 6. Detail panel: a respondent's times; resend the link for the one who has not answered
  await detail.getByRole('button', { name: '林以安' }).click()
  await expect(panel.locator('.availability-sec')).toContainText('1/18（一） 19:00–20:30')
  await expect(panel.getByRole('button', { name: '複製連結' })).toBeVisible()
  await pause(page)
  await panel.screenshot({ path: shot('5-panel') })
  await page.keyboard.press('Escape')
  await pending.getByRole('button', { name: '張書瑜' }).click()
  await expect(panel.locator('.availability-sec')).toContainText('還沒填寫')
  await panel.getByRole('button', { name: '重新寄送連結' }).click()
  await expect(panel.getByRole('status')).toContainText('已產生新連結')
  const fresh = await linksByEmail(page, eventId)
  expect(fresh['shuyu.t@example.com']).not.toBe(links['shuyu.t@example.com'])
  const old = await page.request.get(`/api/public/availability/${links['shuyu.t@example.com'].split('/').at(-1)}`)
  expect(old.status()).toBe(404)
  await page.keyboard.press('Escape')

  // 7. With people in the stage, its type is locked (switching would drop the survey and its links)
  await page.getByRole('link', { name: '設定' }).click()
  await page.getByRole('button', { name: '時間調查 狀態' }).click()
  await expect(stagePanel.getByLabel('狀態類型')).toBeDisabled()
  await expect(stagePanel.getByText('還有 3 位人選在這個狀態，移走後才能改類型。')).toBeVisible()
  await pause(page, 1000)
})

async function stageIdOf(page: Page, eventId: string, name: string): Promise<string> {
  const ev = (await (await page.request.get(`/api/events/${eventId}`)).json()).data as { stages: { id: string; name: string }[] }
  return ev.stages.find((s) => s.name === name)!.id
}
