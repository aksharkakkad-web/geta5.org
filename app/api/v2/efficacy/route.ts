import { parseEfficacySelection, parseEfficacySubmission, runEfficacy } from '@/lib/v2/efficacy-server'
import { progressJson, requireProgressSession, respondToProgress } from '@/lib/v2/progress-server'
import { readProgressJson } from '@/lib/v2/progress-validation'

export async function GET(request: Request) {
  return respondToProgress(async () => {
    const selection = parseEfficacySelection(new URL(request.url).searchParams)
    const session = await requireProgressSession(request)
    return progressJson(await runEfficacy(session, selection))
  })
}

export async function POST(request: Request) {
  return respondToProgress(async () => {
    const submission = parseEfficacySubmission(await readProgressJson(request))
    const session = await requireProgressSession(request)
    return progressJson(await runEfficacy(session, submission))
  })
}
