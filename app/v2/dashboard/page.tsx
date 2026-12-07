import { V2Dashboard } from '@/components/v2/V2Dashboard'
import changelog from '@/public/data/changelog.json'
import type { ChangelogEntry } from '@/utils/changelog'
import { usesCalcAbCourse } from '@/lib/v2/routes'
import { isFullSwitch } from '@/lib/v2/full-switch'

export default function DashboardPage() {
  const updates = (changelog as ChangelogEntry[]).filter(entry =>
    entry.id !== '2026-12-07-calc-ab-launch' || usesCalcAbCourse())
  return <V2Dashboard worldOnly={!isFullSwitch()} updates={updates} />
}
