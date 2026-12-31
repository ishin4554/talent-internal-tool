# 曼陀號招募台

Mentorship 內部招募管理工具：招募事件設定、報名表、Pipeline 看板與名單、階段打分表、權限管理。

## 開發

```bash
pnpm install
DB_PATH=demo.db pnpm seed       # 示範資料：admin@mentorship.org / op@mentorship.org / judge@mentorship.org
DB_PATH=demo.db pnpm dev        # API :8787 + Web :5173
pnpm test                        # unit + API integration (vitest，SQLite)
pnpm test:firestore              # 同一套測試跑在 Firestore emulator（需要 Java）
pnpm e2e                         # Playwright，會錄影到 test-results/
pnpm e2e:firestore               # E2E 跑在 Firestore emulator
```

本機預設用 SQLite（`DB_PATH`）；`DATA_STORE=firestore` 改用 Firestore（有 `FIRESTORE_EMULATOR_HOST` 就連 emulator）。
`ADMIN_EMAIL=you@x.org` 啟動時建立第一位管理員：每個資料庫只做一次，之後刪掉或降權都不會被重建（已存在的帳號不動）。

## 架構

| 目錄 | 內容 |
|---|---|
| `shared/` | 純函式 domain：權限、狀態切換＋寄信模板、報名表驗證、打分彙總、篩選、事件設定驗證 |
| `server/` | Hono API；`repo.ts` 是儲存介面，`repoSqlite.ts`（本機 / E2E）與 `repoFirestore.ts`（正式）兩個實作，聚合以 JSON 存放 |
| `api/` | Vercel Function 入口（只用 Firestore），`vercel.json` 把 `/api/*` 導到這裡 |
| `src/` | React SPA（看板、名單、詳細面板、設定、權限管理、公開報名頁 `/apply/:eventId`） |

## 尚未接上（刻意保留）

## 登入與寄信

- 登入：Email 一次性登入碼。6 位數、10 分鐘有效；登入碼綁定申請的瀏覽器（HttpOnly cookie），錯 5 次作廢。
  同一 Email 每分鐘最多寄一次、每小時最多 10 組碼、每小時最多錯 25 次。不論 Email 是否開通，回應內容與時間都一樣。
- 狀態切換信不會立即寄出：移動人選後信件進「待寄出」，operator 在事件的「待寄信件」頁確認（可編輯、逐封或批次寄出、取消、刪除）才寄。
  寄出後記錄寄出時間；寄送失敗的信會留在「待寄信件」並顯示原因，可修改後重寄。已寄出的信不能刪除。登入碼仍然直接寄。
- 寄信服務用 SMTP，任何供應商都可以（Gmail / SES / Resend / Mailgun…）：

| 環境變數 | 說明 |
|---|---|
| `SMTP_URL` | 例如 `smtps://user:pass@smtp.example.com:465`。設定後登入碼與狀態切換信會真的寄出 |
| `MAIL_FROM` | 寄件者，例如 `曼陀號招募組 <recruit@example.org>`（有 `SMTP_URL` 時必填） |
| `MAIL_FILE` | 沒有 SMTP 時，把信寫進這個 JSONL 檔（E2E 用） |
| `OTP_SECRET` | 登入碼雜湊用的密鑰；不設的話每次重啟都會隨機產生（未用的登入碼失效） |

沒有設定 `SMTP_URL` 時不會寄出任何信：登入碼印在 API 的終端機（或 `MAIL_FILE`），伺服器只聽 127.0.0.1。

## 上線（Vercel + Firestore）

正式環境：前端與 `/api` 都在 Vercel（Function region `hnd1`），資料在 Firestore（`asia-east1`）。

| 環境變數（Vercel） | 說明 |
|---|---|
| `ADMIN_EMAIL` | 第一位管理員；每個資料庫只建立一次（Firestore `meta/bootstrap` 記錄），之後刪掉不會被冷啟動重建 |
| `SMTP_URL` / `MAIL_FROM` | 必填，正式環境不允許「只印在 log」；只有設了下面的固定測試登入時可以先不設（此時所有寄信都會失敗並記成 failed） |
| `FIXED_LOGIN_EMAIL` / `FIXED_LOGIN_CODE` | 選填、要一起設。還沒接寄信服務時的測試登入：只有這個 Email 申請登入碼時會拿到這組 6 位數固定碼（不寄信），其他帳號照常；仍受每組碼 5 次、每小時上限等限制。接好 SMTP 後應移除 |
| `OTP_SECRET` | 必填、至少 32 字元（`openssl rand -hex 32`）；多個 instance 要共用同一把 |
| `GCP_SERVICE_ACCOUNT_JSON` | service account 金鑰 JSON（或其 base64） |
| `FIRESTORE_DATABASE_ID` | 選填，預設 `(default)` |

缺任何必填變數，Function 啟動時直接報錯並列出缺哪些。

```bash
P=<gcp-project-id>
gcloud services enable firestore.googleapis.com --project $P
gcloud firestore databases create --location=asia-east1 --project $P
gcloud iam service-accounts create talent-api --project $P
gcloud projects add-iam-policy-binding $P --member serviceAccount:talent-api@$P.iam.gserviceaccount.com --role roles/datastore.user
gcloud iam service-accounts keys create key.json --iam-account talent-api@$P.iam.gserviceaccount.com   # 貼進 Vercel 後刪掉
npx -y firebase-tools@15 deploy --only firestore:rules,firestore:indexes --project $P              # 規則：前端一律禁止直連
```
