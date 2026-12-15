import { readHistoryReleasedFigure } from '@/lib/v2/course-release'
import { usesHistoryCourses } from '@/lib/v2/routes'
import { mayReadRestrictedMaterial } from '../../../access'

export async function GET(_request: Request, { params }: { params: Promise<{ filename: string }> }) {
  const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }
  if (!usesHistoryCourses() || !await mayReadRestrictedMaterial()) return new Response(null, { status: 404, headers })
  const { filename } = await params
  const image = await readHistoryReleasedFigure(filename)
  return image ? new Response(new Uint8Array(image), { headers: { ...headers, 'Content-Type': 'image/png' } })
    : new Response(null, { status: 404, headers })
}
