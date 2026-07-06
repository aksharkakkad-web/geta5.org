import { createClient } from '@/lib/supabase-server'
import { getAllSubjects } from '@/utils/subjects'

// ── Rate limiter (per IP) ─────────────────────────────────────────────────────
const RATE_LIMIT_BUCKET = new Map<string, number[]>()
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000
const RATE_LIMIT_MAX = 10

let lastSweep = Date.now()
const SWEEP_INTERVAL_MS = 30 * 60 * 1000

function checkRateLimit(ip: string): boolean {
  const now = Date.now()

  if (now - lastSweep > SWEEP_INTERVAL_MS) {
    for (const [key, arr] of RATE_LIMIT_BUCKET) {
      const fresh = arr.filter(t => now - t < RATE_LIMIT_WINDOW_MS)
      if (fresh.length === 0) RATE_LIMIT_BUCKET.delete(key)
      else RATE_LIMIT_BUCKET.set(key, fresh)
    }
    lastSweep = now
  }

  const arr = (RATE_LIMIT_BUCKET.get(ip) ?? []).filter(t => now - t < RATE_LIMIT_WINDOW_MS)
  if (arr.length >= RATE_LIMIT_MAX) return false
  arr.push(now)
  RATE_LIMIT_BUCKET.set(ip, arr)
  return true
}

// ── Validators ────────────────────────────────────────────────────────────────
const VALID_SUBJECTS = new Set(getAllSubjects().map(s => s.slug))
const PHONE_RE = /^[0-9+\-()\s]{7,32}$/

// ── Route handler ─────────────────────────────────────────────────────────────
export async function POST(req: Request) {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'
  if (!checkRateLimit(ip)) {
    return Response.json({ error: 'rate_limited' }, { status: 429 })
  }

  let body: {
    scores?: unknown
    phone?: unknown
    posted_review?: unknown
    screenshot_path?: unknown
    note?: unknown
  }
  try {
    body = await req.json()
  } catch {
    return Response.json({ error: 'invalid' }, { status: 400 })
  }

  const { scores, phone, posted_review, screenshot_path, note } = body

  // scores must be a non-empty array of { subject, score } — one per class,
  // known subject slug, integer 1–5, no duplicate subjects.
  if (!Array.isArray(scores) || scores.length === 0 || scores.length > 15) {
    return Response.json({ error: 'invalid' }, { status: 400 })
  }
  const seenSubjects = new Set<string>()
  const cleanScores: { subject: string; score: number }[] = []
  for (const entry of scores) {
    if (typeof entry !== 'object' || entry === null) {
      return Response.json({ error: 'invalid' }, { status: 400 })
    }
    const { subject, score } = entry as { subject?: unknown; score?: unknown }
    if (typeof subject !== 'string' || !VALID_SUBJECTS.has(subject)) {
      return Response.json({ error: 'invalid' }, { status: 400 })
    }
    if (typeof score !== 'number' || !Number.isInteger(score) || score < 1 || score > 5) {
      return Response.json({ error: 'invalid' }, { status: 400 })
    }
    if (seenSubjects.has(subject)) {
      return Response.json({ error: 'invalid' }, { status: 400 })
    }
    seenSubjects.add(subject)
    cleanScores.push({ subject, score })
  }

  // Phone required, constrained charset/length
  if (typeof phone !== 'string' || !PHONE_RE.test(phone.trim())) {
    return Response.json({ error: 'invalid' }, { status: 400 })
  }

  // posted_review optional boolean
  if (posted_review !== undefined && typeof posted_review !== 'boolean') {
    return Response.json({ error: 'invalid' }, { status: 400 })
  }

  // screenshot_path required string
  if (typeof screenshot_path !== 'string' || screenshot_path.length === 0 || screenshot_path.length > 300) {
    return Response.json({ error: 'invalid' }, { status: 400 })
  }

  // note optional string, capped
  if (note !== undefined && note !== null && (typeof note !== 'string' || note.length > 1000)) {
    return Response.json({ error: 'invalid' }, { status: 400 })
  }
  const trimmedNote = typeof note === 'string' ? note.trim() : ''

  // Require an authenticated user
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return Response.json({ error: 'unauthorized' }, { status: 401 })
  }

  // The proof must live in the caller's own folder
  if (!screenshot_path.startsWith(`${user.id}/`)) {
    return Response.json({ error: 'invalid' }, { status: 400 })
  }

  // Upsert — one report per user
  const { error } = await supabase
    .from('score_reports')
    .upsert(
      {
        user_id: user.id,
        scores: cleanScores,
        phone: phone.trim(),
        screenshot_path,
        posted_review: posted_review === true,
        note: trimmedNote || null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' }
    )

  if (error) {
    console.error('Failed to upsert score report:', error)
    return Response.json({ error: 'server_error' }, { status: 500 })
  }

  return Response.json({ ok: true })
}
