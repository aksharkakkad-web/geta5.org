import { progressJson, requireProgressSession, respondToProgress } from '@/lib/v2/progress-server'
import { ProgressError } from '@/lib/v2/progress-validation'
import { getTopicProgress } from '@/lib/v2/topic-progress'
import { isHistoryReleaseCourse, usesHistoryCourses } from '@/lib/v2/routes'

export async function GET(request: Request) {
  return respondToProgress(async () => {
    const params = new URL(request.url).searchParams
    const units = params.getAll('unit')
    if (units.length !== 1 || !/^[1-9]$/.test(units[0])) throw new ProgressError(400, 'invalid_unit')
    const courses = params.getAll('course')
    const course = courses[0] ?? 'world'
    if (courses.length > 1 || (course !== 'world' && (!isHistoryReleaseCourse(course) || !usesHistoryCourses()))) {
      throw new ProgressError(400, 'invalid_course')
    }
    const { db, userId } = await requireProgressSession(request)
    return progressJson({ topics: await getTopicProgress(db, userId, units[0], course) })
  })
}
