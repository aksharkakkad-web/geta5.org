import { isHistoryReleaseCourse, usesHistoryCourses, v2Route } from '@/lib/v2/routes'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { notFound, redirect } from 'next/navigation'
import { isFullSwitch } from '@/lib/v2/full-switch'
import { v2CourseComingSoon } from '@/lib/v2/shell'
import { isStudyActivity, parseStudyScope, type StudyActivities } from '@/lib/v2/study-types'
import { buildMixedVocab, calcExpressionKeys, chooseStudyMaterial, getServerStudyPackages, resolveStudyMaterial } from '@/lib/v2/study-server'
import { guideResources } from '@/lib/v2/guide-resources'
import { loadWorldUnitGuide, unitGuidesEnabled } from '@/lib/v2/unit-guide'
import { getV2CourseOutline, selectV2Topics } from '@/lib/v2/course-outline'
import { readHistoryReleaseUnit } from '@/lib/v2/course-release'
import { StudyScreen } from '@/components/v2/study/StudyScreen'
import type { CalcUnitGuide, HistoryUnitGuide } from '@/components/v2/study/UnitGuideStudy'
import { mayReadRestrictedMaterial } from '../access'
import { unitWrittenHref } from '../written/paths'
import '@/components/v2/study/study.css'

async function calcUnitGuide(topic: string, selected: string[]): Promise<CalcUnitGuide | null> {
  const unit = Number(topic.split('.')[0])
  let metadata: Omit<CalcUnitGuide, 'course' | 'topics'>[]
  try {
    metadata = JSON.parse(await readFile(path.join(process.cwd(), 'content/v2-study/calc-ab-units.json'), 'utf8'))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    return null
  }
  const heading = metadata.find(entry => entry.unit === unit)
  if (!heading) return null
  const packets = await getServerStudyPackages()
  const topics = packets.filter(packet => packet.course === 'calc-ab' && packet.topic.startsWith(unit + '.') && packet.activities.guide)
    .sort((left, right) => left.topic.localeCompare(right.topic, 'en', { numeric: true }))
    .map(packet => ({
      id: packet.topic, title: packet.title, content: packet.activities.guide!,
      practiceHref: v2Route('/v2/study/numeric?' + new URLSearchParams({
        course: 'calc-ab', topics: [...new Set([...selected, packet.topic])].join(','), topic: packet.topic,
      })),
    }))
  return topics.length ? { course: 'calc-ab', ...heading, topics } : null
}

async function historyUnitGuide(course: HistoryUnitGuide['course'], topic: string, selected: string[]): Promise<HistoryUnitGuide | null> {
  const unit = Number(topic.split('.')[0])
  const [metadata, packets, outline] = await Promise.all([
    readHistoryReleaseUnit(course, unit), getServerStudyPackages(), getV2CourseOutline(course),
  ])
  const unitTopics = outline.find(candidate => candidate.id === unit)?.topics
  if (!metadata || !unitTopics?.length) return null

  const guidesByTopic = new Map(packets.filter(packet => packet.course === course && !packet.staging)
    .map(packet => [packet.topic, packet.activities.guide]))
  const topics = unitTopics.flatMap(({ id, title }) => {
    const content = guidesByTopic.get(id)
    return content ? [{
      id, title, content, practiceHref: v2Route('/v2/study/mcq?' + new URLSearchParams({
        course, topics: [...new Set([...selected, id])].join(','), topic: id,
      })),
    }] : []
  })
  if (topics.length !== unitTopics.length) return null

  const scope = { course, topics: selected.join(','), from: 'activities' as const, preferredTopic: topic }
  return {
    ...metadata, course, unit, topics,
    released: metadata.released.map(entry => ({ ...entry, href: unitWrittenHref(String(unit), scope, entry.id) })),
  }
}

async function apushWritingReturn(search: Record<string, string | string[] | undefined>, topic: string) {
  const from = search.writingFrom
  if (from !== 'activities' && from !== 'course') return
  const unit = topic.split('.')[0]
  const outline = await getV2CourseOutline('apush')
  const topics = selectV2Topics(search.writingTopics, outline)
  if (from === 'activities' && !topics.some(id => id.startsWith(unit + '.'))) return
  const preferred = search.writingPreferredTopic
  return unitWrittenHref(unit, {
    course: 'apush',
    topics: topics.join(','),
    from: from === 'activities' ? from : undefined,
    preferredTopic: typeof preferred === 'string' && topics.includes(preferred) ? preferred : undefined,
  })
}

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
  const calc = scope?.course === 'calc-ab'
  const allSelectedApushVocab = scope?.course === 'apush' && scope.topics.length > 1 &&
    search.topic === undefined && preferredTopic === undefined
  const mixedPackets = scope && !calc && activity === 'vocab' && revision === undefined && (search.order === 'mixed' || allSelectedApushVocab)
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
  const activeCalcGuide = activity === 'guide' && current?.course === 'calc-ab' && revision === undefined
  const activeHistoryGuide = activity === 'guide' && usesHistoryCourses() && isHistoryReleaseCourse(current?.course) && revision === undefined
  let unitGuide: Awaited<ReturnType<typeof loadWorldUnitGuide>> | CalcUnitGuide | HistoryUnitGuide = null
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
        if (activeCalcGuide) unitGuide = await calcUnitGuide(current.topic, scope?.topics ?? [current.topic])
        if (activeHistoryGuide && isHistoryReleaseCourse(current.course)) {
          unitGuide = await historyUnitGuide(current.course, current.topic, scope?.topics ?? [current.topic])
        }
        if (!unitGuide) content.guide = current.activities.guide
      }
      else if (activity === 'numeric') content.numeric = current.activities.numeric
      else content[activity] = current.activities[activity]
    }
  }

  const initialVocabMode = calc ? 'flashcards' : search.mode === 'flashcards' || search.mode === 'bank' ? search.mode : 'recall'
  const writingReturnHref = current?.course === 'apush' && ['saq', 'dbq', 'leq'].includes(activity)
    ? await apushWritingReturn(search, current.topic) : undefined
  const expressionKeys = content.numeric && current ? calcExpressionKeys(current) : undefined
  const localKeys = content.numeric && process.env.NODE_ENV === 'development' &&
    process.env.GETA5_V2_DEMO === '1' && !process.env.NEXT_PUBLIC_SUPABASE_URL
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
    expressionQuestionIds={expressionKeys && Object.keys(expressionKeys)}
    localNumericKeys={localKeys ? current?.numericAnswers : undefined}
    localExpressionKeys={localKeys ? expressionKeys : undefined}
    unitGuide={unitGuide ?? undefined}
    unitGuideStart={unitGuide && currentTopic && search.view !== 'overview' &&
      (requested || !unitGuide.topics.every(topic => scope?.topics.includes(topic.id))) ? currentTopic.topic : undefined}
    guideReturnHref={(activeWorldGuide || activeCalcGuide || activeHistoryGuide) && scope ? v2Route('/v2/study/guide?' + new URLSearchParams({
      course: scope.course,
      topics: scope.topics.join(','),
      ...(requested ? { topic: requested } : preferredTopic ? { preferredTopic } : {}),
      ...(search.view === 'overview' ? { view: 'overview' } : {}),
    })) : undefined}
    guideResources={current && content.guide
      ? guideResources(current.course, current.topic, current.version, current.activities.vocab)
      : undefined}
    initialVocabMode={initialVocabMode}
    writingReturnHref={writingReturnHref}
    mixedVocab={mixedVocab?.scope}
  />
}
