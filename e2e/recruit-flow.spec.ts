import { existsSync, readFileSync } from 'node:fs'
import { expect, type Page, test } from '@playwright/test'

const MAIL_FILE = 'e2e-mail.jsonl'

function mailCount(): number {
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

async function login(page: Page, email: string) {
  await page.goto('/')
  await page.getByLabel('Email').fill(email)
  const before = mailCount()
  await page.getByRole('button', { name: '寄送登入碼' }).click()
  await expect(page.getByRole('heading', { name: '輸入登入碼' })).toBeVisible()
  await page.getByLabel('6 位數登入碼').fill(await readNewCode(email, before))
  await page.getByRole('button', { name: '登入' }).click()
  await expect(page.getByRole('heading', { name: '招募事件' })).toBeVisible()
}

async function logout(page: Page) {
  await page.getByRole('button', { name: '登出' }).click()
}

async function eventId(page: Page): Promise<string> {
  const res = await page.request.get('/api/events')
  return (await res.json()).data[0].id
}

const pause = (page: Page, ms = 700) => page.waitForTimeout(ms)

test('招募事件完整流程：報名 → pipeline → 打分 → 設定 → 權限', async ({ page }) => {
  // 1. Admin sees the event list, grabs the public form link
  await login(page, 'admin@mentorship.org')
  const id = await eventId(page)
  await pause(page)
  await logout(page)

  // 2. An applicant (not logged in) fills the public form
  await page.goto(`/apply/${id}`)
  await expect(page.getByRole('heading', { name: '第九屆引水人招募' })).toBeVisible()
  await pause(page, 1000)
  await page.getByRole('button', { name: '送出報名' }).click()
  await expect(page.getByText('必填').first()).toBeVisible()
  await pause(page)
  await page.getByLabel('姓名').fill('周子晴')
  await page.getByLabel('Email').fill('tzuching@example.com')
  await page.getByLabel('想參加的組別').selectOption('設計')
  await page.getByLabel('工作年資').fill('5')
  await page.getByLabel('為什麼想加入？').fill('上一屆是學員，想換個角色帶人。')
  await expect(page.getByText('必填')).toHaveCount(0)
  await pause(page, 500)
  await page.getByRole('button', { name: '送出報名' }).click()
  await expect(page.getByText('報名已送出')).toBeVisible()
  await pause(page, 1000)
  await login(page, 'admin@mentorship.org')

  // 3. Pipeline kanban: new applicant appears; drag to 書審
  await page.getByRole('link', { name: /第九屆引水人招募/ }).first().click()
  const applied = page.locator('.lane[data-stage="已報名"]')
  const card = applied.getByRole('button', { name: /周子晴/ })
  await expect(card).toBeVisible()
  await pause(page)
  await card.dragTo(page.locator('.lane[data-stage="書審"]'))
  await expect(page.getByText('周子晴 已移到「書審」')).toBeVisible()
  await pause(page)

  // 4. Detail panel: score 書審, move to 面試 (queues invitation email)
  await page.locator('.lane[data-stage="書審"]').getByRole('button', { name: /周子晴/ }).click()
  const panel = page.getByRole('dialog', { name: '人選詳細資料' })
  await expect(panel.getByRole('heading', { name: '周子晴' })).toBeVisible()
  await panel.getByRole('radiogroup', { name: '動機與適配' }).getByRole('radio', { name: '4' }).click()
  await panel.getByLabel('評語').fill('動機明確')
  await panel.getByRole('button', { name: '送出評分' }).click()
  await expect(panel.getByText('已儲存評分')).toBeVisible()
  await pause(page)
  const mailsBeforeMove = mailCount()
  await panel.getByRole('button', { name: /^面試/ }).click()
  // Nothing is sent yet: the invitation waits in the review area.
  await expect(panel.getByText('1 封信待寄出，請到「待寄信件」確認後寄出')).toBeVisible()
  await expect(panel.getByText('第九屆引水人招募｜面試邀請')).toBeVisible()
  await expect(page.getByRole('link', { name: /待寄信件/ })).toContainText('1')
  expect(mailCount()).toBe(mailsBeforeMove)
  await pause(page, 1000)
  await page.keyboard.press('Escape')

  // 5. Filterable list
  await page.getByRole('link', { name: '名單' }).click()
  await page.getByLabel('想參加的組別').selectOption('工程')
  await expect(page.locator('tbody tr')).toHaveCount(2)
  await pause(page)
  await page.getByLabel('想參加的組別').selectOption('')
  await page.getByLabel('搜尋').fill('子晴')
  await expect(page.locator('tbody tr')).toHaveCount(1)
  await pause(page)

  // 6. Settings: workflow editor — click 面試 to add a criterion, click the 面試 → 錄取 arrow to edit its email
  await page.getByRole('link', { name: '設定' }).click()
  await page.getByRole('heading', { name: '招募流程' }).scrollIntoViewIfNeeded()
  await page.getByRole('button', { name: '面試 狀態' }).click()
  const stagePanel = page.getByRole('region', { name: '狀態設定' })
  await expect(stagePanel.getByRole('heading', { name: '「面試」狀態' })).toBeVisible()
  await stagePanel.getByRole('button', { name: '＋ 打分項目' }).click()
  await stagePanel.getByLabel('打分項目').last().fill('文化契合')
  await pause(page)
  await page.getByRole('button', { name: '面試 → 錄取' }).click()
  const transitionPanel = page.getByRole('region', { name: '切換設定' })
  await expect(transitionPanel.getByRole('heading', { name: '面試 → 錄取' })).toBeVisible()
  await transitionPanel.getByLabel('主旨').fill('{{event}}｜恭喜錄取')
  await pause(page)
  await page.getByRole('button', { name: '儲存設定' }).click()
  await expect(page.getByText('設定已儲存')).toBeVisible()
  await pause(page)

  // 7. Pending mail review: edit the invitation, then send the selected mail
  await page.getByRole('link', { name: /待寄信件/ }).click()
  const pending = page.getByRole('article', { name: '信件：第九屆引水人招募｜面試邀請' })
  await expect(pending.getByText('tzuching@example.com')).toBeVisible()
  await expect(pending.getByRole('button', { name: '周子晴' })).toBeVisible()
  await pending.getByRole('button', { name: '編輯' }).click()
  await pending.getByLabel('內文').fill('子晴你好，邀請你參加面試。')
  await pending.getByRole('button', { name: '儲存修改' }).click()
  await expect(pending.getByText('子晴你好，邀請你參加面試。')).toBeVisible()
  await pause(page)
  expect(mailCount()).toBe(mailsBeforeMove)
  await pending.getByRole('checkbox').check()
  await page.getByRole('button', { name: '寄出選取的 1 封' }).click()
  await expect(page.getByText('1 封信僅記錄（未設定寄信服務）')).toBeVisible()
  await expect(page.getByText('沒有待寄出的信件。')).toBeVisible()
  expect(mailCount()).toBe(mailsBeforeMove + 1)
  await pause(page)

  // 8. Outbox
  await page.getByRole('link', { name: '寄信紀錄' }).click()
  await expect(page.getByText('寄給 tzuching@example.com')).toBeVisible()
  await expect(page.getByText('僅記錄（未設定寄信服務）').first()).toBeVisible()
  await pause(page)

  // 9. Admin: add a new interviewer as scorer
  await page.getByRole('link', { name: '權限管理' }).click()
  await page.getByPlaceholder('姓名').fill('面試官 Leo')
  await page.getByPlaceholder('Email').fill('leo@mentorship.org')
  await page.getByRole('button', { name: '新增成員' }).click()
  await page.getByLabel('面試官 Leo 在 第九屆引水人招募 的權限').selectOption('scorer')
  await expect(page.getByLabel('面試官 Leo 在 第九屆引水人招募 的權限')).toHaveValue('scorer')
  await pause(page)
  await logout(page)

  // 10. Scorer: can score, cannot move or configure
  await login(page, 'leo@mentorship.org')
  await page.getByRole('link', { name: /第九屆引水人招募/ }).first().click()
  await expect(page.getByText('你只能打分')).toBeVisible()
  await expect(page.getByRole('link', { name: '設定' })).toHaveCount(0)
  await page.locator('.lane[data-stage="面試"]').getByRole('button', { name: /周子晴/ }).click()
  await expect(panel.getByRole('heading', { name: '移動到' })).toHaveCount(0)
  const interviewCard = panel.getByRole('region', { name: '面試打分表' })
  for (const [label, n] of [['溝通表達', '4'], ['相關經驗', '5'], ['投入時間', '3'], ['文化契合', '4']]) {
    await interviewCard.getByRole('radiogroup', { name: label }).getByRole('radio', { name: n }).click()
  }
  await interviewCard.getByRole('button', { name: '送出評分' }).click()
  await expect(interviewCard.getByText('已儲存評分')).toBeVisible()
  await expect(interviewCard.getByText(/平均 80 分，1 人評/)).toBeVisible()
  await pause(page, 1200)
})

test('沒有權限的成員看不到招募事件', async ({ page }) => {
  await login(page, 'admin@mentorship.org')
  await page.getByRole('link', { name: '權限管理' }).click()
  await page.getByPlaceholder('姓名').fill('路人')
  await page.getByPlaceholder('Email').fill('nobody@mentorship.org')
  await page.getByRole('button', { name: '新增成員' }).click()
  await expect(page.getByText('nobody@mentorship.org')).toBeVisible()
  await logout(page)
  await login(page, 'nobody@mentorship.org')
  await expect(page.getByText('你目前沒有任何招募事件的權限')).toBeVisible()
})

test('ADMIN_EMAIL 啟動時建立的管理員可以登入並管理權限', async ({ page }) => {
  await login(page, 'minw.contacts@gmail.com')
  await expect(page.getByRole('button', { name: '新增招募事件' })).toBeVisible()
  await pause(page)
  await page.getByRole('link', { name: '權限管理' }).click()
  const self = page.getByLabel('Admin 是管理員')
  await expect(self).toBeChecked()
  // the UI never lets an admin demote themself
  await expect(self).toBeDisabled()
  await expect(page.getByText('minw.contacts@gmail.com')).toBeVisible()
  await pause(page, 1200)
})
