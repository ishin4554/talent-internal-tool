# 曼陀號招募台

Mentorship 內部招募管理工具：招募事件設定、報名表、Pipeline 看板與名單、階段打分表、權限管理。

## 開發

```bash
pnpm install
DB_PATH=demo.db pnpm seed       # 示範資料：admin@mentorship.org / op@mentorship.org / judge@mentorship.org
DB_PATH=demo.db pnpm dev        # API :8787 + Web :5173
pnpm test                        # unit + API integration (vitest)
pnpm e2e                         # Playwright，會錄影到 test-results/
```

首次上線：`ADMIN_EMAIL=you@x.org pnpm start:api` 會建立第一位管理員。

## 架構

| 目錄 | 內容 |
|---|---|
| `shared/` | 純函式 domain：權限、狀態切換＋寄信模板、報名表驗證、打分彙總、篩選、事件設定驗證 |
| `server/` | Hono API + `node:sqlite`；聚合以 JSON 存放 |
| `src/` | React SPA（看板、名單、詳細面板、設定、權限管理、公開報名頁 `/apply/:eventId`） |

## 尚未接上（刻意保留）

- **登入**：目前只有免密碼 Email 登入，且預設關閉；需 `AUTH_MODE=dev`（`pnpm dev` 已帶）才會開，並只聽 127.0.0.1、production 一律關閉。正式使用前需改成 SSO 或 Email OTP。
- **寄信**：狀態切換產生的信件寫入「寄信紀錄」（outbox），尚未接真正的寄信服務。
