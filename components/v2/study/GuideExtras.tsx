import { useId, type ReactNode } from 'react'
import { ExternalLink, ListChecks } from 'lucide-react'
import type { GuideResources } from '@/lib/v2/guide-resources'

export const guideTakeawaysLabel = 'Key takeaways'
export const guideVideoLabel = 'Video review'

type GuideSectionProps = {
  id: string
  heading: 'h2' | 'h3'
}

export function GuideTakeaways({ id, heading: Heading, children }: GuideSectionProps & { children: ReactNode }) {
  const headingId = useId()
  return <section className="guide-quick-review" id={id} tabIndex={-1} aria-labelledby={headingId}>
    <div className="guide-takeaways-heading">
      <span className="guide-takeaways-icon"><ListChecks size={20} aria-hidden /></span>
      <Heading id={headingId}>{guideTakeawaysLabel}</Heading>
    </div>
    <div className="guide-takeaways-copy">{children}</div>
  </section>
}

type GuideVideoProps = GuideSectionProps & NonNullable<GuideResources['video']> & {
  heimler: boolean
  provider?: string
  topicTitle?: string
}

export function GuideVideo({ id, heading: Heading, videoId, scope, heimler, provider, topicTitle }: GuideVideoProps) {
  const headingId = useId()
  const title = provider ?? (heimler ? 'Heimler’s History' : guideVideoLabel)
  const label = scope === 'unit-short' ? 'Quick unit review' : scope === 'unit' ? 'Unit review' : 'Topic review'
  const playerTitle = [title, label, topicTitle].filter(Boolean).join(' · ')

  return <section className="guide-video-card" id={id} tabIndex={-1} aria-labelledby={headingId}>
    <div className="guide-video-row">
      <div>
        <Heading id={headingId} className="guide-video-title">{title}</Heading>
        <p className="g5-caption g5-muted">{label}</p>
      </div>
      <a className="guide-video-link" href={'https://www.youtube.com/watch?v=' + videoId} target="_blank" rel="noopener noreferrer"
        aria-label={'Open on YouTube (' + playerTitle + ')'}>
        Open on YouTube <ExternalLink size={14} aria-hidden />
      </a>
    </div>
    <div className="guide-video-slot">
      <iframe title={playerTitle} width={640} height={360} src={'https://www.youtube-nocookie.com/embed/' + videoId + '?playsinline=1'}
        allow="encrypted-media; picture-in-picture; fullscreen" allowFullScreen loading="lazy"
        referrerPolicy="strict-origin-when-cross-origin" />
    </div>
  </section>
}
