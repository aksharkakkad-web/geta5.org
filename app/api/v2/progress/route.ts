import { accountContext } from '@/lib/v2/account-context'
import { attachGuestCookie, guestFromRequest, guestRemaining } from '@/lib/v2/progress-guest'
import {
  anonymousProgress, getProgressSession, progressJson, progressTotal,
  requireProgressSession, respondToProgress,
} from '@/lib/v2/progress-server'
import { readStudyMetrics } from '@/lib/v2/study-activity'
import { parseCourses, ProgressError, readProgressJson } from '@/lib/v2/progress-validation'

export async function GET(request: Request) {
  return respondToProgress(async () => {
    const session = await getProgressSession()
    if (!session.configured) return progressJson({ configured: false, ...anonymousProgress })
    if (!session.userId) {
      const guest = guestFromRequest(request)
      if (!guest) {
        const response = progressJson({ configured: true, ...anonymousProgress, guestRemaining: 3 })
        attachGuestCookie(request, response)
        return response
      }
      const { data, error } = await session.db.rpc('v2_guest_remaining', { p_guest_id: guest.id })
      if (error) throw new ProgressError(503, 'persistence_unavailable')
      return progressJson({ configured: true, ...anonymousProgress, guestRemaining: guestRemaining(data) })
    }

    const [{ data, error }, studyMetrics] = await Promise.all([
      session.db.rpc('v2_get_progress', { p_user_id: session.userId }),
      readStudyMetrics(session.db.rpc('v2_study_activity_summary', { p_user_id: session.userId })),
    ])
    if (error || !data) throw new ProgressError(503, 'persistence_unavailable')
    return progressJson({
      configured: true,
      authenticated: true,
      questionTotal: progressTotal(data.questionTotal),
      courses: data.courses,
      studyMetrics,
      serverTime: Date.now(),
      accountContext: accountContext(session.userId),
    })
  })
}

export async function PUT(request: Request) {
  return respondToProgress(async () => {
    const courses = parseCourses(await readProgressJson(request))
    const { db, userId } = await requireProgressSession(request)
    const { error } = await db.rpc('v2_save_courses', { p_user_id: userId, p_courses: courses })
    if (error) throw new ProgressError(503, 'persistence_unavailable')
    return progressJson({ courses })
  })
}
