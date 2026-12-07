import { V2Backdrop, V2Header } from '@/components/v2/V2Chrome'
import { V2Loading } from '@/components/v2/V2Loading'

export default function LoadingStudy() {
  return <>
    <V2Backdrop />
    <V2Header />
    <main className="v2-main">
      <V2Loading layout="study" message="Loading your study session…" />
    </main>
  </>
}
