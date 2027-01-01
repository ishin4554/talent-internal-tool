import { mkdirSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { defaultEventInput } from '../shared/defaults.ts'
import type { FormField } from '../shared/types.ts'
import { login, pause } from './helpers.ts'

const TITLE = '第九屆先報名後加角色（e2e）'
const SHOTS = process.env.SHOTS_DIR ?? 'test-results/shots'
const shot = (name: string) => `${SHOTS}/${process.env.E2E_STORE === 'firestore' ? 'firestore-' : ''}${name}.png`
const when: FormField = {
  key: 'when', label: '可以面試的時段', type: 'availability', required: true,
  availability: { startDate: '2027-01-18', endDate: '2027-01-22', dayStart: '19:00', dayEnd: '21:00', slotMinutes: 30 },
}

test('已經有報名者的招募後來才加角色：未指定 → 名單批次指定、詳細面板改角色 → 納入面試安排', async ({ page }) => {
  mkdirSync(SHOTS, { recursive: true })
  await login(page, 'admin@mentorship.org')
  const created = await page.request.post('/api/events', {
    data: { ...defaultEventInput(), title: TITLE, status: 'open', headcount: 3, formFields: [...defaultEventInput().formFields, when] },
  })
  const eventId = (await created.json()).data.id as string
  // People apply before the event has roles
  const people: [string, string[]][] = [['林以安', ['2027-01-18T19:00']], ['陳柏宇', ['2027-01-18T19:00', '2027-01-18T19:30']], ['張書瑜', ['2027-01-19T20:00']]]
  for (const [name, slots] of people) {
    const res = await page.request.post(`/api/public/events/${eventId}/apply`, {
      data: { answers: { name, email: `${name.charCodeAt(0)}.late@example.com`, track: 'PM', motivation: '想帶人', when: slots } },
    })
    expect(res.status()).toBe(201)
  }
  // Then roles are added
  const ev = (await (await page.request.get(`/api/events/${eventId}`)).json()).data
  const { id: _i, createdAt: _c, role: _r, candidateCount: _n, ...input } = ev
  const roles = [{ id: 'r-pm', name: 'PM 引水人', interviewerIds: [] }, { id: 'r-eng', name: '工程引水人', interviewerIds: [] }]
  expect((await page.request.put(`/api/events/${eventId}`, { data: { ...input, roles } })).status()).toBe(200)

  // List: everyone shows 未指定; assign two at once
  await page.goto(`/events/${eventId}/list`)
  const bar = page.getByRole('region', { name: '批次指定角色' })
  await expect(bar).toContainText('有 3 人還沒有角色（未指定）')
  await expect(page.getByRole('row', { name: /林以安/ })).toContainText('未指定')
  await bar.getByRole('button', { name: '只看未指定' }).click()
  await page.getByLabel('選取 林以安').check()
  await page.getByLabel('選取 陳柏宇').check()
  await bar.getByLabel('要指定的角色').selectOption({ label: 'PM 引水人' })
  await pause(page)
  await page.screenshot({ path: shot('late-1-bulk') })
  await bar.getByRole('button', { name: '套用到 2 人' }).click()
  await expect(bar.getByText('已把 2 人設為「PM 引水人」')).toBeVisible()
  await expect(bar).toContainText('有 1 人還沒有角色')
  // The 未指定 filter now lists only the one left
  await expect(page.getByRole('row', { name: /張書瑜/ })).toBeVisible()
  await expect(page.getByRole('row', { name: /林以安/ })).toHaveCount(0)

  // Detail panel: set the last one's role
  await page.getByRole('row', { name: /張書瑜/ }).click()
  const dialog = page.getByRole('dialog', { name: '人選詳細資料' })
  await expect(dialog.getByLabel('人選的角色')).toHaveValue('')
  await expect(dialog).toContainText('指定角色後才會納入該角色的時段彙整和面試安排')
  await dialog.getByLabel('人選的角色').selectOption({ label: '工程引水人' })
  await expect(dialog.getByLabel('人選的角色')).toHaveValue('r-eng')
  await pause(page)
  await dialog.screenshot({ path: shot('late-2-panel') })
  await page.keyboard.press('Escape')
  await page.getByLabel('角色', { exact: true }).selectOption({ label: '全部角色' })
  await expect(page.getByRole('row', { name: /林以安/ })).toContainText('PM 引水人')
  await expect(bar).not.toContainText('還沒有角色')

  // They now count for their role's slots
  await page.getByRole('link', { name: '面試安排' }).click()
  const pm = page.getByRole('region', { name: 'PM 引水人面試安排' })
  await expect(pm).toContainText('2 位報名者')
  await pm.getByLabel('PM 引水人面試時間').selectOption({ label: '1/18（一）19:00–19:30　報名者 2/2・面試官 0' })
  await expect(page.getByRole('region', { name: '工程引水人面試安排' })).toContainText('1 位報名者')
  await pause(page)
  await page.screenshot({ path: shot('late-3-plan'), fullPage: true })
})
