import { z } from 'zod'

/**
 * Characters that make a mail library read an address as a list, a display name, a group or a comment.
 * zod's email pattern already refuses them; this is kept explicit so a future zod change cannot quietly loosen it.
 */
const ADDRESS_SYNTAX = /[\s,;:<>()[\]"\\]/
const plainEmail = z.email().max(254)

/** The one form every stored / compared / delivered address takes. */
export const normalizeEmail = (v: string): string => v.trim().toLowerCase()

/** Exactly one ordinary address (`name@domain.tld`), nothing a mailer could parse as several recipients. */
export function isPlainEmail(v: string): boolean {
  return !ADDRESS_SYNTAX.test(v) && plainEmail.safeParse(v).success
}

export const APPLICANT_NAME_MAX = 50

const LINK_PATTERNS: RegExp[] = [
  /\S*:\/\/\S*/gu, // any scheme://…
  /\S*h(?:tt|xx)ps?\S*/giu, // http, https and the defanged hxxp someone may still click or copy
  /\S*www\.\S*/giu,
  /\S*@\S*/gu, // an address is a contact point too
  /[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,}(?:[/?#:]\S*)?/gu, // bare domains: evil.com, evil.com/claim, 例子.台灣
]

/**
 * An applicant-typed name made safe to put in an email we send from the official address to whatever address they
 * typed: one line, no links or addresses (NFKC first, so full-width ｅｖｉｌ．ｃｏｍ counts), at most 50 characters.
 */
export function sanitizeApplicantName(raw: string): string {
  const text = raw.normalize('NFKC').replace(/[。｡︒]/g, '.').replace(/[\p{Cc}\p{Cf}\p{Z}\s]+/gu, ' ')
  const stripped = LINK_PATTERNS.reduce((s, re) => s.replace(re, ' '), text).replace(/ +/g, ' ').trim()
  return Array.from(stripped).slice(0, APPLICANT_NAME_MAX).join('').trim()
}
