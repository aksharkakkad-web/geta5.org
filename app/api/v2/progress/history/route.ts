import { progressJson, requireProgressSession, respondToProgress } from '@/lib/v2/progress-server'

export async function GET(request: Request) {
  return respondToProgress(async () => {
    const { db, userId } = await requireProgressSession(request)
    const [stats, courses, writing, practice, drafts] = await Promise.all([
      db.from('user_stats').select('streak_count,streak_last_date').eq('user_id', userId).maybeSingle(),
      db.from('user_progress').select('subject,unit,drill_accuracy,mcq_accuracy,total_attempts,updated_at')
        .eq('user_id', userId).order('updated_at', { ascending: false }).limit(50),
      db.from('frq_submissions').select('id,subject,question_id,responses,grading_status,created_at,frq_results(total_score,max_score)')
        .eq('user_id', userId).order('created_at', { ascending: false }).limit(20),
      db.from('v2_practice_attempts').select('item_id,activity,is_correct,accepted_at,source')
        .eq('user_id', userId).order('accepted_at', { ascending: false }).limit(50),
      db.from('v2_study_drafts').select('activity,course,topics,updated_at').eq('user_id', userId)
        .neq('activity', 'material').order('updated_at', { ascending: false }).limit(30),
    ])
    return progressJson({
      savedStreak: stats.error ? null : stats.data,
      legacyCourses: courses.error ? null : courses.data,
      previousWriting: writing.error ? null : writing.data,
      practice: practice.error ? null : practice.data,
      drafts: drafts.error ? null : drafts.data,
    })
  })
}
