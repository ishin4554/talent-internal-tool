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

## 登入與寄信

- 登入：Email 一次性登入碼。6 位數、10 分鐘有效；登入碼綁定申請的瀏覽器（HttpOnly cookie），錯 5 次作廢。
  同一 Email 每分鐘最多寄一次、每小時最多 10 組碼、每小時最多錯 25 次。不論 Email 是否開通，回應內容與時間都一樣。
- 寄信服務用 SMTP，任何供應商都可以（Gmail / SES / Resend / Mailgun…）：

| 環境變數 | 說明 |
|---|---|
| `SMTP_URL` | 例如 `smtps://user:pass@smtp.example.com:465`。設定後登入碼與狀態切換信會真的寄出 |
| `MAIL_FROM` | 寄件者，例如 `曼陀號招募組 <recruit@example.org>`（有 `SMTP_URL` 時必填） |
| `MAIL_FILE` | 沒有 SMTP 時，把信寫進這個 JSONL 檔（E2E 用） |
| `OTP_SECRET` | 登入碼雜湊用的密鑰；不設的話每次重啟都會隨機產生（未用的登入碼失效） |

沒有設定 `SMTP_URL` 時不會寄出任何信：登入碼印在 API 的終端機（或 `MAIL_FILE`），伺服器只聽 127.0.0.1。
