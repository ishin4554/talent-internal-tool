import { appendFileSync } from 'node:fs'
import nodemailer from 'nodemailer'
import type SMTPTransport from 'nodemailer/lib/smtp-transport/index.js'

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

/** Production without a mail provider yet: sending fails loudly instead of logging message bodies (login codes). */
export function createDisabledMailer(): Mailer {
  return {
    delivers: false,
    async send() {
      throw new Error('Mail is not configured (SMTP_URL / MAIL_FROM unset)')
    },
  }
}

export function createSmtpMailer(smtpUrl: string, from: string): Mailer {
  // Bounded timeouts: a hung SMTP server must not hold API requests for minutes.
  const transport = nodemailer.createTransport({ url: smtpUrl, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 15_000 } as SMTPTransport.Options)
  return {
    delivers: true,
    async send(msg) {
      await transport.sendMail({ from, to: msg.to, subject: msg.subject, text: msg.text })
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
