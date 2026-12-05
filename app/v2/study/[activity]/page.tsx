import { v2Route } from '@/lib/v2/routes'
import { notFound, redirect } from 'next/navigation'
import { isFullSwitch } from '@/lib/v2/full-switch'
import { v2CourseComingSoon } from '@/lib/v2/shell'
import { isStudyActivity, parseStudyScope, type StudyActivities } from '@/lib/v2/study-types'
import { buildMixedVocab, chooseStudyMaterial, getServerStudyPackages, resolveStudyMaterial } from '@/lib/v2/study-server'
import { guideResources } from '@/lib/v2/guide-resources'
import { loadWorldUnitGuide, unitGuidesEnabled } from '@/lib/v2/unit-guide'
import { StudyScreen } from '@/components/v2/study/StudyScreen'
import { mayReadRestrictedMaterial } from '../access'
import '@/components/v2/study/study.css'

export default async function StudyPage({
  params,
  searchParams,
}: {
  params: Promise<{ activity: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const [{ activity }, search] = await Promise.all([params, searchParams])
  if (!isStudyActivity(activity)) notFound()
  if (typeof search.course === 'string' && v2CourseComingSoon(search.course, !isFullSwitch())) {
    redirect(v2Route('/v2/course?course=' + encodeURIComponent(search.course)))
  }
  const scope = parseStudyScope(
    typeof search.course === 'string' ? search.course : undefined,
    typeof search.topics === 'string' ? search.topics : undefined,
  )
  const requested = typeof search.topic === 'string' ? search.topic : undefined
  const revision = typeof search.revision === 'string' ? search.revision : search.revision === undefined ? undefined : null
  const preferredTopic = search.topic === undefined && revision === undefined &&
    typeof search.preferredTopic === 'string' && scope?.topics.includes(search.preferredTopic)
    ? search.preferredTopic : undefined
  const mixedPackets = scope && activity === 'vocab' && search.order === 'mixed' && revision === undefined
    ? await getServerStudyPackages() : undefined
  const material = scope
    ? mixedPackets
      ? { ...chooseStudyMaterial(mixedPackets, scope, activity), archived: false }
      : await resolveStudyMaterial(scope, activity, requested, revision, preferredTopic)
    : { current: null, topics: [], unavailable: [], archived: false }
  const current = material.current
  const currentTopic = current ? {
    course: current.course, topic: current.topic, version: current.version, title: current.title, staging: current.staging,
  } : undefined
  const content: Partial<StudyActivities> = {}
  const activeWorldGuide = activity === 'guide' && current?.course === 'world' && revision === undefined && unitGuidesEnabled()
  let unitGuide: Awaited<ReturnType<typeof loadWorldUnitGuide>> = null
  const canReadVocab = activity === 'vocab' && current ? await mayReadRestrictedMaterial() : false
  const mixedVocab = mixedPackets && scope ? buildMixedVocab(mixedPackets, scope, canReadVocab) : undefined

  if (current) {
    if (activity === 'mcq') content.mcq = current.activities.mcq
    else if (activity === 'vocab') {
      const vocab = current.activities.vocab!
      content.vocab = mixedVocab?.content ?? (canReadVocab ? vocab : {
        ...vocab, cards: vocab.cards.filter(({ id }) => vocab.practiceIds.includes(id)),
      })
    } else if (await mayReadRestrictedMaterial()) {
      if (activity === 'guide') {
        if (activeWorldGuide) unitGuide = await loadWorldUnitGuide(current.topic)
        if (!unitGuide) content.guide = current.activities.guide
      }
      else content[activity] = current.activities[activity]
    }
  }

  const initialVocabMode = search.mode === 'flashcards' || search.mode === 'bank' ? search.mode : 'recall'
  return <StudyScreen
    key={JSON.stringify([activity, scope, currentTopic?.topic, currentTopic?.version, mixedVocab?.scope.version, initialVocabMode])}
    activity={activity}
    scope={scope}
    currentTopic={currentTopic}
    preferredTopic={preferredTopic}
    archived={material.archived}
    revisionUnavailable={revision !== undefined && !currentTopic}
    availableTopics={material.topics}
    unavailableTopics={material.unavailable}
    content={content}
    unitGuide={unitGuide ?? undefined}
    unitGuideStart={unitGuide && currentTopic && search.view !== 'overview' &&
      (requested || !unitGuide.topics.every(topic => scope?.topics.includes(topic.id))) ? currentTopic.topic : undefined}
    guideReturnHref={activeWorldGuide && scope ? v2Route('/v2/study/guide?' + new URLSearchParams({
      course: scope.course,
      topics: scope.topics.join(','),
      ...(requested ? { topic: requested } : preferredTopic ? { preferredTopic } : {}),
      ...(search.view === 'overview' ? { view: 'overview' } : {}),
    })) : undefined}
    guideResources={current && content.guide
      ? guideResources(current.course, current.topic, current.version, current.activities.vocab)
      : undefined}
    initialVocabMode={initialVocabMode}
    mixedVocab={mixedVocab?.scope}
  />
}
