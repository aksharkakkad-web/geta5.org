import { progressJson, requireProgressSession, respondToProgress } from '@/lib/v2/progress-server'
import { parseDraft, parseDraftScope, ProgressError, readProgressJson } from '@/lib/v2/progress-validation'

export async function GET(request: Request) {
  return respondToProgress(async () => {
    const scope = parseDraftScope(new URL(request.url).searchParams)
    const { db, userId } = await requireProgressSession(request)
    const { data, error } = await db.from('v2_study_drafts').select('draft,revision')
      .eq('user_id', userId).eq('activity', scope.activity).eq('course', scope.course)
      .eq('topics', scope.topics).maybeSingle()
    if (error) throw new ProgressError(503, 'persistence_unavailable')
    return progressJson(data ?? { draft: null, revision: 0 })
  })
}

export async function PUT(request: Request) {
  return respondToProgress(async () => {
    const scope = parseDraftScope(new URL(request.url).searchParams)
    const { draft, revision } = parseDraft(await readProgressJson(request))
    const { db, userId } = await requireProgressSession(request)
    const { data, error } = await db.rpc('v2_save_draft', {
      p_user_id: userId,
      p_activity: scope.activity,
      p_course: scope.course,
      p_topics: scope.topics,
      p_draft: draft,
      p_revision: revision,
    })
    if (error || !data) throw new ProgressError(503, 'persistence_unavailable')
    if (data.status === 'draft_conflict') {
      return progressJson({ error: 'draft_conflict', draft: data.draft, revision: data.revision }, 409)
    }
    return progressJson({ draft: data.draft, revision: data.revision })
  })
}
