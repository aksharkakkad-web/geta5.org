import { progressJson, requireProgressSession, respondToProgress } from '@/lib/v2/progress-server'
import { calcReleasedScoreLimits, parseDraft, parseDraftScope, ProgressError, readProgressJson, validateReleasedMarks } from '@/lib/v2/progress-validation'
import { loadUnitWrittenPractice } from '@/lib/v2/unit-written'

async function worldReleasedDraft(scope: ReturnType<typeof parseDraftScope>) {
  if (scope.course !== 'world' || scope.activity !== 'material') return
  const [kind, key] = scope.topics.split(':', 2)
  if (kind !== 'written' && kind !== 'released') return
  const practice = await loadUnitWrittenPractice()
  if (!practice) throw new ProgressError(503, 'persistence_unavailable')
  const entries = kind === 'written' ? practice.units.find(unit => unit.unit === key)?.entries ?? []
    : practice.units.flatMap(unit => unit.entries)
  const released = entries.filter(entry => entry.kind === 'released')
  if (kind === 'released' && !released.some(entry => 'released:' + entry.id === scope.topics)) {
    throw new ProgressError(400, 'invalid_draft_scope')
  }
  if (kind === 'written') return Object.fromEntries(released.map(entry => [entry.id, entry.maxPoints]))
}

export async function GET(request: Request) {
  return respondToProgress(async () => {
    const scope = parseDraftScope(new URL(request.url).searchParams)
    const { db, userId } = await requireProgressSession(request)
    await worldReleasedDraft(scope)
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
    const worldLimits = await worldReleasedDraft(scope)
    const limits = scope.course === 'calc-ab' && scope.activity === 'material' && scope.topics === 'written:all'
      ? calcReleasedScoreLimits : worldLimits
    if (limits) validateReleasedMarks(draft, limits)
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
