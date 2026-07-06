'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { Gift, UploadCloud, CheckCircle2, X, Plus, Trash2 } from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { AuthGuard } from '@/components/auth/AuthGuard'
import { getAllSubjects } from '@/utils/subjects'
import { createClient as createBrowserClient } from '@/lib/supabase-browser'
import { lsGet, lsSet, LS_KEYS } from '@/utils/localStorage'

const ACCENT_GRADIENT = 'linear-gradient(135deg, #6366f1, #a78bfa)'
const MAX_IMAGE_BYTES = 8 * 1024 * 1024 // 8 MB
const PHONE_RE = /^[0-9+\-()\s]{7,32}$/

const SUBJECTS = getAllSubjects()
const SCORES = [1, 2, 3, 4, 5] as const

type ClassScore = { subject: string; score: number | '' }

// ── Shared styles ─────────────────────────────────────────────────────────────

const inputBase: React.CSSProperties = {
  width: '100%',
  padding: '12px 16px',
  borderRadius: 10,
  border: '1px solid var(--border-interactive)',
  background: 'var(--bg-card)',
  color: 'var(--text-primary)',
  fontSize: '1rem',
  fontFamily: 'var(--font-outfit), -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  outline: 'none',
  boxSizing: 'border-box',
  transition: 'border-color 150ms ease, box-shadow 150ms ease',
}

const labelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: '0.875rem',
  fontWeight: 500,
  color: 'var(--text-secondary)',
  marginBottom: 8,
  letterSpacing: '0.01em',
}

function focusInput(e: React.FocusEvent<HTMLElement>) {
  e.currentTarget.style.borderColor = 'var(--border-interactive-hover)'
  e.currentTarget.style.boxShadow = '0 0 0 3px rgba(99, 102, 241, 0.15)'
}
function blurInput(e: React.FocusEvent<HTMLElement>) {
  e.currentTarget.style.borderColor = 'var(--border-interactive)'
  e.currentTarget.style.boxShadow = 'none'
}

// ── Success state ─────────────────────────────────────────────────────────────

function SuccessState({ onEdit }: { onEdit: () => void }) {
  return (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      textAlign: 'center',
      gap: 16,
      padding: '48px 0 32px',
    }}>
      <CheckCircle2 size={56} color="#a78bfa" strokeWidth={1.5} aria-hidden />
      <h2 style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--text-primary)', margin: 0, lineHeight: 1.2 }}>
        Score reported — you&apos;re entered
      </h2>
      <p style={{ fontSize: '0.9375rem', color: 'var(--text-secondary)', margin: 0, lineHeight: 1.6, maxWidth: 400 }}>
        Thanks for sharing your score. We&apos;ll reach out by phone if you win the $25 gift card.
        You can update your report any time.
      </p>
      <button
        type="button"
        onClick={onEdit}
        style={{
          marginTop: 8, background: 'none', border: 'none', color: '#a78bfa',
          fontSize: '0.9rem', fontWeight: 600, cursor: 'pointer', padding: '4px 8px',
          borderRadius: 6, transition: 'opacity 150ms ease',
        }}
        onMouseEnter={e => (e.currentTarget.style.opacity = '0.75')}
        onMouseLeave={e => (e.currentTarget.style.opacity = '1')}
      >
        Update my report
      </button>
    </div>
  )
}

// ── One class + score row ─────────────────────────────────────────────────────

function ClassScoreRow({
  entry, index, takenSubjects, canRemove, onSubjectChange, onScoreChange, onRemove,
}: {
  entry: ClassScore
  index: number
  takenSubjects: string[]
  canRemove: boolean
  onSubjectChange: (index: number, subject: string) => void
  onScoreChange: (index: number, score: number) => void
  onRemove: (index: number) => void
}) {
  // A subject is selectable here if it's this row's value or not taken elsewhere
  const options = SUBJECTS.filter(s => s.slug === entry.subject || !takenSubjects.includes(s.slug))

  return (
    <div style={{
      display: 'flex', flexDirection: 'column', gap: 10,
      padding: '14px', borderRadius: 12,
      border: '1px solid var(--bg-border)', background: 'var(--bg-secondary)',
    }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <select
          aria-label="Class"
          value={entry.subject}
          onChange={e => onSubjectChange(index, e.target.value)}
          style={{ ...inputBase, cursor: 'pointer', flex: 1 }}
          onFocus={focusInput}
          onBlur={blurInput}
        >
          <option value="" disabled>Select a class…</option>
          {options.map(s => (
            <option key={s.slug} value={s.slug}>{s.name}</option>
          ))}
        </select>
        {canRemove && (
          <button
            type="button"
            onClick={() => onRemove(index)}
            aria-label="Remove class"
            style={{
              flexShrink: 0, width: 40, height: 40, borderRadius: 10,
              border: '1px solid var(--border-interactive)', background: 'transparent',
              color: 'var(--text-muted)', display: 'flex', alignItems: 'center',
              justifyContent: 'center', cursor: 'pointer',
              transition: 'border-color 150ms ease, color 150ms ease',
            }}
            onMouseEnter={e => {
              e.currentTarget.style.borderColor = '#ef4444'
              e.currentTarget.style.color = '#ef4444'
            }}
            onMouseLeave={e => {
              e.currentTarget.style.borderColor = 'var(--border-interactive)'
              e.currentTarget.style.color = 'var(--text-muted)'
            }}
          >
            <Trash2 size={16} aria-hidden />
          </button>
        )}
      </div>

      <div style={{ display: 'flex', gap: 6 }} role="group" aria-label="Score">
        {SCORES.map(n => {
          const selected = entry.score === n
          return (
            <button
              key={n}
              type="button"
              onClick={() => onScoreChange(index, n)}
              aria-pressed={selected}
              style={{
                flex: '1 1 0', minWidth: 44, padding: '10px 0', borderRadius: 10,
                border: selected ? 'none' : '1px solid var(--border-interactive)',
                background: selected ? ACCENT_GRADIENT : 'transparent',
                color: selected ? '#fff' : 'var(--text-secondary)',
                fontSize: '1rem', fontWeight: 600, cursor: 'pointer',
                fontFamily: 'var(--font-outfit), -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
                transition: 'background 150ms ease, color 150ms ease, border-color 150ms ease',
              }}
              onMouseEnter={e => {
                if (!selected) {
                  e.currentTarget.style.borderColor = 'var(--border-interactive-hover)'
                  e.currentTarget.style.color = 'var(--text-primary)'
                }
              }}
              onMouseLeave={e => {
                if (!selected) {
                  e.currentTarget.style.borderColor = 'var(--border-interactive)'
                  e.currentTarget.style.color = 'var(--text-secondary)'
                }
              }}
            >
              {n}
            </button>
          )
        })}
      </div>
    </div>
  )
}

// ── Form ──────────────────────────────────────────────────────────────────────

function ScoreReportForm() {
  const { user } = useAuth()

  const [entries, setEntries] = useState<ClassScore[]>([{ subject: '', score: '' }])
  const [phone, setPhone] = useState('')
  const [note, setNote] = useState('')
  const [postedReview, setPostedReview] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [fileError, setFileError] = useState<string | null>(null)

  const [hasExisting, setHasExisting] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)

  const fileInputRef = useRef<HTMLInputElement>(null)

  // Prefill phone from localStorage (only if not already set)
  useEffect(() => {
    const saved = lsGet<string>(LS_KEYS.scoreReportPhone, '')
    if (saved) setPhone(prev => prev || saved)
  }, [])

  // Load an existing report (if any) — prefills the form; existing values win
  useEffect(() => {
    if (!user) return
    let cancelled = false
    ;(async () => {
      try {
        const supabase = createBrowserClient()
        const { data } = await supabase
          .from('score_reports')
          .select('scores,phone,posted_review,note')
          .eq('user_id', user.id)
          .maybeSingle()
        if (cancelled || !data) return
        setHasExisting(true)
        const loaded = Array.isArray(data.scores)
          ? (data.scores as unknown[])
              .filter((e): e is { subject: string; score: number } =>
                typeof e === 'object' && e !== null &&
                typeof (e as { subject?: unknown }).subject === 'string' &&
                typeof (e as { score?: unknown }).score === 'number')
              .map(e => ({ subject: e.subject, score: e.score as number | '' }))
          : []
        if (loaded.length > 0) setEntries(loaded)
        setPostedReview(!!data.posted_review)
        if (data.phone) setPhone(data.phone)
        if (data.note) setNote(data.note)
      } catch {
        // Table may not exist yet or RLS denies — treat as no existing report
      }
    })()
    return () => { cancelled = true }
  }, [user])

  // Revoke object URLs to avoid leaks
  useEffect(() => {
    return () => { if (preview) URL.revokeObjectURL(preview) }
  }, [preview])

  const handleFileChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    if (!f) return
    if (!f.type.startsWith('image/')) {
      setFileError('Please choose an image file.')
      return
    }
    if (f.size > MAX_IMAGE_BYTES) {
      setFileError('That image is over 8 MB — please pick a smaller one.')
      return
    }
    setFileError(null)
    setPreview(prev => {
      if (prev) URL.revokeObjectURL(prev)
      return URL.createObjectURL(f)
    })
    setFile(f)
  }, [])

  const clearFile = useCallback(() => {
    setPreview(prev => {
      if (prev) URL.revokeObjectURL(prev)
      return null
    })
    setFile(null)
    setFileError(null)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }, [])

  // ── Class/score entry helpers ───────────────────────────────────────────────
  const selectedSubjects = entries.map(e => e.subject).filter(Boolean)
  const allSubjectsUsed = selectedSubjects.length >= SUBJECTS.length

  const setEntrySubject = useCallback((index: number, subject: string) => {
    setEntries(prev => prev.map((e, i) => (i === index ? { ...e, subject } : e)))
  }, [])
  const setEntryScore = useCallback((index: number, score: number) => {
    setEntries(prev => prev.map((e, i) => (i === index ? { ...e, score } : e)))
  }, [])
  const addEntry = useCallback(() => {
    setEntries(prev => [...prev, { subject: '', score: '' }])
  }, [])
  const removeEntry = useCallback((index: number) => {
    setEntries(prev => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== index)))
  }, [])

  const phoneValid = PHONE_RE.test(phone.trim())
  const entriesValid =
    entries.length > 0 &&
    entries.every(e => e.subject !== '' && e.score !== '') &&
    new Set(entries.map(e => e.subject)).size === entries.length
  const canSubmit = entriesValid && phoneValid && !!file

  const handleSubmit = useCallback(async (e: React.FormEvent) => {
    e.preventDefault()
    if (!canSubmit || submitting || !user || !file) return

    setSubmitting(true)
    setSubmitError(null)

    try {
      const supabase = createBrowserClient()
      const rawExt = (file.name.split('.').pop() ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
      const ext = rawExt || 'png'
      const path = `${user.id}/report-${Date.now()}.${ext}`

      const { error: upErr } = await supabase.storage
        .from('score-proofs')
        .upload(path, file, { contentType: file.type || 'image/png', upsert: true })

      if (upErr) {
        setSubmitError('Could not upload your screenshot. Please try again.')
        return
      }

      const res = await fetch('/api/score-report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scores: entries.map(e => ({ subject: e.subject, score: e.score })),
          phone: phone.trim(),
          posted_review: postedReview,
          screenshot_path: path,
          note: note.trim() || undefined,
        }),
      })

      if (res.status === 429) {
        setSubmitError('Too many submissions — please try again in a few minutes.')
        return
      }
      if (res.status === 401) {
        setSubmitError('Your session expired. Please sign in again.')
        return
      }
      if (!res.ok) {
        setSubmitError('Something went wrong. Please try again.')
        return
      }

      lsSet(LS_KEYS.scoreReportPhone, phone.trim())
      setHasExisting(true)
      setSubmitted(true)
    } catch {
      setSubmitError('Something went wrong. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }, [canSubmit, submitting, user, file, entries, phone, postedReview, note])

  return (
    <main style={{
      minHeight: 'calc(100dvh - 56px)',
      paddingTop: 80,
      paddingBottom: 64,
      paddingLeft: 20,
      paddingRight: 20,
      background: 'var(--bg-primary)',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
    }}>
      <div style={{ width: '100%', maxWidth: 640 }}>

        {/* Heading */}
        <div style={{ marginBottom: 24 }}>
          <h1 style={{
            fontSize: '2rem', fontWeight: 700, color: 'var(--text-primary)',
            margin: 0, lineHeight: 1.2, letterSpacing: '-0.01em',
          }}>
            Report your AP score
          </h1>
          <p style={{ marginTop: 8, fontSize: '0.9375rem', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
            Took an AP exam? Tell us how you did and help us prove geta5 works.
          </p>
        </div>

        {/* Giveaway banner */}
        <div style={{
          display: 'flex', gap: 14, alignItems: 'flex-start',
          background: 'linear-gradient(135deg, rgba(99,102,241,0.12), rgba(167,139,250,0.10))',
          border: '1px solid var(--border-interactive)',
          borderRadius: 16, padding: '16px 18px', marginBottom: 24,
        }}>
          <div style={{
            flexShrink: 0, width: 38, height: 38, borderRadius: 10,
            background: ACCENT_GRADIENT, display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
            <Gift size={20} color="#fff" strokeWidth={2} aria-hidden />
          </div>
          <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
            <strong style={{ color: 'var(--text-primary)', fontWeight: 600 }}>Used geta5 to study?</strong>{' '}
            Report your score for a chance to win a <strong style={{ color: 'var(--text-primary)', fontWeight: 600 }}>$25 gift card of your choice</strong>.
            Opt in to a quick interview or a short review video about geta5 to double your chances.
          </p>
        </div>

        {/* Card */}
        <div style={{
          background: 'var(--bg-card)',
          border: '1px solid var(--bg-border)',
          borderRadius: 16,
          padding: '32px',
        }}>
          {submitted ? (
            <SuccessState onEdit={() => setSubmitted(false)} />
          ) : (
            <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>

              {hasExisting && (
                <p style={{
                  margin: 0, fontSize: '0.85rem', color: 'var(--text-muted)', lineHeight: 1.5,
                  padding: '10px 14px', borderRadius: 10, background: 'var(--bg-secondary)',
                  border: '1px solid var(--bg-border)',
                }}>
                  You already reported your scores. Submitting again replaces them.
                </p>
              )}

              {/* Classes + scores */}
              <div>
                <div style={labelStyle}>Your classes &amp; scores</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {entries.map((entry, index) => (
                    <ClassScoreRow
                      key={index}
                      entry={entry}
                      index={index}
                      takenSubjects={selectedSubjects}
                      canRemove={entries.length > 1}
                      onSubjectChange={setEntrySubject}
                      onScoreChange={setEntryScore}
                      onRemove={removeEntry}
                    />
                  ))}
                </div>
                {!allSubjectsUsed && (
                  <button
                    type="button"
                    onClick={addEntry}
                    style={{
                      marginTop: 12, display: 'inline-flex', alignItems: 'center', gap: 6,
                      background: 'none', border: '1px dashed var(--border-interactive)',
                      borderRadius: 10, padding: '10px 14px', color: 'var(--text-secondary)',
                      fontSize: '0.875rem', fontWeight: 500, cursor: 'pointer',
                      fontFamily: 'var(--font-outfit), -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
                      transition: 'border-color 150ms ease, color 150ms ease',
                    }}
                    onMouseEnter={e => {
                      e.currentTarget.style.borderColor = 'var(--border-interactive-hover)'
                      e.currentTarget.style.color = 'var(--text-primary)'
                    }}
                    onMouseLeave={e => {
                      e.currentTarget.style.borderColor = 'var(--border-interactive)'
                      e.currentTarget.style.color = 'var(--text-secondary)'
                    }}
                  >
                    <Plus size={16} aria-hidden /> Add another class
                  </button>
                )}
              </div>

              {/* Phone */}
              <div>
                <label htmlFor="sr-phone" style={labelStyle}>Phone number</label>
                <input
                  id="sr-phone"
                  type="tel"
                  inputMode="tel"
                  value={phone}
                  onChange={e => setPhone(e.target.value)}
                  placeholder="(555) 123-4567"
                  style={inputBase}
                  onFocus={focusInput}
                  onBlur={blurInput}
                />
                <p style={{ marginTop: 6, fontSize: '0.8125rem', color: 'var(--text-muted)', lineHeight: 1.4 }}>
                  So we can reach you if you win. Saved for next time.
                </p>
              </div>

              {/* Screenshot upload */}
              <div>
                <div style={labelStyle}>Screenshot of your score</div>
                <input
                  ref={fileInputRef}
                  id="sr-file"
                  type="file"
                  accept="image/*"
                  onChange={handleFileChange}
                  style={{ display: 'none' }}
                />
                {preview ? (
                  <div style={{
                    position: 'relative', borderRadius: 12, overflow: 'hidden',
                    border: '1px solid var(--bg-border)', background: 'var(--bg-secondary)',
                  }}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={preview}
                      alt="Score screenshot preview"
                      style={{ display: 'block', width: '100%', maxHeight: 320, objectFit: 'contain' }}
                    />
                    <button
                      type="button"
                      onClick={clearFile}
                      aria-label="Remove screenshot"
                      style={{
                        position: 'absolute', top: 8, right: 8, width: 30, height: 30,
                        borderRadius: 8, border: 'none', background: 'rgba(5,5,8,0.72)',
                        color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center',
                        cursor: 'pointer', transition: 'background 150ms ease',
                      }}
                      onMouseEnter={e => (e.currentTarget.style.background = 'rgba(5,5,8,0.9)')}
                      onMouseLeave={e => (e.currentTarget.style.background = 'rgba(5,5,8,0.72)')}
                    >
                      <X size={16} aria-hidden />
                    </button>
                  </div>
                ) : (
                  <label
                    htmlFor="sr-file"
                    style={{
                      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                      gap: 10, padding: '32px 20px', borderRadius: 12, cursor: 'pointer',
                      border: '1px dashed var(--border-interactive)', background: 'var(--bg-secondary)',
                      color: 'var(--text-secondary)', transition: 'border-color 150ms ease, color 150ms ease',
                    }}
                    onMouseEnter={e => {
                      e.currentTarget.style.borderColor = 'var(--border-interactive-hover)'
                      e.currentTarget.style.color = 'var(--text-primary)'
                    }}
                    onMouseLeave={e => {
                      e.currentTarget.style.borderColor = 'var(--border-interactive)'
                      e.currentTarget.style.color = 'var(--text-secondary)'
                    }}
                  >
                    <UploadCloud size={26} strokeWidth={1.75} aria-hidden />
                    <span style={{ fontSize: '0.9rem', fontWeight: 500 }}>Tap to upload a screenshot</span>
                    <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>PNG or JPG, up to 8 MB</span>
                  </label>
                )}
                {fileError && (
                  <p style={{ marginTop: 8, fontSize: '0.8125rem', color: '#ef4444', lineHeight: 1.4 }}>
                    {fileError}
                  </p>
                )}
              </div>

              {/* Review checkbox */}
              <label
                htmlFor="sr-review"
                style={{
                  display: 'flex', gap: 12, alignItems: 'flex-start', cursor: 'pointer',
                  padding: '14px 16px', borderRadius: 12,
                  border: `1px solid ${postedReview ? 'var(--accent)' : 'var(--bg-border)'}`,
                  background: postedReview ? 'rgba(99,102,241,0.08)' : 'var(--bg-secondary)',
                  transition: 'border-color 150ms ease, background 150ms ease',
                }}
              >
                <input
                  id="sr-review"
                  type="checkbox"
                  checked={postedReview}
                  onChange={e => setPostedReview(e.target.checked)}
                  style={{ marginTop: 2, width: 18, height: 18, accentColor: '#6366f1', cursor: 'pointer' }}
                />
                <span style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                  I&apos;m down to be interviewed or send a short review video about geta5.{' '}
                  <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>This doubles my chances of winning.</span>
                </span>
              </label>

              {/* Optional note */}
              <div>
                <label htmlFor="sr-note" style={labelStyle}>Anything else? (optional)</label>
                <textarea
                  id="sr-note"
                  value={note}
                  onChange={e => setNote(e.target.value)}
                  placeholder="How geta5 helped, feedback, or anything you'd like to share…"
                  rows={3}
                  maxLength={1000}
                  style={{ ...inputBase, minHeight: 84, resize: 'vertical' }}
                  onFocus={focusInput}
                  onBlur={blurInput}
                />
              </div>

              {submitError && (
                <p style={{ fontSize: '0.875rem', color: '#ef4444', margin: '-8px 0 0', lineHeight: 1.4 }}>
                  {submitError}
                </p>
              )}

              {/* Submit */}
              <button
                type="submit"
                disabled={!canSubmit || submitting}
                style={{
                  width: '100%', padding: '13px 24px', borderRadius: 10, border: 'none',
                  background: ACCENT_GRADIENT, color: '#fff', fontSize: '0.9375rem', fontWeight: 600,
                  cursor: canSubmit && !submitting ? 'pointer' : 'not-allowed',
                  opacity: canSubmit && !submitting ? 1 : 0.5,
                  transition: 'opacity 150ms ease, transform 150ms ease, box-shadow 150ms ease',
                  fontFamily: 'var(--font-outfit), -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
                  letterSpacing: '0.01em',
                }}
                onMouseEnter={e => {
                  if (canSubmit && !submitting) {
                    e.currentTarget.style.transform = 'translateY(-1px)'
                    e.currentTarget.style.boxShadow = '0 4px 16px rgba(99, 102, 241, 0.35)'
                  }
                }}
                onMouseLeave={e => {
                  e.currentTarget.style.transform = 'translateY(0)'
                  e.currentTarget.style.boxShadow = 'none'
                }}
              >
                {submitting ? 'Submitting…' : hasExisting ? 'Update my report' : 'Submit my score'}
              </button>

            </form>
          )}
        </div>
      </div>
    </main>
  )
}

export default function ScoreReportPage() {
  return (
    <AuthGuard requireAuth>
      <ScoreReportForm />
    </AuthGuard>
  )
}
