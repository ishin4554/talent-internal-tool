import { z } from 'zod'
import { FIELD_TYPES } from '../shared/types.ts'

const id = z.string().min(1).max(80)
const text = (max: number) => z.string().max(max)

export const requestCodeSchema = z.object({ email: z.string().email() })
export const verifySchema = z.object({ email: z.string().email(), code: z.string().regex(/^\d{6}$/) })

export const userCreateSchema = z.object({
  email: z.string().email(),
  name: text(80).min(1),
  isAdmin: z.boolean().optional(),
})
export const userPatchSchema = z.object({ name: text(80).min(1).optional(), isAdmin: z.boolean().optional() })
export const permissionSchema = z.object({ eventId: id, role: z.enum(['operator', 'scorer']).nullable() })

const formField = z.object({
  key: z.string().regex(/^[a-zA-Z][\w-]{0,39}$/, 'key 只能用英數與底線'),
  label: text(120).min(1),
  type: z.enum(FIELD_TYPES),
  required: z.boolean(),
  options: z.array(text(120)).max(50).optional(),
  system: z.boolean().optional(),
  description: text(5000).optional(),
  requireAll: z.boolean().optional(),
  availability: z
    .object({ startDate: text(10), endDate: text(10), dayStart: text(5), dayEnd: text(5), slotMinutes: z.number().int() })
    .optional(),
})
// Unknown keys are stripped: an old page still sending a MIN-62 stage survey (`availability`) saves a normal stage.
const stage = z.object({
  id,
  name: text(40),
  criteria: z.array(z.object({ id, label: text(80), max: z.number().int() })).max(20),
})
const emailAction = z.object({
  type: z.literal('email'),
  recipient: z.enum(['candidate', 'custom', 'interviewers']),
  customTo: text(500).optional(),
  subject: text(200).min(1),
  body: text(10000),
})
export const eventSchema = z.object({
  title: text(120),
  targetRole: text(120),
  jd: text(20000),
  headcount: z.number().int(),
  status: z.enum(['draft', 'open', 'closed']),
  formFields: z.array(formField).max(60),
  stages: z.array(stage).max(20),
  transitions: z.array(z.object({ id, from: id, to: id, actions: z.array(emailAction).max(10) })).max(200),
  applyEmails: z.object({ enabled: z.boolean(), actions: z.array(emailAction).max(10) }).optional(),
  roles: z.array(z.object({ id, name: text(40), interviewerIds: z.array(id).max(30) })).max(20).optional(),
  scheduleFieldKey: text(40).optional(),
})

const slotId = text(16)
export const assignRoleSchema = z.object({ candidateIds: z.array(id).min(1).max(500), roleId: id.nullable() })
export const mySlotsSchema = z.object({ slots: z.array(slotId).max(3000) })
export const scheduleTimeSchema = z.object({ time: slotId.nullable() })

export const duplicateSchema = z.object({ copyMembers: z.boolean() })

export const applySchema = z.object({ answers: z.record(z.string(), z.unknown()) })
const emailList = text(500)
  .min(1)
  .refine((v) => v.split(',').map((s) => s.trim()).every((s) => z.email().safeParse(s).success), '收件人格式不正確')
export const outboxEditSchema = z.object({ to: emailList, subject: text(200).min(1), body: text(10000) })
export const outboxSendSchema = z.object({ ids: z.array(id).min(1).max(200) })
export const moveSchema = z.object({ toStageId: id, expectedStageId: id.optional() })
export const scoreSchema = z.object({
  stageId: id,
  values: z.record(z.string(), z.number()),
  comment: text(5000).default(''),
})
