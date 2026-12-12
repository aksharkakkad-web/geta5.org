import { requireMatchingAccount } from '@/lib/v2/account-context'
import { ProgressError } from '@/lib/v2/progress-validation'
import { createHash } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { getProgressSession } from '@/lib/v2/progress-server'
import { classroomCatalog, classroomInventory } from '@/lib/v2/classroom-catalog'
import { v2TeacherCourseAvailable } from '@/lib/v2/shell'
import { getV2CourseOutline } from '@/lib/v2/course-outline'
import {
  buildAssignmentSnapshot, classroomOverview, classroomReport, ClassroomInputError, readAnswers,
  readCourse, readId, readRevision, readSchedule, readText, readTopics, record,
  type Answers, type ClassroomQuestion, type ClassroomSnapshot,
} from '@/lib/v2/classroom-model'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const headers = { 'Cache-Control': 'private, no-store' }

const errors: Record<string, [number, string]> = {
  unauthorized: [401, 'Sign in to use classes.'],
  teacher_required: [403, 'Open the teacher workspace to enable classroom tools.'],
  duplicate_class: [409, 'You already have a class with this name for that course.'],
  invalid_code: [404, 'This class code was not found. Check it with your teacher.'],
  not_found: [404, 'This class or join request is no longer available.'],
  join_rate_limited: [429, 'Too many attempts. Wait 15 minutes and then try again.'],
  invalid_period: [400, 'Select periods from your classes in the same course.'],
  unavailable: [404, 'This class or assignment is unavailable.'],
  stale_revision: [409, 'This assignment has a newer save. Reload before submitting.'],
  invalid_answers: [400, 'One or more answers are unavailable. Reload the assignment and try again.'],
  incomplete: [400, 'Answer every question before submitting.'],
  already_submitted: [409, 'This work was already submitted. Reload to see the receipt.'],
  invalid_action: [400, 'This classroom action is unavailable.'],
  stale_edit: [409, 'The assignment changed while you were editing. Load the latest settings and try again.'],
  already_released: [409, 'This assignment has opened. You can still edit its due time.'],
  code_changed: [409, 'The code has already changed. Reload the class to see the new code.'],
  removed_from_class: [403, 'Your teacher removed you from this class. Ask your teacher to restore your access.'],
  membership_ended: [403, 'You are no longer enrolled in this class, so this work can’t be saved or submitted. Submitted work stays in your Completed list.'],
  assignment_archived: [409, 'Your teacher archived this assignment, so it can’t be saved or submitted. Your saved answers are kept.'],
  archived_edit: [409, 'This assignment is archived. Restore it before editing.'],
  pilot_enrolled: [409, 'This student is enrolled in a pilot check for this class that hasn’t finished. Removing them now would mark their remaining checks as missing, so they stay in the class until the pilot’s last check closes.'],
}

function errorResponse(code: string, status: number, message: string) {
  return NextResponse.json({ error: code, message }, { status, headers })
}

async function context(request: Request) {
  const session = await getProgressSession()
  if (!session.configured) {
    return { response: errorResponse('not_configured', 503, 'Classrooms are unavailable in this environment.') }
  }
  if (!session.userId) {
    return { response: errorResponse('unauthorized', ...errors.unauthorized) }
  }
  requireMatchingAccount(request, session.userId)
  return { actor: session.userId, db: session.db }
}

type Context = Awaited<ReturnType<typeof context>>
type DbContext = Extract<Context, { actor: string }>

async function call(ctx: DbContext, action: string, input: object = {}) {
  const { data, error } = await ctx.db.rpc('v2_classroom_request', {
    p_actor: ctx.actor,
    p_action: action,
    p_data: input,
  })
  return settle(action, data, error)
}

async function snapshotWithAssignmentUnits(ctx: DbContext, snapshot: ClassroomSnapshot): Promise<ClassroomSnapshot> {
  if (!snapshot.teacher || !snapshot.teacherReleases.length) return snapshot

  try {
    // The snapshot authorizes the releases. Recheck both owners in this
    // service-role read and return units only for releases in that snapshot.
    const { data, error } = await ctx.db.from('v2_classroom_releases')
      .select('id,assignment:v2_classroom_assignments!inner(topics),classroom:v2_classrooms!inner(id)')
      .eq('assignment.teacher_id', ctx.actor)
      .eq('classroom.teacher_id', ctx.actor)
      .order('due_at', { ascending: false }).order('id')
      .limit(snapshot.teacherReleases.length)
    if (error) {
      console.warn('V2 classroom assignment units unavailable', error.code)
      return snapshot
    }

    const byRelease = new Map<string, number[]>()
    for (const row of data ?? []) {
      const assignment: unknown = row.assignment
      if (!assignment || typeof assignment !== 'object' || !('topics' in assignment) || !Array.isArray(assignment.topics)) continue
      const ids = new Set<number>()
      for (const topic of assignment.topics) {
        const unit = typeof topic === 'string' ? /^([1-9]\d?)\.\d{1,2}$/.exec(topic)?.[1] : undefined
        if (unit) ids.add(Number(unit))
      }
      if (ids.size) byRelease.set(row.id, [...ids].sort((a, b) => a - b))
    }
    return {
      ...snapshot,
      teacherReleases: snapshot.teacherReleases.map(release => {
        const unitIds = byRelease.get(release.id)
        return unitIds ? { ...release, unitIds } : release
      }),
    }
  } catch {
    console.warn('V2 classroom assignment units unavailable')
    return snapshot
  }
}

async function callJoinRequests(ctx: DbContext, action: string, input: object = {}) {
  const { data, error } = await ctx.db.rpc('v2_classroom_join_requests', {
    p_actor: ctx.actor, p_action: action, p_data: input,
  })
  return send(settle(action, data, error))
}

// Read-only class analytics live in their own RPC so the legacy request
// contract and snapshot semantics stay unchanged.
async function overview(ctx: DbContext, classId: string) {
  const { data, error } = await ctx.db.rpc('v2_classroom_overview', { p_actor: ctx.actor, p_class_id: classId })
  return settle('overview', data, error)
}

async function topicTitles(course: unknown): Promise<Record<string, string>> {
  if (typeof course !== 'string') return {}
  try {
    return Object.fromEntries((await getV2CourseOutline(course)).flatMap(unit => unit.topics.map(topic => [topic.id, topic.title])))
  } catch {
    // Titles are presentation only; figures still come from stored records.
    return {}
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function settle(action: string, data: any, error: { code?: string } | null) {
  if (error) {
    console.error('V2 classroom request failed', action, error.code)
    return {
      response: errorResponse('service_unavailable', 503, 'The classroom could not be loaded. Try again.'),
    }
  }
  if (typeof data?.error === 'string') {
    return {
      response: errorResponse(data.error, ...(errors[data.error] || errors.invalid_action)),
    }
  }
  return { data }
}

function send(result: Awaited<ReturnType<typeof call>>) {
  return result.response ?? NextResponse.json(result.data, { headers })
}

function failure(error: unknown) {
  if (error instanceof ProgressError) return errorResponse(error.code, error.status, 'Your account changed. Sign in again and reopen this assignment.')
  if (error instanceof ClassroomInputError) return errorResponse('validation', 400, error.message)
  if (error instanceof SyntaxError) return errorResponse('validation', 400, 'Enter valid classroom details.')
  console.error('Unexpected V2 classroom request failure')
  return errorResponse('service_unavailable', 503, 'The classroom could not be loaded. Try again.')
}

function snapshotVersion(snapshot: ReturnType<typeof buildAssignmentSnapshot>) {
  return createHash('sha256').update(JSON.stringify(snapshot)).digest('hex')
}

export async function GET(request: NextRequest) {
  try {
    const ctx = await context(request)
    if (ctx.response) return ctx.response
    const params = request.nextUrl.searchParams
    const action = params.get('view') || 'snapshot'
    if (action === 'snapshot') {
      const result = await call(ctx, action)
      if (result.response) return result.response
      return NextResponse.json(await snapshotWithAssignmentUnits(ctx, result.data as ClassroomSnapshot), { headers })
    }
    if (action === 'pending-joins') return await callJoinRequests(ctx, 'pending')
    if (action === 'join-requests') return await callJoinRequests(ctx, 'list', { classId: readId(params.get('classId')) })
    if (action === 'roster') return send(await call(ctx, action, { classId: readId(params.get('id')) }))
    if (action === 'work') return send(await call(ctx, action, { releaseId: readId(params.get('id')) }))
    if (action === 'edit-settings') return send(await call(ctx, action, { releaseId: readId(params.get('id')) }))
    if (action === 'overview') {
      const result = await overview(ctx, readId(params.get('id')))
      if (result.response) return result.response
      const titles = await topicTitles(result.data?.class?.course)
      return NextResponse.json(classroomOverview(result.data, titles), { headers })
    }
    if (action === 'catalog') {
      const access = await call(ctx, 'snapshot')
      if (access.response) return access.response
      const actor = access.data as ClassroomSnapshot
      if (!actor.teacher) return errorResponse('teacher_required', ...errors.teacher_required)
      const course = readCourse(params.get('course'))
      return NextResponse.json(await classroomInventory(course), { headers })
    }
    if (action !== 'report') return errorResponse('invalid_action', ...errors.invalid_action)

    const result = await call(ctx, 'report', { releaseId: readId(params.get('id')) })
    if (result.response) return result.response
    const report = result.data as {
      title: string
      className: string
      releaseAt: string
      dueAt: string
      archivedAt?: string | null
      questions: ClassroomQuestion[]
      roster: { id: string; name: string; current?: boolean; removedAt?: string | null; receivedAt: string | null; correct: number | null; eligibleAt: string; answered: number; started: boolean; answers: Answers; reviewedShortParts: string[]; receiptDueAt: string | null; graded: Record<string, boolean> }[]
    }
    const totals = classroomReport(report.questions, report.roster)
    return NextResponse.json({
      title: report.title,
      className: report.className,
      releaseAt: report.releaseAt,
      dueAt: report.dueAt,
      archivedAt: report.archivedAt ?? null,
      roster: report.roster,
      ...totals,
    }, { headers })
  } catch (error) {
    return failure(error)
  }
}

export async function POST(request: NextRequest) {
  try {
    const host = request.headers.get('host') || request.nextUrl.host
    const proxyProtocol = request.headers.get('x-forwarded-proto')
    const protocol = proxyProtocol === 'https' || proxyProtocol === 'http' ? proxyProtocol + ':' : request.nextUrl.protocol
    if (request.headers.get('origin') !== `${protocol}//${host}`) {
      return errorResponse('origin', 403, 'Reload the classroom and try again.')
    }
    const length = Number(request.headers.get('content-length') || 0)
    if (length > 524_288) return errorResponse('size', 413, 'This request is too large.')

    const ctx = await context(request)
    if (ctx.response) return ctx.response
    const rawBody = await request.text()
    if (new TextEncoder().encode(rawBody).length > 524_288) return errorResponse('size', 413, 'This request is too large.')
    const input = record(JSON.parse(rawBody))
    const action = input.action
    if (action === 'enable-teacher') {
      const { data, error } = await ctx.db.rpc('v2_enable_classroom_tools', { p_actor: ctx.actor })
      return send(settle(action, data, error))
    }
    if (action === 'create-class') {
      const course = readCourse(input.course)
      if (!v2TeacherCourseAvailable(course)) return errorResponse('course_unavailable', 400, 'This course is not available yet.')
      return send(await call(ctx, action, { course, name: readText(input.name, 'Class name', 60) }))
    }
    if (action === 'rotate-code') {
      const currentCode = readText(input.currentCode, 'Current code', 16)
      if (!/^[A-F0-9]{16}$/.test(currentCode)) return errorResponse('code_changed', ...errors.code_changed)
      return send(await call(ctx, action, { classId: readId(input.classId), currentCode }))
    }
    if (action === 'edit-assignment') {
      const releaseId = readId(input.releaseId)
      const { releaseAt, dueAt, dashboardFrom } = readSchedule({ ...input, classId: releaseId })
      return send(await call(ctx, action, {
        releaseId, releaseAt, dueAt, dashboardFrom: dashboardFrom ?? null,
        title: readText(input.title, 'Title', 90),
        instructions: readText(input.instructions, 'Instructions', 2000, true),
        assignmentRevision: readRevision(input.assignmentRevision),
        releaseRevision: readRevision(input.releaseRevision),
      }))
    }
    // Roster and archive changes forward only validated IDs; the RPC checks ownership.
    if (action === 'remove-student' || action === 'restore-student') {
      return send(await call(ctx, action, { classId: readId(input.classId), studentId: readId(input.studentId) }))
    }
    if (action === 'archive-release' || action === 'restore-release') {
      return send(await call(ctx, action, { releaseId: readId(input.releaseId) }))
    }
    if (action === 'join') {
      const code = readText(input.code, 'Join code', 32).toUpperCase().replace(/[\s-]/g, '')
      if (!/^[A-F0-9]{16}$/.test(code)) return errorResponse('invalid_code', ...errors.invalid_code)
      return await callJoinRequests(ctx, 'request', { code })
    }
    if (action === 'decide-join') {
      if (typeof input.approve !== 'boolean') throw new ClassroomInputError('Choose whether to approve the join request.')
      return await callJoinRequests(ctx, 'decide', { classId: readId(input.classId), requestId: readId(input.requestId), approve: input.approve })
    }
    if (action === 'save' || action === 'submit') {
      return send(await call(ctx, action, {
        releaseId: readId(input.releaseId),
        revision: readRevision(input.revision),
        answers: readAnswers(input.answers),
      }))
    }
    if (action === 'review-flag') {
      const questionId = readText(input.questionId, 'Question', 120)
      const partId = readText(input.partId, 'Part', 120)
      return send(await call(ctx, action, {
        releaseId: readId(input.releaseId), studentId: readId(input.studentId), questionId, partId,
      }))
    }
    if (action === 'preview' || action === 'publish') {
      const access = await call(ctx, 'snapshot')
      if (access.response) return access.response
      const actor = access.data as ClassroomSnapshot
      if (!actor.teacher) return errorResponse('teacher_required', ...errors.teacher_required)
      const course = readCourse(input.course)
      const topics = readTopics(input.topics)
      const snapshot = buildAssignmentSnapshot(input, await classroomCatalog(course, topics), { allowEmptyDraft: action === 'preview' })
      const classIds = new Set(actor.classes.filter(period => period.course === course).map(period => period.id))
      if (snapshot.schedules.some(period => !classIds.has(period.classId))) {
        return errorResponse('invalid_period', ...errors.invalid_period)
      }
      const version = snapshotVersion(snapshot)
      if (action === 'preview') {
        return NextResponse.json({ ...snapshot, version }, { headers })
      }
      if (input.version !== version) {
        return errorResponse('preview_changed', 409, 'The assignment has changed. Preview it again before publishing.')
      }
      return send(await call(ctx, action, { ...snapshot, publishKey: readId(input.publishKey) }))
    }
    return errorResponse('invalid_action', ...errors.invalid_action)
  } catch (error) {
    return failure(error)
  }
}
