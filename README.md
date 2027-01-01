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

## 可面試時段題

在設定的報名表新增一題，題型選「可面試時段」，設定日期範圍、每天的起訖時間和每格長度（15–120 分鐘，時間都是台灣時間）。

- 報名者填報名表時直接在格子上勾選可以面試的時段（點選、按住拖曳整塊選取，手機可用）。必填時至少要選 1 格；後端會擋下不在範圍內的時段。
- 事件的「時間調查」分頁（只有 operator 看得到）：每個時段的人數熱度表（點格子看是哪些人）、每個人可以的時段、還沒回答這題的名單。有多題時可以切換。
- 名單、人選詳細資料以合併過的區段顯示（例如「1/18（一）19:00–20:30」）；寄給指定 Email 的信可以用這題的 key 帶入同樣的文字；「報名送出時寄信」寄給報名者本人的那封不帶入（MIN-90）。
- 舊版（MIN-62）的「時間調查」狀態類型與專屬連結已移除；讀到舊設定時會當成一般狀態。信件還留著 `{{availabilityLink}}`／`{{availabilityDeadline}}` 的話，設定頁會提示移除。

## 招募角色與面試時間

一場招募可以同時招好幾個角色（設定 → 招募角色）。沒有設定角色的招募一切照舊，舊的「要招募誰」文字欄位保留。

- **角色與面試官**：每個角色直接選系統使用者當面試官（替這個角色打分的人）。被指定的人如果在這場招募沒有任何權限，儲存時自動給「打分者」權限（看得到、打得了分，但不能改設定）；已有的權限不變。管理員移除某人在這場的權限時，他也會從面試官名單移除，之後設定頁儲存不會再把權限給回去，要管理員重新開權限才能再指定。
- **報名角色題**：有角色時報名表自動出現必填、不能刪除的「報名角色」單選題，選項跟著角色名稱更新。報名時記下人選的角色（`roleId`）；有人報名的角色不能刪除。
- **先報名、後加角色**：在已經有報名者的招募加上角色時，沒有角色的報名者顯示「未指定」（只有 operator 看得到）。operator 可以在名單勾選多人批次指定角色（篩選「未指定」最快），或在詳細面板改單人的角色；指定後就納入該角色的時段彙整、面試安排和可見範圍。
- **可見範圍**：打分者只看得到、也只能替自己被指定的角色打分（名單、詳細資料、打分 API 都擋）。operator 與管理員看得到全部。
- **時段**：依角色把報名者在「可面試時段」題填的時段合起來（一場有多題時在招募角色選要用哪一題）。已經在結束狀態（例如錄取／未錄取）的人不算。
- **面試官填時間**：在人選詳細面板、打分表下方勾自己可以的時段；每個角色填一次就好。
- **面試安排**分頁（operator）：系統建議「至少 1 位面試官可以、可以的報名者最多」的時段（平手取面試官多的、再取較早的），操作者可以照用或改成別的時段，按「確認面試時間」才生效。一個角色只有一個面試時間；確認後列出沒勾這個時段的報名者給操作者參考（不能另設個別時間）。
- **換關信**：`{{interviewTime}}` 帶入該角色確認的面試時間，`{{role}}` 是人選的角色名稱（沒有角色的招募照舊帶入「要招募誰」）。收件人可以選「該角色的面試官」，信裡可用 `{{candidates}}`；同一個角色、同一個時段的人選陸續換關時，面試官的待寄信件會合併成一封（該信已被編輯或已寄出就另開一封）。
- 複製招募時角色一起複製；面試官是否複製跟著「一併複製成員」。

## 上線（Vercel + Firestore）

正式環境：前端與 `/api` 都在 Vercel（Function region `hnd1`），資料在 Firestore（`asia-east1`）。

| 環境變數（Vercel） | 說明 |
|---|---|
| `ADMIN_EMAIL` | 第一位管理員；每個資料庫只建立一次（Firestore `meta/bootstrap` 記錄），之後刪掉不會被冷啟動重建 |
| `SMTP_URL` | 必填，`smtps://user:pass@host:465` 或 `smtp://user:pass@host:587`（伺服器必須支援 STARTTLS，否則拒絕寄送，不會用明文送出密碼）；帳號密碼含特殊字元要 URL encode；不接受 `?參數`。登入只能靠寄出的登入碼，沒有其他後門 |
| `MAIL_FROM` | 必填，寄件者，例如 `曼陀號招募組 <recruit@example.org>`；要是 SMTP 帳號允許代發的地址 |
| `OTP_SECRET` | 必填、至少 32 字元（`openssl rand -hex 32`）；多個 instance 要共用同一把 |
| `GCP_SERVICE_ACCOUNT_JSON` | service account 金鑰 JSON（或其 base64） |
| `FIRESTORE_DATABASE_ID` | 選填，預設 `(default)` |

缺任何必填變數，Function 啟動時直接報錯並列出缺哪些（不會印出值）。

上線順序：先在 Vercel 設好 `SMTP_URL` / `MAIL_FROM` → 再部署 → 部署後刪掉舊的 `FIXED_LOGIN_EMAIL` / `FIXED_LOGIN_CODE`（程式已不讀，留著也不會生效）。反過來先部署會因缺 SMTP 變數讓 `/api` 全部失敗。

```bash
P=<gcp-project-id>
gcloud services enable firestore.googleapis.com --project $P
gcloud firestore databases create --location=asia-east1 --project $P
gcloud iam service-accounts create talent-api --project $P
gcloud projects add-iam-policy-binding $P --member serviceAccount:talent-api@$P.iam.gserviceaccount.com --role roles/datastore.user
gcloud iam service-accounts keys create key.json --iam-account talent-api@$P.iam.gserviceaccount.com   # 貼進 Vercel 後刪掉
npx -y firebase-tools@15 deploy --only firestore:rules,firestore:indexes --project $P              # 規則：前端一律禁止直連
```
