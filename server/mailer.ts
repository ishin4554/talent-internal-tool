import { appendFileSync } from 'node:fs'
import nodemailer from 'nodemailer'
import type SMTPTransport from 'nodemailer/lib/smtp-transport/index.js'
import { isPlainEmail, normalizeEmail } from '../shared/mailSafety.ts'

export interface MailMessage {
  to: string
  subject: string
  text: string
}

export interface Mailer {
  /** false = messages are only logged locally (no mail service configured). */
  delivers: boolean
  send(msg: MailMessage): Promise<void>
}

export type MemoryMailer = Mailer & { sent: MailMessage[]; lastCodeFor(email: string): string }

/** Test double: keeps every message in memory. */
export function createMemoryMailer(): MemoryMailer {
  const sent: MailMessage[] = []
  return {
    delivers: true,
    sent,
    async send(msg) {
      sent.push(msg)
    },
    lastCodeFor(email) {
      const msg = sent.filter((m) => m.to === email.toLowerCase()).at(-1)
      return msg?.text.match(/\b(\d{6})\b/)?.[1] ?? ''
    },
  }
}

/** Local development: append messages as JSON lines to a file (E2E reads login codes from here). */
export function createFileMailer(path: string): Mailer {
  return {
    delivers: false,
    async send(msg) {
      appendFileSync(path, `${JSON.stringify({ ...msg, at: new Date().toISOString() })}\n`)
    },
  }
}

export function createConsoleMailer(): Mailer {
  return {
    delivers: false,
    async send(msg) {
      process.stdout.write(`[mail] to=${msg.to} subject=${msg.subject}\n${msg.text}\n`)
    },
  }
}

export interface SmtpOptions {
  /**
   * smtp:// must upgrade with STARTTLS before AUTH, so a network attacker cannot strip TLS and read the password.
   * Default true; only plaintext test servers on loopback turn it off.
   */
  requireTLS?: boolean
}

/**
 * Build transport options from the URL ourselves instead of passing `url` to nodemailer: nodemailer applies URL query
 * parameters over explicit options, so `?ignoreTLS=true` would silently undo requireTLS.
 */
export function smtpTransportOptions(smtpUrl: string, { requireTLS = true }: SmtpOptions = {}): SMTPTransport.Options {
  const url = new URL(smtpUrl)
  const secure = url.protocol === 'smtps:'
  return {
    host: url.hostname,
    port: url.port ? Number(url.port) : secure ? 465 : 587,
    secure,
    requireTLS,
    auth: url.username ? { user: decodeURIComponent(url.username), pass: decodeURIComponent(url.password) } : undefined,
    // Bounded timeouts: a hung SMTP server must not hold API requests for minutes.
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  }
}

/**
 * Stored recipients (one address, or an operator-edited `a@x, b@y` list) → structured addresses. nodemailer parses a
 * string `to` itself, so `"x" <a@b.c>` or `a@b.c;d` would turn into other or extra recipients; anything that is not a
 * list of plain addresses is refused instead.
 */
export function toRecipients(to: string): { name: string; address: string }[] {
  const list = to.split(',').map(normalizeEmail).filter(Boolean)
  if (list.length === 0 || !list.every(isPlainEmail)) throw new Error('收件人格式不正確')
  return list.map((address) => ({ name: '', address }))
}

export function createSmtpMailer(smtpUrl: string, from: string, options: SmtpOptions = {}): Mailer {
  const transport = nodemailer.createTransport(smtpTransportOptions(smtpUrl, options))
  return {
    delivers: true,
    async send(msg) {
      await transport.sendMail({ from, to: toRecipients(msg.to), subject: msg.subject, text: msg.text })
    },
  }
}

/** SMTP_URL + MAIL_FROM → real delivery; otherwise MAIL_FILE or console (nothing leaves the machine). */
export function mailerFromEnv(env: NodeJS.ProcessEnv): Mailer {
  if (env.SMTP_URL) {
    if (!env.MAIL_FROM) throw new Error('SMTP_URL is set but MAIL_FROM is missing')
    return createSmtpMailer(env.SMTP_URL, env.MAIL_FROM)
  }
  return env.MAIL_FILE ? createFileMailer(env.MAIL_FILE) : createConsoleMailer()
}
