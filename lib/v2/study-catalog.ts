import staging from '@/components/v2/study/topic-1.1-staging.json'
import { assignableMcqs, findStudyItem, type StudyPackage } from './study-types'

export * from './study-types'
export const TOPIC_TITLE = '1.1 · Developments in East Asia, c. 1200–1450'
export const STAGING_VERSION = 'world-1.1-staging-1'
export const stagingStudyContent = staging

export const stagingStudyPackage: StudyPackage = {
  course: 'world', topic: '1.1', title: TOPIC_TITLE, version: STAGING_VERSION, staging: true,
  activities: {
    mcq: staging.mcq,
    vocab: staging.vocab,
    guide: { ...staging.guide, youtubeId: 'HfIWZhXt7fY' },
    saq: {
      id: staging.saq.id,
      label: '2023 released SAQ',
      parts: staging.saq.parts,
      criteria: staging.saq.parts.map((part) => ({ id: part.letter, description: part.criterion, max: part.pointValue })),
      passage: { text: staging.saq.passage, attribution: staging.saq.attribution },
      questionUrl: staging.saq.questionSource.url,
      rubricUrl: staging.saq.rubricSource.url,
    },
    dbq: {
      id: staging.dbq.id,
      label: '2025 released DBQ',
      parts: [{ letter: 'response', prompt: staging.dbq.prompt }],
      criteria: staging.dbq.criteria,
      documents: staging.dbq.documents.map((document) => ({
        ...document,
        image: document.image ? '/v2-assets/screens/frq/' + document.image : null,
      })),
    },
    leq: {
      id: staging.leq.id,
      label: '2025 released LEQ',
      parts: [{ letter: 'response', prompt: staging.leq.prompt }],
      criteria: staging.leq.criteria,
    },
  },
}

// Legacy fixture-only callers use these while staged server APIs transition.
export function getAssignableMcqs(course: string, topics: string[]) {
  return course === 'world' && topics.includes('1.1') ? assignableMcqs(stagingStudyPackage) : []
}

export function getStudyItem(id: string) {
  return findStudyItem(stagingStudyPackage, id)
}
