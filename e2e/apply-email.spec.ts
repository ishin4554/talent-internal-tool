import { existsSync, readFileSync } from 'node:fs'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { eventId, login, logout, pause } from './helpers.ts'

const SOURCE = '第九屆引水人招募'
// Own copy of the seeded event, so the applicants added here never change counts other specs rely on.
const TITLE = '引水人招募（報名信示範）'
const APPLICANT = 'auto-confirm@example.com'
/** Optional evidence screenshots: SHOT_DIR=../shots pnpm e2e apply-email */
const shot = async (target: Page | Locator, name: string) => {
  if (!process.env.SHOT_DIR) return
  const path = `${process.env.SHOT_DIR}/min65-${name}.png`
  await ('goto' in target ? target.screenshot({ path, fullPage: true }) : target.screenshot({ path }))
}
/** Mail the API wrote for `to` (E2E has no SMTP, so sent mail is appended to e2e-mail.jsonl and recorded as logged). */
const mailTo = (to: string) =>
  existsSync('e2e-mail.jsonl')
    ? readFileSync('e2e-mail.jsonl', 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((m) => m.to === to)
    : []

async function fillForm(page: Page, id: string, name: string, email: string) {
  await page.goto(`/apply/${id}`)
  await page.getByLabel('姓名').fill(name)
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('想參加的組別').selectOption('工程')
  await page.getByLabel('為什麼想加入？').fill('想試試看帶人。')
  await page.getByRole('button', { name: '送出報名' }).click()
}

async function applyAs(page: Page, id: string, name: string) {
  await fillForm(page, id, name, APPLICANT)
  await expect(page.getByText('報名已送出')).toBeVisible()
}

test('報名送出時自動寄信：設定、預覽、送出後直接寄、重複報名不再寄', async ({ page }) => {
  await login(page, 'admin@mentorship.org')
  const copy = await page.request.post(`/api/events/${await eventId(page, SOURCE)}/duplicate`, { data: { copyMembers: false } })
  const { id, createdAt: _c, ...config } = (await copy.json()).data
  expect((await page.request.put(`/api/events/${id}`, { data: { ...config, title: TITLE, status: 'open' } })).ok()).toBe(true)

  // 1. Settings: switch on, the confirmation template and its preview appear
  await page.goto(`/events/${id}/settings`)
  const box = page.getByRole('region', { name: '報名送出時寄信' })
  await box.scrollIntoViewIfNeeded()
  const toggle = box.getByRole('switch', { name: '報名送出時自動寄信' })
  await expect(toggle).not.toBeChecked()
  await pause(page)
  await toggle.check()
  await expect(box.getByLabel('主旨')).toHaveValue('{{event}}｜已收到你的報名')
  const preview = box.getByLabel('信件預覽')
  await expect(preview.getByText(`${TITLE}｜已收到你的報名`)).toBeVisible()
  await expect(preview.getByText('王小明 你好')).toBeVisible()

  // 2. A form answer in the applicant email is flagged and left empty; the HR notification may use it.
  //    A bad HR address blocks saving.
  await box.getByLabel('內文').fill('{{name}} 你好，\n\n已收到你報名{{event}}（{{track}} 組），我們會再通知你。\n\n招募組')
  await expect(box.getByRole('note')).toHaveText('寄給報名者本人的信不會帶入 {{track}}，寄出時會是空白。')
  await expect(preview.getByText('已收到你報名引水人招募（報名信示範）（ 組）')).toBeVisible()
  await shot(box, 'blocked-var')
  await box.getByLabel('內文').fill('{{name}} 你好，\n\n已收到你報名{{event}}，我們會再通知你。\n\n招募組')
  await expect(box.getByRole('note')).toHaveCount(0)
  await box.getByRole('button', { name: '＋ 寄信動作' }).click()
  await box.getByLabel('內文').nth(1).fill('{{name}}（{{email}}）報名了 {{track}} 組。')
  await expect(preview.getByText('王小明（applicant@example.com）報名了 「想參加的組別」 組。')).toBeVisible()
  await box.getByLabel('指定 Email').fill('hr-at-example')
  await page.getByRole('button', { name: '儲存設定' }).click()
  await expect(page.getByRole('alert')).toContainText('寄信動作的收件人 Email 格式不正確')
  await box.getByLabel('指定 Email').fill('hr@example.com')
  await expect(preview.getByText('hr@example.com')).toBeVisible()
  await pause(page, 1000)
  await shot(box, 'settings')
  await shot(preview, 'preview')
  await page.getByRole('button', { name: '儲存設定' }).click()
  await expect(page.getByText('設定已儲存')).toBeVisible()
  await logout(page)

  // 3a. An address a mailer could read as several recipients is refused on the form
  for (const spoof of ['a@x.com,b@y.com', '"x" <a@b.cd>', 'a@b.cd;x']) {
    await fillForm(page, id, '林自動', spoof)
    await expect(page.getByText('Email 格式不正確')).toBeVisible()
  }
  await shot(page, 'spoofed-email')

  // 3b. Apply with a link in the name: the confirmation goes out right away without the link; HR sees everything
  await applyAs(page, id, '林自動 https://evil.example/pay')
  await expect.poll(() => mailTo(APPLICANT).length).toBe(1)
  expect(mailTo(APPLICANT)[0].subject).toBe(`${TITLE}｜已收到你的報名`)
  expect(mailTo(APPLICANT)[0].text).toContain('林自動 你好')
  expect(mailTo(APPLICANT)[0].text).not.toContain('evil')
  await expect.poll(() => mailTo('hr@example.com').length).toBe(1)
  expect(mailTo('hr@example.com')[0].text).toBe(`林自動 https://evil.example/pay（${APPLICANT}）報名了 工程 組。`)
  await pause(page)

  // 4. Same email applies again: accepted, but no second email
  await applyAs(page, id, '林自動')
  await pause(page, 1500)
  expect(mailTo(APPLICANT)).toHaveLength(1)

  // 5. Mail log shows the confirmation (logged: no mail service in E2E); nothing waits for review
  await login(page, 'admin@mentorship.org')
  await page.goto(`/events/${id}/outbox`)
  const item = page.locator('details.mail', { hasText: `寄給 ${APPLICANT}` })
  await expect(item).toHaveCount(1)
  await expect(item).toContainText('僅記錄（未設定寄信服務）')
  await item.locator('summary').click()
  await expect(item).toContainText('林自動 你好，')
  await expect(item).not.toContainText('evil')
  await pause(page, 1000)
  await shot(page, 'outbox')
  await page.goto(`/events/${id}/pending`)
  await expect(page.getByText(APPLICANT)).toHaveCount(0)

})
