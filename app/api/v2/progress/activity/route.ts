import { progressJson, requireProgressSession, respondToProgress } from '@/lib/v2/progress-server'
import { ProgressError, readProgressJson } from '@/lib/v2/progress-validation'
import { parseStudyWindow } from '@/lib/v2/study-activity'

export async function POST(request: Request) {
  return respondToProgress(async () => {
    const window = parseStudyWindow(await readProgressJson(request))
    if (!window) throw new ProgressError(400, 'invalid_study_window')
    const { db, userId } = await requireProgressSession(request)
    const { data, error } = await db.rpc('v2_record_study_window', {
      p_user_id: userId,
      p_start: new Date(window.start).toISOString(),
      p_end: new Date(window.end).toISOString(),
    })
    if (error) throw new ProgressError(503, 'persistence_unavailable')
    if (data !== true) throw new ProgressError(400, 'invalid_study_window')
    return progressJson({ ok: true })
  })
}
