import { type Browser, expect, type Page, test } from '@playwright/test'
import { eventId, login, mailCount } from './helpers.ts'

// MIN-44: guards and feedback added after the UX review. Runs on the shared seeded store after recruit-flow.
test.describe.configure({ mode: 'serial' })

// The auth endpoint is rate limited per client; log each account in once and reuse its session cookies.
type Cookies = Awaited<ReturnType<ReturnType<Page['context']>['cookies']>>
const sessions = new Map<string, Cookies>()

async function signIn(browser: Browser, page: Page, email: string) {
  if (!sessions.has(email)) {
    const ctx = await browser.newContext()
    const p = await ctx.newPage()
    await login(p, email)
    sessions.set(email, await ctx.cookies())
    await ctx.close()
  }
  await page.context().addCookies(sessions.get(email)!)
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '招募事件' })).toBeVisible()
}

const panelOf = (page: Page) => page.getByRole('dialog', { name: '人選詳細資料' })
const confirmBox = (page: Page) => page.getByRole('alertdialog')

async function openEvent(browser: Browser, page: Page, email: string) {
  await signIn(browser, page, email)
  await page.goto(`/events/${await eventId(page)}`)
  await expect(page.locator('.board')).toBeVisible()
}

test('#1 設定沒存就離開會跳確認', async ({ browser, page }) => {
  await openEvent(browser, page, 'op@mentorship.org')
  await page.getByRole('link', { name: '設定' }).click()
  await page.getByLabel('事件名稱').fill('第九屆引水人招募（改）')
  await expect(page.getByText('有未儲存的修改')).toBeVisible()

  await page.getByRole('link', { name: 'Pipeline' }).click()
  await expect(confirmBox(page)).toContainText('有未儲存的修改')
  await confirmBox(page).getByRole('button', { name: '留下來繼續編輯' }).click()
  await expect(page.getByLabel('事件名稱')).toHaveValue('第九屆引水人招募（改）')

  await page.getByRole('link', { name: 'Pipeline' }).click()
  await confirmBox(page).getByRole('button', { name: '放棄修改並離開' }).click()
  await expect(page.locator('.board')).toBeVisible()
  await expect(page.getByRole('heading', { name: '第九屆引水人招募', exact: true })).toBeVisible()
})

test('#2 點流程裡的狀態，編輯區會出現在畫面內', async ({ browser, page }) => {
  await openEvent(browser, page, 'op@mentorship.org')
  await page.getByRole('link', { name: '設定' }).click()
  await page.getByRole('heading', { name: '招募流程' }).scrollIntoViewIfNeeded()
  await page.getByRole('button', { name: '面試 狀態' }).click()
  await expect(page.getByRole('region', { name: '狀態設定' })).toBeInViewport()
  await page.getByRole('button', { name: '面試 → 錄取' }).click()
  await expect(page.getByRole('region', { name: '切換設定' })).toBeInViewport()
})

test('#10 設定驗證錯誤會標在欄位上並捲過去', async ({ browser, page }) => {
  await openEvent(browser, page, 'op@mentorship.org')
  await page.getByRole('link', { name: '設定' }).click()
  const title = page.getByLabel('事件名稱')
  await title.fill('')
  await page.getByRole('button', { name: '儲存設定' }).click()
  await expect(title).toHaveAttribute('aria-invalid', 'true')
  await expect(title).toHaveAccessibleDescription('事件名稱必填')
  await expect(page.getByText('事件名稱必填', { exact: true }).first()).toBeVisible()
  await expect(title).toBeFocused()
  await expect(title).toBeInViewport()
  await title.fill('第九屆引水人招募')
  await expect(title).not.toHaveAttribute('aria-invalid', 'true')
})

test('#3 移到錄取前要確認，移動後按鈕短暫停用', async ({ browser, page }) => {
  await openEvent(browser, page, 'op@mentorship.org')
  // A non-final move goes through without asking, then the next buttons are locked briefly
  await page.locator('.lane[data-stage="書審"]').getByRole('button', { name: /張書瑜/ }).click()
  const panel = panelOf(page)
  await panel.getByRole('button', { name: /^面試/ }).click()
  await expect(panel.getByText('目前狀態：面試')).toBeVisible()
  await expect(panel.getByRole('button', { name: /^錄取/ })).toBeDisabled()
  await expect(panel.getByRole('button', { name: /^錄取/ })).toBeEnabled({ timeout: 3000 })

  // Final stage: asks first; cancelling keeps the candidate where they are
  await panel.getByRole('button', { name: /^錄取/ }).click()
  await expect(confirmBox(page)).toContainText('確定把「張書瑜」移到「錄取」？會產生 1 封待寄信。移動後無法移回。')
  await confirmBox(page).getByRole('button', { name: '取消' }).click()
  await expect(panel.getByText('目前狀態：面試')).toBeVisible()
  await expect(panel).toBeVisible()

  await panel.getByRole('button', { name: /^錄取/ }).click()
  await confirmBox(page).getByRole('button', { name: '確定移到「錄取」' }).click()
  await expect(panel.getByText('目前狀態：錄取')).toBeVisible()
  await page.keyboard.press('Escape')

  // Drag and drop onto a final lane asks too
  await page.locator('.lane[data-stage="書審"]').getByRole('button', { name: /黃冠廷/ }).click()
  await panel.getByRole('button', { name: /^面試/ }).click()
  await expect(panel.getByText('目前狀態：面試')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.locator('.lane[data-stage="面試"]').getByRole('button', { name: /黃冠廷/ }).dragTo(page.locator('.lane[data-stage="未錄取"]'))
  await expect(confirmBox(page)).toContainText('確定把「黃冠廷」移到「未錄取」？')
  await confirmBox(page).getByRole('button', { name: '取消' }).click()
  await expect(page.locator('.lane[data-stage="面試"]').getByRole('button', { name: /黃冠廷/ })).toBeVisible()
})

test('#15 一次寄出多封信前要確認', async ({ browser, page }) => {
  await openEvent(browser, page, 'op@mentorship.org')
  await page.getByRole('link', { name: /待寄信件/ }).click()
  await page.getByLabel(/全選/).check()
  const before = mailCount()
  await page.getByRole('button', { name: /寄出選取的 \d+ 封/ }).click()
  await expect(confirmBox(page)).toContainText(/確定寄出 \d+ 封信？寄出後無法收回。/)
  await confirmBox(page).getByRole('button', { name: '取消' }).click()
  await expect(confirmBox(page)).toHaveCount(0)
  expect(mailCount()).toBe(before)
  await expect(page.locator('.pending-mail').first()).toBeVisible()
})

test('#8 #6 #7 面試官：預設只看待我打分、打完才能送出、之前階段的打分表收起來', async ({ browser, page }) => {
  await openEvent(browser, page, 'judge@mentorship.org')
  const onlyMine = page.getByRole('checkbox', { name: '只看待我打分' })
  await expect(onlyMine).toBeChecked()
  await expect(page.locator('.lane[data-stage="已報名"] .card')).toHaveCount(0)
  await onlyMine.uncheck()
  await expect(page.locator('.lane[data-stage="已報名"] .card').first()).toBeVisible()
  await onlyMine.check()

  await page.getByRole('link', { name: '名單' }).click()
  await expect(page.getByRole('checkbox', { name: '只看待我打分' })).toBeChecked()
  await expect(page.locator('tbody tr', { hasText: '已報名' })).toHaveCount(0)
  await page.getByRole('link', { name: 'Pipeline' }).click()

  await page.locator('.lane[data-stage="面試"]').getByRole('button', { name: /黃冠廷/ }).click()
  const panel = panelOf(page)
  const current = panel.getByRole('region', { name: '面試打分表' })
  const send = current.getByRole('button', { name: '送出評分' })
  await expect(send).toBeDisabled()
  await expect(current.getByText(/還有 \d+ 項沒打/)).toBeVisible()
  const groups = current.getByRole('radiogroup')
  for (let i = 0; i < (await groups.count()); i++) await groups.nth(i).getByRole('radio', { name: '3' }).click()
  await expect(current.getByText(/還有 \d+ 項沒打/)).toHaveCount(0)
  await expect(send).toBeEnabled()

  // 書審 was an earlier stage: collapsed to a one-line summary until opened
  const earlier = panel.locator('details.scorecard-past', { hasText: '書審打分表' })
  await expect(earlier).toBeVisible()
  await expect(earlier.getByRole('button', { name: '送出評分' })).toBeHidden()
  await earlier.locator('summary').click()
  await expect(earlier.getByRole('radiogroup', { name: '動機與適配' })).toBeVisible()
  await page.keyboard.press('Escape')
})

test('#12 權限管理：改完顯示已更新，給管理員前要確認', async ({ browser, page }) => {
  await signIn(browser, page, 'admin@mentorship.org')
  await page.getByRole('link', { name: '權限管理' }).click()
  const row = page.locator('tr', { hasText: 'judge@mentorship.org' })
  await row.getByLabel('面試官 Ivy 在 第八屆曼陀號計畫－助理招募（demo） 的權限').selectOption('scorer')
  await expect(row.getByText('已更新')).toBeVisible()

  const isAdmin = page.getByLabel('面試官 Ivy 是管理員')
  await isAdmin.click()
  await expect(confirmBox(page)).toContainText('把「面試官 Ivy」設成管理員？')
  await confirmBox(page).getByRole('button', { name: '取消' }).click()
  await expect(isAdmin).not.toBeChecked()
})
