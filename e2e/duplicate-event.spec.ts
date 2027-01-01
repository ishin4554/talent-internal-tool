import { expect, type Page, test } from '@playwright/test'
import { eventId, login, logout, pause } from './helpers.ts'

const TITLE = '第八屆曼陀號計畫－助理招募（demo）'
const COPY = `${TITLE}（複本）`
// Renamed after copying (as users do), so other specs that pick events by the source title never hit the copy.
const RENAMED = '第九屆曼陀號計畫－助理招募'
const group = (name: RegExp) => ({ name })

async function getJson(page: Page, path: string) {
  return (await (await page.request.get(path)).json()).data
}

async function fillAssistantForm(page: Page, name: string, email: string) {
  await page.getByLabel('妳／你的名字是？').fill(name)
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('妳／你的 Facebook 連結？').fill('https://facebook.com/copy')
  await page.getByRole('group', group(/參與過哪屆/)).getByLabel('第七屆').check()
  await page.getByRole('group', group(/當時參與的組別/)).getByLabel('User Experience 使用者體驗設計').check()
  await page.getByRole('group', group(/當時擔任的角色/)).getByLabel('水手').check()
  await page.getByLabel('是否有擔任任何活動').fill('無')
  await page.getByRole('group', group(/想擔任哪個組別/)).getByLabel('活動組').check()
  await page.getByLabel('為什麼想擔任曼陀號計畫的助理？').fill('想幫忙')
  await page.getByLabel('有沒有其他的簡歷或作品集').fill('https://linkedin.com/in/copy')
  await page.getByRole('group', group(/可配合的線上面試時間/)).getByLabel('2026/01/12（一） 21:00-22:00').check()
  const confirm = page.getByRole('group', group(/請協助再次確認/))
  await confirm.getByLabel('我已確認可以全程協助行政工作').check()
  await confirm.getByLabel('我已了解助教在曼陀號計畫擔任的角色').check()
}

test('複製招募：設定完全相同、不含名單，新事件的報名不會跑到原事件', async ({ page }) => {
  await login(page, 'admin@mentorship.org')
  const sourceId = await eventId(page, TITLE)
  const source = await getJson(page, `/api/events/${sourceId}`)
  const sourceCandidates = await getJson(page, `/api/events/${sourceId}/candidates`)
  expect(sourceCandidates.length).toBeGreaterThan(0)

  // 1. Home: the row's 複製 asks first and says what is (not) copied
  await page.getByRole('button', { name: `複製「${TITLE}」` }).click()
  const dialog = page.getByRole('alertdialog')
  await expect(dialog.getByText('不會複製：報名名單')).toBeVisible()
  await expect(dialog.getByLabel('一併複製成員與角色')).toBeChecked()
  await pause(page, 1500)
  await dialog.getByRole('button', { name: '複製招募' }).click()

  // 2. Lands on the copy's settings: draft, same 12 questions (+ name / email), same workflow and mail
  await expect(page).toHaveURL(/\/events\/[^/]+\/settings$/)
  await expect(page.getByRole('heading', { name: COPY })).toBeVisible()
  const copyId = page.url().split('/').at(-2)!
  expect(copyId).not.toBe(sourceId)
  await expect(page.getByLabel('事件名稱')).toHaveValue(COPY)
  await expect(page.getByRole('navigation', { name: '招募事件' }).getByRole('link', { name: new RegExp(`${COPY.replace(/[()（）]/g, '.')}\\s*草稿`) })).toBeVisible()
  await expect(page.getByLabel('報名狀態')).toHaveValue('draft')
  await expect(page.getByRole('list', { name: '報名表題目' }).locator('.fb-card')).toHaveCount(source.formFields.length)
  expect(source.formFields.filter((f: { system?: boolean }) => !f.system)).toHaveLength(12)
  await page.getByRole('button', { name: '書審 → 面試' }).click()
  await expect(page.getByLabel('主旨')).toHaveValue('{{event}}｜面試邀請')
  await pause(page, 1500)

  const copy = await getJson(page, `/api/events/${copyId}`)
  expect(copy.formFields).toEqual(source.formFields)
  expect(copy.stages).toEqual(source.stages)
  expect(copy.transitions).toEqual(source.transitions)
  expect({ ...copy, id: 0, createdAt: 0, title: 0, status: 0 }).toEqual({ ...source, id: 0, createdAt: 0, title: 0, status: 0 })
  expect(await getJson(page, `/api/events/${copyId}/candidates`)).toEqual([])
  expect(await getJson(page, `/api/events/${copyId}/outbox`)).toEqual([])

  // 3. Empty pipeline in the copy
  await page.getByRole('link', { name: 'Pipeline' }).click()
  await expect(page.locator('.lane button')).toHaveCount(0)
  await pause(page)

  // 4. Rename the copy and open it for applications
  await page.getByRole('link', { name: '設定' }).click()
  await page.getByLabel('事件名稱').fill(RENAMED)
  await page.getByLabel('報名狀態').selectOption('open')
  await page.getByRole('button', { name: '儲存設定' }).click()
  await expect(page.getByText('設定已儲存')).toBeVisible()
  await logout(page)

  // 5. Apply to the copy
  await page.goto(`/apply/${copyId}`)
  await expect(page.getByRole('heading', { name: RENAMED })).toBeVisible()
  await fillAssistantForm(page, '複本報名者', 'copy-applicant@example.com')
  await pause(page)
  await page.getByRole('button', { name: '送出報名' }).click()
  await expect(page.getByText('報名已送出')).toBeVisible()
  await pause(page)

  // 6. The application is only in the copy
  await login(page, 'admin@mentorship.org')
  const srcAfter = await getJson(page, `/api/events/${sourceId}/candidates`)
  const copyAfter = await getJson(page, `/api/events/${copyId}/candidates`)
  expect(srcAfter.map((c: { email: string }) => c.email)).not.toContain('copy-applicant@example.com')
  expect(srcAfter).toHaveLength(sourceCandidates.length)
  expect(copyAfter.map((c: { email: string }) => c.email)).toEqual(['copy-applicant@example.com'])
  const row = (title: string) => page.locator('a.event-row').filter({ has: page.locator('strong', { hasText: new RegExp(`^${title.replace(/[()（）]/g, '.')}$`) }) })
  await row(RENAMED).click()
  await expect(page.locator('.lane[data-stage="已報名"]').getByRole('button', { name: /複本報名者/ })).toBeVisible()
  await pause(page)
  await page.goto('/')
  await row(TITLE).click()
  await expect(page.getByRole('heading', { name: TITLE, exact: true })).toBeVisible()
  await expect(page.locator('.lane[data-stage="已報名"]').getByRole('button', { name: /複本報名者/ })).toHaveCount(0)
  await pause(page, 1200)
})

test('admin 從設定頁複製、不帶成員；operator 和打分的人都沒有複製按鈕，也看不到複本', async ({ page }) => {
  await login(page, 'admin@mentorship.org')
  const sourceId = await eventId(page, '第九屆引水人招募')
  await page.goto(`/events/${sourceId}/settings`)
  await page.getByRole('button', { name: '複製「第九屆引水人招募」' }).click()
  const dialog = page.getByRole('alertdialog')
  await dialog.getByLabel('一併複製成員與角色').uncheck()
  await pause(page)
  await dialog.getByRole('button', { name: '複製招募' }).click()
  await expect(page.getByRole('heading', { name: '第九屆引水人招募（複本）' })).toBeVisible()
  const copyId = page.url().split('/').at(-2)!
  expect(await getJson(page, `/api/events/${copyId}/candidates`)).toEqual([])
  await page.getByLabel('事件名稱').fill('第十屆引水人招募')
  await page.getByRole('button', { name: '儲存設定' }).click()
  await expect(page.getByText('設定已儲存')).toBeVisible()
  await logout(page)

  // operator of the source: no 複製 anywhere, no access to the copy, API refuses
  await login(page, 'op@mentorship.org')
  await expect(page.locator('a.event-row strong', { hasText: '第九屆引水人招募' })).toBeVisible()
  await expect(page.locator('a.event-row strong', { hasText: '第十屆引水人招募' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^複製/ })).toHaveCount(0)
  await page.goto(`/events/${sourceId}/settings`)
  await expect(page.getByRole('heading', { name: '招募內容' })).toBeVisible()
  await expect(page.getByRole('button', { name: /^複製/ })).toHaveCount(0)
  const res = await page.request.post(`/api/events/${sourceId}/duplicate`, { data: { copyMembers: true } })
  expect(res.status()).toBe(403)
  await pause(page)
  await logout(page)

  await login(page, 'judge@mentorship.org')
  // Only one event to score: straight to its review page (MIN-98); the copy is not in the rail either
  await expect(page.locator('.review-page')).toBeVisible()
  await expect(page.locator('.rail-link span')).toHaveText(['第九屆引水人招募'])
  await expect(page.getByRole('button', { name: /^複製/ })).toHaveCount(0)
})
