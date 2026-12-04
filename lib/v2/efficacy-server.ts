import type { requireProgressSession } from './progress-server'
import { efficacyPhases, type EfficacyPhase, type EfficacyForm, type EfficacyList, type EfficacyReceipt, type EfficacyReport } from './efficacy-types'
import { ProgressError } from './progress-validation'

type PilotSelection =
  | { action: 'list'; payload: Record<string, never> }
  | { action: 'report'; payload: { pilotId: string } }
  | { action: 'form'; payload: { pilotId: string; phase: EfficacyPhase } }

type Submission = {
  pilotId: string
  phase: EfficacyPhase
  answers: Record<string, string>
  seenBefore: boolean
  usedHelp: boolean
}

export type EfficacyRequest = PilotSelection | { action: 'submit'; payload: Submission }
type EfficacySession = Awaited<ReturnType<typeof requireProgressSession>>
type Results = { list: EfficacyList; form: EfficacyForm; report: EfficacyReport; submit: EfficacyReceipt }

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const ITEM_ID = /^[a-z0-9][a-z0-9._:-]{0,119}$/i
const CHOICE_ID = /^[a-z0-9_-]{1,20}$/i

function parsePilotId(id: unknown) {
  if (typeof id !== 'string' || !UUID.test(id)) throw new ProgressError(400, 'invalid_pilot')
  return id
}

function parsePhase(phase: unknown): EfficacyPhase {
  const match = efficacyPhases.find((allowed) => allowed === phase)
  if (!match) throw new ProgressError(400, 'invalid_phase')
  return match
}

function parseObject(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ProgressError(400, 'invalid_payload')
  }
  return value as Record<string, unknown>
}

export function parseEfficacySelection(params: URLSearchParams): PilotSelection {
  const pilotId = params.get('pilotId')
  const phase = params.get('phase')
  const report = params.get('report')
  if (pilotId === null && phase === null && report === null) return { action: 'list', payload: {} }
  const id = parsePilotId(pilotId)
  if (report === '1' && phase === null) return { action: 'report', payload: { pilotId: id } }
  if (report === null) return { action: 'form', payload: { pilotId: id, phase: parsePhase(phase) } }
  throw new ProgressError(400, 'invalid_pilot')
}

export function parseEfficacySubmission(value: unknown) {
  const input = parseObject(value)
  const pilotId = parsePilotId(input.pilotId)
  const phase = parsePhase(input.phase)
  const { seenBefore, usedHelp } = input
  const entries = Object.entries(parseObject(input.answers))
  const answers: Record<string, string> = {}
  if (typeof seenBefore !== 'boolean' || typeof usedHelp !== 'boolean' || entries.length > 100) {
    throw new ProgressError(400, 'invalid_answers')
  }
  for (const [item, response] of entries) {
    if (!ITEM_ID.test(item) || typeof response !== 'string' || !CHOICE_ID.test(response)) {
      throw new ProgressError(400, 'invalid_answers')
    }
    Object.defineProperty(answers, item, { value: response, enumerable: true })
  }
  return { action: 'submit' as const, payload: { pilotId, phase, answers, seenBefore, usedHelp } }
}

const rejectionStatus: Record<string, number> = {
  not_found: 404, outside_window: 409, invalid_phase: 400, invalid_answers: 400, incomplete: 400,
}

export async function runEfficacy<T extends EfficacyRequest>(
  session: EfficacySession,
  request: T,
): Promise<Results[T['action']]> {
  const { data, error } = await session.db.rpc('v2_efficacy_request', {
    p_actor: session.userId, p_action: request.action, p_data: request.payload,
  })
  if (error || !data) throw new ProgressError(503, 'efficacy_unavailable')
  if (typeof data.error === 'string') {
    const status = rejectionStatus[data.error]
    if (!status) throw new ProgressError(503, 'efficacy_unavailable')
    throw new ProgressError(status, data.error)
  }
  return data
}
