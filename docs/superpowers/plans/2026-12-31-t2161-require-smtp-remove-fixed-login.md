# T-2161 Require SMTP in production, remove fixed test login — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Production login only works through a real emailed code: SMTP is mandatory and the `FIXED_LOGIN_*` bypass is gone from code and docs.

**Architecture:** `productionEnv()` (server/vercel.ts) becomes the single gate: it always requires `SMTP_URL` + `MAIL_FROM` and rejects a non-SMTP URL without echoing it. `api/index.ts` always builds `createSmtpMailer`. The `FixedLogin` type and its plumbing (app options, Hono env var, auth route branch) are deleted; `createDisabledMailer` loses its only caller and is deleted.

**Tech Stack:** Hono, nodemailer, vitest, TypeScript (tsc --noEmit).

**Spec:** card T-2161 (SMTP via Vercel env, remove FIXED_LOGIN_*, verify GCP project; no push / no prod changes).

## Global Constraints

- No credential values in the repo; README lists variable names and formats only.
- Error messages must not echo env values (SMTP_URL contains the password).
- Do not touch Vercel / GCP configuration.

## Review Focus

- `SMTP_URL` set to a non-SMTP value (e.g. `https://…`, or a bare host) → fail fast at cold start with a message naming the variable, not the value. (Task 1 test)
- `FIXED_LOGIN_EMAIL`/`FIXED_LOGIN_CODE` still present in Vercel after deploy → ignored: the fixed code no longer logs anyone in, a real code is mailed. (Task 2 test)
- SMTP send fails → code row dropped, response unchanged (already covered by existing auth tests; keep green).
- Deploy order: code requiring SMTP deployed before SMTP vars exist crashes the function → documented in README/report: set SMTP vars first.
- Local dev without SMTP keeps working (console / MAIL_FILE) — main.ts path untouched; existing mailer tests stay green.

---

### Task 1: `productionEnv` always requires SMTP

**Files:** Modify `server/vercel.ts`, `api/index.ts`, `server/mailer.ts` (delete `createDisabledMailer`); Test `tests/vercel.test.ts`.

**Interfaces:** Produces `ProductionEnv { adminEmail?: string; smtpUrl: string; mailFrom: string; serviceAccount; databaseId }` (no `fixedLogin`).

- [ ] Step 1: Replace the `fixed test login (no SMTP yet)` describe with tests:
  - `requires SMTP_URL and MAIL_FROM even when FIXED_LOGIN_* is set` → `productionEnv({...NO_SMTP, FIXED_LOGIN_EMAIL:'a@b.org', FIXED_LOGIN_CODE:'246810'})` throws `/SMTP_URL.*MAIL_FROM/`.
  - `rejects a non-SMTP SMTP_URL without echoing it` → `SMTP_URL:'https://u:hunter2@x.org'` throws `/SMTP_URL/` and not `/hunter2/`.
  - `returns smtpUrl and mailFrom` → equals FULL_ENV values; `'fixedLogin' in env` is false.
- [ ] Step 2: `npx vitest run tests/vercel.test.ts` → new tests FAIL.
- [ ] Step 3: Remove `fixedLoginFrom`; `missing = [...SMTP, ...REQUIRED]`; validate `new URL(SMTP_URL).protocol` ∈ {`smtp:`, `smtps:`} (catch parse error) → `Error('SMTP_URL must be an smtp:// or smtps:// URL')`. `api/index.ts`: `mailer: createSmtpMailer(env.smtpUrl, env.mailFrom)`.
- [ ] Step 4: Tests PASS.

### Task 2: Delete the fixed-login code path

**Files:** Modify `server/otp.ts`, `server/app.ts`, `server/http.ts`, `server/routes/auth.ts`, `server/vercel.ts` (`VercelAppDeps`); Test `tests/vercel.test.ts`.

- [ ] Step 1: Replace `describe('fixed test login')` in createVercelApp with `the old fixed code is just a wrong code: a real code is mailed` → build app, `requestCode` for admin, flush, `mailer.sent` has 1 message with a 6-digit code; verifying `246810` (when that differs from the mailed code) → 401, verifying the mailed code → 200. `build()` takes no args.
- [ ] Step 2: Run → FAIL on type/args (fixedLogin param) or passes trivially? It must fail: `build(FIXED)` removal compiles only after deps change → run `npm run typecheck` as the RED signal together with vitest.
- [ ] Step 3: Delete `FixedLogin` and every reference; `storeCodeAndMail(repo, mailer, email, challenge, nowMs)`, `if (!registered) return`.
- [ ] Step 4: `npm run typecheck && npm test` → green; `git grep -n -i "fixed_login\|fixedLogin"` → no hits outside docs/plans.

### Task 3: README + local verification

- [ ] README "上線" table: `SMTP_URL`/`MAIL_FROM` 必填 (smtp:// or smtps://), drop FIXED_LOGIN row, add deploy-order note (set SMTP vars → deploy → delete FIXED_LOGIN_*).
- [ ] Local: run API with demo data + `SMTP_URL=smtp://127.0.0.1:<port>` pointing at a local SMTP sink; log in through the UI with the code received by the sink; send a transition email; record video. Full `npm test`, `npm run typecheck`, `npm run e2e`.
- [ ] Commit.
