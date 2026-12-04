import { getAllSubjects } from '@/utils/subjects'
import { SubjectGrid } from '@/components/ui/SubjectGrid'
import { StreakStrip } from '@/components/ui/StreakStrip'
import { HeroSection } from '@/components/landing/HeroSection'

export function LegacyCourseIndex() {
  const subjects = getAllSubjects()

  return (
    <div style={{
      maxWidth: '90rem',
      margin: '0 auto',
      paddingLeft: '24px',
      paddingRight: '24px',
    }}>
      <HeroSection />

      <SubjectGrid subjects={subjects} />

      {/* Streak strip */}
      <div style={{ marginTop: '32px', paddingBottom: '48px' }}>
        <StreakStrip />
      </div>

      {/* Discrete admin link */}
      <div style={{ textAlign: 'center', paddingBottom: '24px' }}>
        <a
          href="/admin"
          style={{ color: 'var(--bg-border)', fontSize: '0.625rem', textDecoration: 'none' }}
        >
          admin
        </a>
      </div>
    </div>
  )
}
