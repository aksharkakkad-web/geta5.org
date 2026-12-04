import type { VocabContent } from './study-types'
import worldVideos from './world-guide-videos.json'
import worldReviews from './world-guide-reviews.json'

export type GuideResources = {
  recap?: string
  video?: { videoId: string; scope: 'topic' | 'unit' | 'unit-short' }
  terms: string[]
}

const videos: Record<string, GuideResources['video']> = worldVideos as Record<string, GuideResources['video']>
const reviews: Record<string, { version: string; markdown: string } | undefined> = worldReviews

export function guideResources(course: string, topic: string, version: string, vocab?: VocabContent): GuideResources {
  const review = course === 'world' ? reviews[topic] : undefined
  return {
    recap: review?.version === version ? review.markdown : undefined,
    video: course === 'world' ? videos[topic] : undefined,
    terms: vocab?.cards.map(({ answer }) => answer) ?? [],
  }
}
