import { randomBytes } from 'node:crypto'
import type { Context } from 'hono'
import { type AvailabilityInvite, deadlineLabel, linkExpiry } from '../shared/availability.ts'
import type { Candidate, Stage } from '../shared/types.ts'

/** 256-bit random, URL-safe. The link itself is the applicant's only credential. */
export const newToken = () => randomBytes(32).toString('base64url')

const HOST = /^[\w.-]+(:\d+)?$/

/**
 * Where applicants open their link: APP_URL when set; else the host the operator is using, which behind a proxy
 * (Vite dev server, Vercel) arrives as X-Forwarded-Host. Only operators trigger links and every email is reviewed
 * before sending, so a spoofed header can only mislead the spoofer's own draft.
 */
export function appOrigin(c: Context): string {
  const configured = process.env.APP_URL?.trim()
  if (configured) return configured.replace(/\/+$/, '')
  const url = new URL(c.req.url)
  const host = c.req.header('x-forwarded-host')?.split(',')[0].trim()
  const proto = c.req.header('x-forwarded-proto')?.split(',')[0].trim()
  if (!host || !HOST.test(host)) return url.origin
  return `${proto === 'http' || proto === 'https' ? proto : url.protocol.slice(0, -1)}://${host}`
}

export const availabilityLink = (origin: string, token: string) => `${origin}/availability/${token}`

export interface PreparedInvite {
  invite: AvailabilityInvite
  /** Template variables for the emails that carry this link. */
  vars: { availabilityLink: string; availabilityDeadline: string }
}

/**
 * A fresh link for `cand` in survey `stage`. Earlier picks are kept (re-entering the stage or resending must not
 * wipe an answer); the new token replaces the old one, so a previously mailed link stops working.
 */
export function prepareInvite(stage: Stage & { availability: NonNullable<Stage['availability']> }, cand: Candidate, prev: AvailabilityInvite | undefined, origin: string, nowIso: string): PreparedInvite {
  const token = newToken()
  const invite: AvailabilityInvite = {
    candidateId: cand.id,
    eventId: cand.eventId,
    stageId: stage.id,
    token,
    createdAt: nowIso,
    expiresAt: linkExpiry(nowIso, stage.availability.linkTtlDays),
    slots: prev?.slots ?? [],
    ...(prev?.submittedAt ? { submittedAt: prev.submittedAt } : {}),
  }
  return { invite, vars: { availabilityLink: availabilityLink(origin, token), availabilityDeadline: deadlineLabel(invite.expiresAt) } }
}

export const isSurvey = (stage: Stage | undefined): stage is Stage & { availability: NonNullable<Stage['availability']> } =>
  Boolean(stage?.availability)

/** Email queued (for review) when an operator resends the link. */
export const RESEND_MAIL = {
  subject: '{{event}}｜請填寫可以面試的時間',
  body:
    '{{name}} 你好，\n\n請在 {{availabilityDeadline}} 前，用下面的連結勾選你可以面試的時間：\n{{availabilityLink}}\n\n' +
    '截止前都可以回到同一個連結修改。這個連結只屬於你，請不要轉寄。\n\n招募組',
}
