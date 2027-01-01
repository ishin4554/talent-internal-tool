import { existsSync, readFileSync } from 'node:fs'
import { expect, type Page } from '@playwright/test'

const MAIL_FILE = 'e2e-mail.jsonl'

export function mailCount(): number {
  return existsSync(MAIL_FILE) ? readFileSync(MAIL_FILE, 'utf8').trim().split('\n').filter(Boolean).length : 0
}

/** Login codes are written to MAIL_FILE by the API (no SMTP in E2E); wait for the newest one. */
async function readNewCode(email: string, before: number): Promise<string> {
  let code = ''
  await expect
    .poll(() => {
      const lines = existsSync(MAIL_FILE) ? readFileSync(MAIL_FILE, 'utf8').trim().split('\n').slice(before) : []
      const mail = lines.filter(Boolean).map((l) => JSON.parse(l)).filter((m) => m.to === email).at(-1)
      code = mail?.text.match(/\b(\d{6})\b/)?.[1] ?? ''
      return code
    })
    .not.toBe('')
  return code
}

export async function login(page: Page, email: string) {
  await page.goto('/')
  await page.getByLabel('Email').fill(email)
  const before = mailCount()
  await page.getByRole('button', { name: '寄送登入碼' }).click()
  await expect(page.getByRole('heading', { name: '輸入登入碼' })).toBeVisible()
  await page.getByLabel('6 位數登入碼').fill(await readNewCode(email, before))
  await page.getByRole('button', { name: '登入' }).click()
  await expect(landing(page)).toBeVisible()
}

/** After login: the event list, or (someone who only scores one event, MIN-98) that event's review page. */
export const landing = (page: Page) => page.getByRole('heading', { name: '招募事件' }).or(page.locator('.review-page'))

export async function logout(page: Page) {
  await page.getByRole('button', { name: '登出' }).click()
}

/** Id of a seeded event by title (the seed creates more than one). */
export async function eventId(page: Page, title = '第九屆引水人招募'): Promise<string> {
  const res = await page.request.get('/api/events')
  return ((await res.json()).data as { id: string; title: string }[]).find((e) => e.title === title)!.id
}

export const pause = (page: Page, ms = 700) => page.waitForTimeout(ms)

