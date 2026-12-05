import { notFound } from 'next/navigation'
import { V2Backdrop } from '@/components/v2/V2Chrome'
import { AssignmentQuestions } from '@/components/v2/classroom/question-bank/AssignmentQuestions'
import { bank, initialIds } from './fixtures'
import './question-demo.css'

export const metadata = { title: 'New assignment | GetA5 teacher demo' }
export const dynamic = 'force-dynamic'

export default function QuestionDemoPage() {
  const hostedPreview = process.env.VERCEL_ENV === 'preview' && process.env.GETA5_V2_TEACHER_DEMO === '1'
  if (process.env.NODE_ENV !== 'development' && !hostedPreview) notFound()

  return <main className="v2-main v2-classroom v2-question-demo">
    <V2Backdrop />
    <header className="v2-question-demo-bar">
      <span className="v2-wordmark" aria-label="GetA5">GetA<span>5</span></span>
      <span className="g5-caption g5-muted">Teacher workspace</span>
    </header>
    <h1>New assignment</h1>
    <AssignmentQuestions bank={bank} starterIds={initialIds}
      initialTitle="Early states and trade networks" courseName="AP World History" className="Period 2" />
  </main>
}
