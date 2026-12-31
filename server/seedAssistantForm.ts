import type { FormField } from '../shared/types.ts'

// Demo copy of the 8th cohort assistant recruiting Google Form (question types, options, help text, sections).
const TERMS = ['第一屆', '第二屆', '第三屆', '第四屆', '第五屆', '第六屆', '第七屆']
const TRACKS = [
  'Business 商業開發', 'Data Application 數據整合應用', 'Engineering 技術開發', 'Product Management 產品管理',
  'User Experience 使用者體驗設計', 'Marketing 行銷（第五屆）', 'Entrepreneurship 創業領導力（第一至四屆）',
  'Martech 行銷科技（第四屆）', 'Operation 企業營運（第一屆）',
]
const DAYS = ['2026/01/12（一）', '2026/01/13（二）', '2026/01/14（三）', '2026/01/15（四）', '2026/01/16（五）']
const SLOTS = DAYS.flatMap((d) => [`${d} 20:00-21:00`, `${d} 21:00-22:00`])

export const ASSISTANT_INTRO = `# 🚢 第八屆曼陀號計畫 助理招募

曼陀號計畫正在找一起出航的**助理夥伴**！
你會跟籌備團隊一起，讓學員們在 16 週裡*安心*專注在產品專案上。

---

## 我們需要的助理
- **活動組**：活動流程規劃、現場協助
  - 開船日、期中、Demo Day 等實體活動
- **宣傳/設計組**：社群貼文、視覺設計
- **官網組**：官網內容更新與維護

## 報名流程
1. 填寫這份報名表
2. 線上面試（約 30 分鐘）
3. ~~等通知~~ 1/20 前以 Email 通知結果 🎉

> 我們重視投入與溝通，不要求相關經驗。

有問題歡迎來信 [mentorship@example.com](mailto:mentorship@example.com)，或看看[曼陀號計畫官網](https://example.com/mentorship)。

**報名截止：2026/01/09（五）23:59**`

export const ASSISTANT_FIELDS: FormField[] = [
  { key: 'name', label: '妳／你的名字是？', type: 'text', required: true, system: true, description: '例如：王大明 / David Wang' },
  { key: 'email', label: 'Email', type: 'email', required: true, system: true },
  { key: 'facebook', label: '妳／你的 Facebook 連結？', type: 'text', required: true },
  { key: 'terms', label: '參與過哪屆曼陀號計畫？（可複選）', type: 'checkboxes', required: true, options: TERMS },
  { key: 'tracks', label: '當時參與的組別是？（可複選）', type: 'checkboxes', required: true, options: TRACKS },
  { key: 'roles', label: '當時擔任的角色是？（可複選）', type: 'checkboxes', required: true, options: ['航海士', '水手', '助教', '助理', '其他志工', '引水人'] },
  { key: 'volunteer', label: '是否有擔任任何活動／讀書會或社群的志工經驗？', type: 'text', required: true, description: '請簡單分享該活動性質或志工經驗內容。' },
  { key: 'team', label: '妳／你想擔任哪個組別的助理？', type: 'radio', required: true, options: ['活動組', '宣傳/設計組', '官網組'] },
  { key: 'why', label: '為什麼想擔任曼陀號計畫的助理？', type: 'text', required: true },
  { key: 'portfolio', label: '有沒有其他的簡歷或作品集幫助我們更了解妳／你？', type: 'text', required: true, description: '（請貼上 LinkedIn 或相關連結）' },
  { key: 'slots', label: '可配合的線上面試時間', type: 'checkboxes', required: true, options: SLOTS },
  { key: 'message', label: '有什麼問題，或是想跟第八屆籌備團隊說的話？', type: 'text', required: false },
  { key: 'confirm', label: '最後，請協助再次確認：', type: 'checkboxes', required: true, requireAll: true, options: ['我已確認可以全程協助行政工作', '我已了解助教在曼陀號計畫擔任的角色'] },
]

/** Google Form section 2 heading sits after the email field, before the questions. */
export const ASSISTANT_FORM: FormField[] = [
  ...ASSISTANT_FIELDS.slice(0, 2),
  { key: 'formSection', label: '報名表單', type: 'section', required: false },
  ...ASSISTANT_FIELDS.slice(2),
]

export const ASSISTANT_PEOPLE = [
  { name: '李若晴', email: 'roching@example.com', terms: ['第六屆', '第七屆'], tracks: ['Product Management 產品管理'], roles: ['水手', '助理'], team: '活動組', slots: [SLOTS[0], SLOTS[3]] },
  { name: '周品翰', email: 'pinhan@example.com', terms: ['第五屆'], tracks: ['Marketing 行銷（第五屆）'], roles: ['航海士'], team: '宣傳/設計組', slots: [SLOTS[5]] },
]
