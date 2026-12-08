import { V2Backdrop, V2Header } from './V2Chrome'
import { V2Loading, type V2LoadingLayout } from './V2Loading'

export function V2PageLoading({ layout, message }: { layout: V2LoadingLayout; message: string }) {
  const dashboard = layout === 'courses'
  return <div className={dashboard ? 'v2-dashboard-page' : undefined}>
    {dashboard ? <div className="v2-dashboard-scenery" aria-hidden="true" /> : <V2Backdrop />}
    <V2Header />
    <main className={layout === 'form' || layout === 'welcome' ? undefined : 'v2-main'}>
      <V2Loading layout={layout} message={message} />
    </main>
  </div>
}
