import { expect, test, type Locator, type Page } from '@playwright/test'
import { eventId, login, logout, pause } from './helpers.ts'

const TITLE = '第八屆曼陀號計畫－助理招募（demo）'
/** Optional evidence screenshots: SHOT_DIR=../shots SHOT_TAG=after pnpm e2e markdown-jd */
const shot = async (target: Page | Locator, name: string) => {
  if (!process.env.SHOT_DIR) return
  const path = `${process.env.SHOT_DIR}/${process.env.SHOT_TAG ?? 'shot'}-${name}.png`
  await ('goto' in target ? target.screenshot({ path, fullPage: true }) : target.screenshot({ path }))
}

test('JD 支援 Markdown：公開報名頁渲染、設定頁預覽', async ({ page }) => {
  await login(page, 'admin@mentorship.org')
  const id = await eventId(page, TITLE)

  // 1. Settings: syntax hint, then preview shows the rendered JD
  await page.goto(`/events/${id}/settings`)
  const jd = page.getByLabel('JD', { exact: true })
  await expect(jd).toBeVisible()
  await expect(page.locator('#jd-hint')).toContainText('支援 Markdown')
  const toggle = page.getByRole('group', { name: 'JD 顯示方式' })
  await toggle.getByRole('button', { name: '預覽' }).click()
  const preview = page.locator('.jd-preview')
  await expect(preview.getByRole('heading', { name: '🚢 第八屆曼陀號計畫 助理招募' })).toBeVisible()
  await pause(page, 1000)
  // Tall viewport so the sticky save bar does not cover the section in the evidence shot.
  if (process.env.SHOT_DIR) await page.setViewportSize({ width: 1440, height: 1400 })
  await shot(page.locator('.settings-sec').first(), 'settings-preview')
  await toggle.getByRole('button', { name: '編輯' }).click()
  await expect(jd).toBeVisible()
  await logout(page)

  // 2. Public page: headings, nested + ordered lists, inline styles, quote, safe links
  await page.goto(`/apply/${id}`)
  const box = page.locator('.jd')
  await expect(box.getByRole('heading', { level: 2, name: '🚢 第八屆曼陀號計畫 助理招募' })).toBeVisible()
  await expect(box.getByRole('heading', { level: 3, name: '我們需要的助理' })).toBeVisible()
  await expect(box.locator('ul ul li')).toHaveText('開船日、期中、Demo Day 等實體活動')
  await expect(box.locator('ol > li')).toHaveCount(3)
  await expect(box.locator('em')).toHaveText('安心')
  await expect(box.locator('del')).toHaveText('等通知')
  await expect(box.locator('blockquote')).toContainText('不要求相關經驗')
  await expect(box.locator('hr')).toHaveCount(1)
  const site = box.getByRole('link', { name: '曼陀號計畫官網' })
  await expect(site).toHaveAttribute('target', '_blank')
  await expect(site).toHaveAttribute('rel', 'noopener noreferrer')
  await expect(box).not.toContainText('**')
  await expect(box).not.toContainText('##')
  await pause(page, 1200)
  await shot(page.locator('.apply'), 'apply')
})
