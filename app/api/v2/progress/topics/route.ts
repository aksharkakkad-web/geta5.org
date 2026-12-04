import { progressJson, requireProgressSession, respondToProgress } from '@/lib/v2/progress-server'
import { ProgressError } from '@/lib/v2/progress-validation'
import { getWorldTopicProgress } from '@/lib/v2/topic-progress'

export async function GET(request: Request) {
  return respondToProgress(async () => {
    const units = new URL(request.url).searchParams.getAll('unit')
    if (units.length !== 1 || !/^[1-9]$/.test(units[0])) throw new ProgressError(400, 'invalid_unit')
    const { db, userId } = await requireProgressSession(request)
    return progressJson({ topics: await getWorldTopicProgress(db, userId, units[0]) })
  })
}
