import type { ReactNode } from 'react'
import './classroom.css'
import './question-bank.css'


export default function ClassroomLayout({ children }: { children: ReactNode }) {
  // Shared table styles for table stimuli in preview, report and assigned work.
  return <><link rel="stylesheet" href="/v2-assets/system/learning.css" />{children}</>
}
