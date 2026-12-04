import { V2Dashboard } from '@/components/v2/V2Dashboard'
import { isFullSwitch } from '@/lib/v2/full-switch'

export default function DashboardPage() {
  return <V2Dashboard worldOnly={!isFullSwitch()} />
}
