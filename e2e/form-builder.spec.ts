import { expect, type Page, test } from '@playwright/test'
import { eventId, login, pause } from './helpers.ts'

const TITLE = '第八屆曼陀號計畫－助理招募（demo）'
const FB = '妳／你的 Facebook 連結？'
const WHY = '為什麼想擔任曼陀號計畫的助理？'
const TEAM = '妳／你想擔任哪個組別的助理？'
const VOLUNTEER = '是否有擔任任何活動／讀書會或社群的志工經驗？'
const MESSAGE = '有什麼問題，或是想跟第八屆籌備團隊說的話？'

const builder = (page: Page) => page.getByRole('list', { name: '報名表題目' })
const card = (page: Page, label: string) => builder(page).locator(`.fb-card[data-label="${label}"]`)
const active = (page: Page) => builder(page).locator('.fb-card.is-active')
type Ev = Record<string, unknown> & { id: string; title: string }

/** Other specs fill the demo form by its original questions, so put it back after this one rearranges it. */
async function restoreDemo(page: Page, original: Ev) {
  if (!(await page.request.get('/api/me')).ok()) await login(page, 'admin@mentorship.org')
  const { id, createdAt: _c, role: _r, candidateCount: _n, ...input } = original
  const res = await page.request.put(`/api/events/${id}`, { data: input })
  expect(res.ok()).toBe(true)
}

const order = (page: Page) => builder(page).locator('.fb-card').evaluateAll((els) => els.map((el) => el.getAttribute('data-label')))

test('報名表編輯器：卡片、拖拉／鍵盤排序、選項、複製、刪除、系統欄位、key 鎖定', async ({ page }) => {
  await login(page, 'admin@mentorship.org')
  const id = await eventId(page, TITLE)
  const original = ((await (await page.request.get('/api/events')).json()).data as Ev[]).find((e) => e.id === id)!
  try {
    await editForm(page, id)
  } finally {
    await restoreDemo(page, original)
  }
})

async function editForm(page: Page, id: string) {
  await page.getByRole('link', { name: new RegExp(TITLE) }).first().click()
  await page.getByRole('link', { name: '設定' }).click()
  await builder(page).scrollIntoViewIfNeeded()
  await pause(page, 1000)

  // System fields: badge, no delete / copy, type locked
  await card(page, '妳／你的名字是？').click()
  await expect(active(page).getByText('系統欄位', { exact: true })).toBeVisible()
  await expect(active(page).getByRole('button', { name: '刪除' })).toHaveCount(0)
  await expect(active(page).getByRole('button', { name: '複製' })).toHaveCount(0)
  await expect(active(page).getByLabel('題型')).toBeDisabled()
  // Section headings are not numbered, so question numbers match the public form
  await expect(card(page, '報名表單').locator('.fb-pos')).toHaveText('區段')
  await expect(card(page, FB).locator('.fb-pos')).toHaveText('第 3 題')
  await page.keyboard.press('Escape')
  await expect(active(page)).toHaveCount(0)
  await pause(page)

  // 1. Drag Facebook above Email (system fields can move too)
  const before = await order(page)
  expect(before.slice(0, 4)).toEqual(['妳／你的名字是？', 'Email', '報名表單', FB])
  await card(page, FB).locator('.fb-handle').dragTo(card(page, 'Email'), { targetPosition: { x: 40, y: 4 } })
  await expect.poll(() => order(page).then((o) => o.slice(0, 4))).toEqual(['妳／你的名字是？', FB, 'Email', '報名表單'])
  // Moving to the top disables that card's 上移; focus still stays on the moved card
  await card(page, FB).getByRole('button', { name: `上移「${FB}」` }).click()
  await expect.poll(() => order(page).then((o) => o[0])).toBe(FB)
  await expect(card(page, FB).locator(':focus')).toHaveCount(1)
  await pause(page, 1000)

  // 2. Keyboard: Alt+↑ moves the focused card, focus follows it; buttons do the same
  await card(page, WHY).click()
  await active(page).getByLabel('題目', { exact: true }).focus()
  await page.keyboard.press('Alt+ArrowUp')
  await expect.poll(async () => (await order(page)).indexOf(WHY)).toBe(before.indexOf(WHY) - 1)
  await expect(page.locator('[aria-live="polite"]')).toContainText(`已移到第 ${before.indexOf(WHY)} 個位置`)
  await page.keyboard.press('Alt+ArrowUp')
  await expect.poll(async () => (await order(page)).indexOf(WHY)).toBe(before.indexOf(WHY) - 2)
  await expect(active(page)).toHaveAttribute('data-label', WHY)
  await card(page, WHY).getByRole('button', { name: `下移「${WHY}」` }).click()
  await expect.poll(async () => (await order(page)).indexOf(WHY)).toBe(before.indexOf(WHY) - 1)
  await pause(page, 1000)

  // 3. New multi-select inserted right after the selected card, with option editing
  await card(page, TEAM).click()
  await active(page).getByRole('button', { name: '在這題後面新增題目' }).click()
  const teamIndex = (await order(page)).indexOf(TEAM)
  await expect(active(page)).toHaveAttribute('data-label', '未命名問題')
  await expect.poll(async () => (await order(page)).indexOf('未命名問題')).toBe(teamIndex + 1)
  await active(page).getByLabel('題目', { exact: true }).fill('可以參加哪幾場說明會？')
  await active(page).getByLabel('題型').selectOption('checkboxes')
  await active(page).getByLabel('選項 1', { exact: true }).fill('1/5 線上場')
  await active(page).getByLabel('選項 1', { exact: true }).press('Enter')
  await expect(active(page).getByLabel('選項 2', { exact: true })).toBeFocused()
  await active(page).getByLabel('選項 2', { exact: true }).fill('1/7 實體場')
  await active(page).getByRole('button', { name: '新增選項' }).click()
  await active(page).getByLabel('選項 3', { exact: true }).fill('都不行')
  await active(page).getByRole('button', { name: '上移選項 2' }).click()
  await expect(active(page).getByLabel('選項 1', { exact: true })).toHaveValue('1/7 實體場')
  await active(page).getByRole('button', { name: '刪除選項 3' }).click()
  await expect(active(page).getByLabel(/^選項 \d$/)).toHaveCount(2)
  await active(page).getByRole('switch', { name: '必填' }).click()
  await expect(active(page).getByRole('switch', { name: '必填' })).toBeChecked()
  // New question's key is editable even though the event already has applicants
  await active(page).getByText('進階設定').click()
  await expect(active(page).getByLabel('信件變數名稱（key）')).toBeEditable()
  await pause(page, 1000)

  // 4. Saved keys are locked once people have applied
  await card(page, MESSAGE).click()
  await active(page).getByText('進階設定').click()
  await expect(active(page).getByLabel('信件變數名稱（key）')).toBeDisabled()
  await expect(active(page).getByText('已有報名資料')).toBeVisible()

  // 5. Copy a question: lands right after it, becomes the selected card
  await active(page).getByRole('button', { name: '複製' }).click()
  const afterCopy = await order(page)
  expect(afterCopy.filter((l) => l === MESSAGE)).toHaveLength(2)
  expect(afterCopy.indexOf(MESSAGE) + 1).toBe(afterCopy.lastIndexOf(MESSAGE))
  await active(page).getByLabel('題目', { exact: true }).fill('還有其他想說的嗎？')
  await pause(page, 800)

  // 6. Delete with undo, then delete for real
  await card(page, VOLUNTEER).click()
  await active(page).getByRole('button', { name: '刪除' }).click()
  await expect(card(page, VOLUNTEER)).toHaveCount(0)
  await expect(page.getByRole('button', { name: '復原' })).toBeFocused()
  await page.getByRole('button', { name: '復原' }).click()
  await expect(card(page, VOLUNTEER)).toHaveCount(1)
  await card(page, VOLUNTEER).click()
  await active(page).getByRole('button', { name: '刪除' }).click()
  await expect(card(page, VOLUNTEER)).toHaveCount(0)
  await pause(page, 800)

  // 7. Save, then the public form follows the new order
  const expected = (await order(page)).filter((l) => l !== '報名表單')
  await page.getByRole('button', { name: '儲存設定' }).click()
  await expect(page.getByText('設定已儲存')).toBeVisible()
  // The public form needs no login; staying signed in saves restoreDemo a login (codes are capped per email per hour).

  await page.goto(`/apply/${id}`)
  await expect(page.getByRole('heading', { name: TITLE })).toBeVisible()
  const publicOrder = await page.locator('.apply .field-label').evaluateAll((els) => els.map((el) => el.firstChild?.textContent ?? ''))
  expect(publicOrder).toEqual(expected)
  await page.getByRole('group', { name: /可以參加哪幾場說明會/ }).scrollIntoViewIfNeeded()
  await expect(page.getByRole('group', { name: /可以參加哪幾場說明會/ }).getByLabel('1/5 線上場')).toBeVisible()
  await pause(page, 1500)
}
