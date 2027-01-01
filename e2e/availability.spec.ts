import { mkdirSync } from 'node:fs'
import { type Browser, expect, type Page, test, type TestInfo } from '@playwright/test'
import { defaultEventInput } from '../shared/defaults.ts'
import { login, pause } from './helpers.ts'

const TITLE = '第九屆面試時段題（e2e）'
const QUESTION = '可以面試的時段'
// Screenshots for review; SHOTS_DIR lets a run put them somewhere outside test-results (which each run wipes).
const SHOTS = process.env.SHOTS_DIR ?? 'test-results/shots'
const shot = (name: string) => `${SHOTS}/${process.env.E2E_STORE === 'firestore' ? 'firestore-' : ''}${name}.png`

const builder = (page: Page) => page.getByRole('list', { name: '報名表題目' })
const active = (page: Page) => builder(page).locator('.fb-card.is-active')

async function applicantPage(browser: Browser, info: TestInfo, mobile: boolean): Promise<Page> {
  const viewport = mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 }
  const ctx = await browser.newContext({
    viewport, isMobile: mobile, hasTouch: mobile, recordVideo: { dir: info.outputDir, size: viewport },
  })
  return ctx.newPage()
}

async function drag(page: Page, from: string, to: string) {
  const a = (await page.getByRole('button', { name: from, exact: true }).boundingBox())!
  const b = (await page.getByRole('button', { name: to, exact: true }).boundingBox())!
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
  await page.mouse.down()
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 })
  await page.mouse.up()
}

async function fillBasics(page: Page, name: string, email: string) {
  await page.getByLabel('姓名').fill(name)
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('想參加的組別').selectOption('PM')
  await page.getByLabel('為什麼想加入？').fill('想帶人')
}

test('可面試時段題：編輯器設定 → 報名者填表勾時段（桌機、手機）→ 統計分頁 → 詳細面板', async ({ page, browser }, info) => {
  mkdirSync(SHOTS, { recursive: true })
  await login(page, 'admin@mentorship.org')
  const created = await page.request.post('/api/events', { data: { ...defaultEventInput(), title: TITLE, status: 'open', headcount: 3 } })
  const eventId = (await created.json()).data.id as string

  // 1. Form editor: add a question after the last one and make it a time question
  await page.goto(`/events/${eventId}/settings`)
  await builder(page).scrollIntoViewIfNeeded()
  await builder(page).locator('.fb-card').last().click()
  await active(page).getByRole('button', { name: '在這題後面新增題目' }).click()
  await active(page).getByLabel('題目', { exact: true }).fill(QUESTION)
  await active(page).getByLabel('題型').selectOption('availability')
  const settings = active(page).getByRole('group', { name: '時段設定' })
  await settings.getByLabel('開始日期').fill('2027-01-18')
  await settings.getByLabel('結束日期').fill('2027-01-22')
  await settings.getByLabel('每天從').fill('19:00')
  await settings.getByLabel('到', { exact: true }).fill('22:00')
  await settings.getByLabel('每格長度').selectOption('30')
  await expect(settings.locator('.survey-count')).toHaveText('共 5 天 × 每天 6 格 = 30 個時段（台灣時間）')
  // Bad settings are caught before saving
  await settings.getByLabel('到', { exact: true }).fill('18:00')
  await expect(settings.getByText(`「${QUESTION}」每天的結束時間要晚於開始時間`)).toBeVisible()
  await settings.getByLabel('到', { exact: true }).fill('22:00')
  await active(page).getByRole('switch', { name: '必填' }).click()
  await pause(page)
  await active(page).screenshot({ path: shot('1-editor') })
  await page.getByRole('button', { name: '儲存設定' }).click()
  await expect(page.getByText('設定已儲存')).toBeVisible()
  // Collapsed card shows the range
  await active(page).getByLabel('題目', { exact: true }).press('Escape')
  await expect(builder(page).locator(`.fb-card[data-label="${QUESTION}"]`)).toContainText('1/18（一）– 1/22（五），19:00–22:00，每格 30 分鐘')
  // The old stage type is gone from the workflow editor
  await page.getByRole('button', { name: '已報名 狀態' }).click()
  await expect(page.getByRole('region', { name: '狀態設定' }).getByLabel('狀態類型')).toHaveCount(0)

  // 2. Applicant on desktop: required check, then drag a block + click one more and submit
  const desk = await applicantPage(browser, info, false)
  await desk.goto(`/apply/${eventId}`)
  await fillBasics(desk, '林以安', 'yian.t@example.com')
  await desk.getByRole('button', { name: '送出報名' }).click()
  await expect(desk.getByRole('group', { name: new RegExp(QUESTION) })).toContainText('至少選一個時段')
  await drag(desk, '1/18（一） 19:00', '1/19（二） 20:00')
  await desk.getByRole('button', { name: '1/20（三） 21:30', exact: true }).click()
  await expect(desk.locator('.slot.on')).toHaveCount(7)
  await expect(desk.locator('.slot-picked')).toHaveText('已選：1/18（一）19:00–20:30、1/19（二）19:00–20:30、1/20（三）21:30–22:00')
  // Dragging over picked slots removes them
  await drag(desk, '1/19（二） 19:00', '1/19（二） 20:00')
  await expect(desk.locator('.slot.on')).toHaveCount(4)
  await pause(desk)
  await desk.screenshot({ path: shot('2-apply-desktop'), fullPage: true })
  await desk.getByRole('button', { name: '送出報名' }).click()
  await expect(desk.getByText('報名已送出')).toBeVisible()
  await desk.context().close()

  // 3. Applicant on a phone: tap slots
  const phone = await applicantPage(browser, info, true)
  await phone.goto(`/apply/${eventId}`)
  await fillBasics(phone, '陳柏宇', 'boyu.t@example.com')
  for (const slot of ['1/18（一） 19:00', '1/18（一） 19:30', '1/21（四） 20:00']) await phone.getByRole('button', { name: slot, exact: true }).tap()
  await expect(phone.locator('.slot.on')).toHaveCount(3)
  await phone.getByRole('group', { name: new RegExp(QUESTION) }).scrollIntoViewIfNeeded()
  await pause(phone)
  await phone.screenshot({ path: shot('3-apply-mobile'), fullPage: true })
  await phone.getByRole('button', { name: '送出報名' }).tap()
  await expect(phone.getByText('報名已送出')).toBeVisible()
  await phone.context().close()

  // Someone who applied before the question existed shows up as "not answered"
  const ev = (await (await page.request.get(`/api/events/${eventId}`)).json()).data
  const key = (ev.formFields as { key: string; label: string }[]).find((f) => f.label === QUESTION)!.key
  const { id: _i, createdAt: _c, role: _r, ...input } = ev
  await page.request.put(`/api/events/${eventId}`, { data: { ...input, formFields: input.formFields.map((f: { key: string }) => (f.key === key ? { ...f, required: false } : f)) } })
  const res = await page.request.post(`/api/public/events/${eventId}/apply`, { data: { answers: { name: '張書瑜', email: 'shuyu.t@example.com', track: 'PM', motivation: '想帶人' } } })
  expect(res.status()).toBe(201)

  // 4. Stats tab: heat table, who can make a slot, who has not answered, everyone's ranges
  await page.goto(`/events/${eventId}`)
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
  const everyone = page.locator('.stats-sec').filter({ hasText: '每個人可以的時段' })
  await expect(everyone).toContainText('1/18（一）19:00–20:30、1/20（三）21:30–22:00')
  await pause(page)
  await page.screenshot({ path: shot('4-stats'), fullPage: true })

  // 5. Detail panel: the answer as merged ranges
  await detail.getByRole('button', { name: '林以安' }).click()
  const panel = page.getByRole('dialog', { name: '人選詳細資料' })
  const answer = panel.locator('.answers div').filter({ hasText: QUESTION })
  await expect(answer.getByRole('listitem')).toHaveText(['1/18（一）19:00–20:30', '1/20（三）21:30–22:00'])
  await answer.scrollIntoViewIfNeeded()
  await pause(page)
  await panel.screenshot({ path: shot('5-panel') })
  await page.keyboard.press('Escape')

  // 6. List tab shows the ranges too
  await page.getByRole('link', { name: '名單' }).click()
  await expect(page.getByRole('row', { name: /陳柏宇/ })).toContainText('1/18（一）19:00–20:00、1/21（四）20:00–20:30')
  await pause(page, 1000)
})
