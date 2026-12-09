'use client'

import Link from 'next/link'
import { v2Route } from '@/lib/v2/routes'
import { useEffect, useState } from 'react'
import { V2Header } from './V2Chrome'
import { V2SceneBackdrop } from './V2Interaction'
import { V2Loading } from './V2Loading'
import { useV2, V2AuthGate } from './V2Provider'
import { v2AccountHeaders } from '@/lib/v2/account-context-client'
import { v2Courses } from '@/lib/v2/shell'

type History = {
  drafts: { activity: string; course: string; topics: string; updated_at: string }[] | null
  legacyCourses: { subject: string; unit: string; total_attempts: number }[] | null
  previousWriting: {
    id: string; subject: string; question_id: string; responses: Record<string, string>;
    grading_status: string; created_at: string; frq_results: { total_score: number; max_score: number } | null
  }[] | null
  practice: { item_id: string; activity: string; is_correct: boolean | null; accepted_at: string; source: string; self_grade?: string | null }[] | null
}
const courseName = (subject: string) => v2Courses.find(course => course.legacy === subject)?.name ?? subject
const formatDate = (date: string) => new Date(date).toLocaleDateString()

export function V2History() {
  const { ready, authenticated, configured, questionTotal, studyMetrics } = useV2()
  const [record, setRecord] = useState<History | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!ready || !authenticated || !configured) return
    const controller = new AbortController()
    fetch('/api/v2/progress/history', { cache: 'no-store', headers: v2AccountHeaders(), signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error('History unavailable')
      setRecord(await response.json())
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true)
    })
    return () => controller.abort()
  }, [ready, authenticated, configured])

  return <>
    <V2SceneBackdrop variant="dashboard" />
    <V2Header><Link className="g5-button g5-button--quiet" href={v2Route('/v2/dashboard')}>My courses</Link></V2Header>
    <main className="v2-main v2-history">
      {!ready ? <V2Loading message="Loading progress…" /> : !authenticated ? <V2AuthGate href={v2Route('/v2/history')} /> : <>
        <h1 className="g5-title">Study history</h1>
        {questionTotal !== null && <p>{questionTotal.toLocaleString()} lifetime questions answered</p>}
        {studyMetrics && <p>{Math.floor(studyMetrics.activeSeconds / 60).toLocaleString()} study min · {studyMetrics.streakDays}-day streak</p>}
        {!configured ? <p>Local test work is saved on this browser.</p> : failed ?
          <p role="alert">Could not load your history. <button className="g5-button g5-button--quiet" onClick={() => location.reload()}>Retry</button></p>
          : !record ? <V2Loading message="Loading history…" /> : <>
          <section className="v2-panel">
            <h2 className="g5-heading">Saved study sessions</h2>
            {record.drafts === null ? <p>Saved sessions are unavailable.</p> : !record.drafts.length ? <p>No saved sessions yet.</p> : <ul>
              {record.drafts.map(item => {
                const [topics, revision] = item.topics.split('@')
                const scope = new URLSearchParams({ course: item.course, topics })
                if (revision) { scope.set('topic', topics.split(',')[0]); scope.set('revision', revision) }
                const label = item.activity === 'guide' ? 'Study Guide' : item.activity === 'vocab' ? 'Vocab' : item.activity.toUpperCase()
                return <li key={item.activity + ':' + item.course + ':' + item.topics}>
                  <Link href={v2Route('/v2/study/' + item.activity + '?' + scope)}>{label} · Topic {topics} · {formatDate(item.updated_at)}</Link>
                </li>
              })}
            </ul>}
          </section>
          <section className="v2-panel">
            <h2 className="g5-heading">Recent V2 practice</h2>
            {record.practice === null ? <p>Practice history is unavailable.</p> : record.practice.length === 0 ? <p>No submitted V2 practice yet.</p> : <ul>
              {record.practice.map((attempt, index) => {
                const selfCheck = attempt.activity === 'calc_self_check'
                const activity = selfCheck ? 'Calc self-check' : attempt.activity.toUpperCase()
                let result = attempt.is_correct === null ? 'Response saved' : attempt.is_correct ? 'Correct' : 'Incorrect'
                if (selfCheck) {
                  result = attempt.self_grade === 'right' ? 'Self-graded right'
                    : attempt.self_grade === 'wrong' ? 'Self-graded wrong' : 'Completed'
                }
                return <li key={attempt.item_id + index}>{activity} · {formatDate(attempt.accepted_at)} · {result}</li>
              })}
            </ul>}
          </section>
          <section className="v2-panel">
            <h2 className="g5-heading">Previous course progress</h2>
            {record.legacyCourses === null ? <p>Previous course history is unavailable.</p> : !record.legacyCourses.length ? <p>No previous course progress saved.</p> : <ul>
              {record.legacyCourses.map(item => <li key={item.subject + ':' + item.unit}>{courseName(item.subject)} · {item.unit} · {item.total_attempts.toLocaleString()} attempts</li>)}
            </ul>}
          </section>
          <section className="v2-panel">
            <h2 className="g5-heading">Previous written responses</h2>
            {record.previousWriting === null ? <p>Previous written work is unavailable.</p> : !record.previousWriting.length ? <p>No previous written responses saved.</p> : record.previousWriting.map(item => <details key={item.id}>
              <summary>{courseName(item.subject)} · {formatDate(item.created_at)}{item.frq_results ? ` · ${item.frq_results.total_score}/${item.frq_results.max_score}` : ''}</summary>
              {Object.entries(item.responses ?? {}).map(([part, value]) => <p key={part} className="v2-legacy-response"><strong>{part}</strong> {String(value)}</p>)}
            </details>)}
          </section>
        </>}
      </>}
    </main>
  </>
}
