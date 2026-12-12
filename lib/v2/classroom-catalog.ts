import { createHash } from 'node:crypto'
import { assignmentFormat, classroomFormats, type ClassroomFormat, type ClassroomInventory, type ClassroomQuestion, type WrittenQuestion } from './classroom-model'
import { getV2CourseOutline } from './course-outline'
import { getServerStudyPackages } from './study-server'
import { assignableMcqs, classroomPassage, type StudyPackage } from './study-types'
import { loadCalcReleasedPractice, loadUnitWrittenPractice } from './unit-written'
import { getWorldReleasedQuestion } from './world-released-bank'

const releasedWritingTopic = (unit: string | number) => `${unit}.0`

async function releasedWorldWriting(nativeIds: Set<string>) {
  const practice = await loadUnitWrittenPractice()
  if (!practice || practice.staging) return []
  return practice.units.flatMap(({ unit, entries }): WrittenQuestion[] => entries.flatMap(entry => {
    if (entry.kind !== 'released' || entry.activity === 'frq' || !entry.questionPage || nativeIds.has(entry.id)) return []
    const reviewed = getWorldReleasedQuestion(entry)
    if (!reviewed?.parts.length) return []
    const item = {
      id: entry.id, topic: releasedWritingTopic(unit), activity: entry.activity,
      prompt: reviewed.title,
      stimulus: null,
      source: {
        url: new URL('#page=' + entry.questionPage, entry.questionUrl).href,
        label: reviewed.sourceLinkLabel ?? 'Open official question',
      },
      parts: reviewed.parts.map(({ label, prompt }) => ({
        id: label, prompt, reviewIfShort: entry.activity !== 'saq' || !/^(identify|name)\b/i.test(prompt.trim()),
      })),
    }
    const version = createHash('sha256').update(JSON.stringify(item)).digest('hex')
    return [{ ...item, version }]
  }))
}

function calcPractice(packet: StudyPackage): WrittenQuestion[] {
  const practice = (packet.activities.numeric?.questions ?? []).map(question => ({
    id: question.id, prompt: question.prompt,
    mathPractice: {
      kind: 'problem' as const,
      ...(question.promptBlocks ? { blocks: question.promptBlocks } : {}),
      ...(question.figure ? { figure: question.figure } : {}),
    },
  }))
  const formulas = (packet.activities.vocab?.cards ?? []).map(card => ({
    id: card.id, prompt: card.prompt, mathPractice: { kind: 'formula' as const },
  }))
  // Use teacher review for these responses. The personal-study answer keys stay out of the assignment snapshot.
  return [...practice, ...formulas].map(item => ({
    ...item, version: packet.version, topic: packet.topic, activity: 'leq', stimulus: null,
    parts: [{ id: 'response', prompt: item.prompt, reviewIfShort: false }],
  }))
}

function calcReleasedWriting(): WrittenQuestion[] {
  return loadCalcReleasedPractice().units.flatMap(({ unit, entries }) => entries.flatMap(entry => {
    if (entry.kind !== 'released') return []
    const item = {
      id: entry.id, topic: releasedWritingTopic(unit), activity: 'leq' as const,
      prompt: 'AP Calculus AB · ' + entry.label,
      stimulus: entry.formatNote ?? null,
      source: {
        url: entry.questionPage ? new URL('#page=' + entry.questionPage, entry.questionUrl).href : entry.questionUrl,
        label: 'Open official question',
      },
      parts: [{ id: 'response', prompt: 'Answer all parts from the official question. Label each part in your response.', reviewIfShort: false }],
    }
    return [{ ...item, version: createHash('sha256').update(JSON.stringify(item)).digest('hex') }]
  }))
}

/** Used by both assignment preview/publish and the count-only builder inventory. */
export async function classroomCatalog(course: string, topics?: string[]): Promise<ClassroomQuestion[]> {
  const packets = (await getServerStudyPackages()).filter(packet => packet.course === course)
  const items = packets.flatMap((packet): ClassroomQuestion[] => {
    const questions: ClassroomQuestion[] = assignableMcqs(packet)
    if (course === 'calc-ab') return [...questions, ...calcPractice(packet)]
    const vocab = packet.activities.vocab
    if (vocab) {
      const practiceIds = new Set(vocab.practiceIds)
      for (const card of vocab.cards) {
        if (practiceIds.has(card.id)) questions.push({
          id: card.id, version: packet.version, topic: packet.topic,
          activity: 'vocab', prompt: card.prompt, correctTerm: card.answer,
        })
      }
    }
    for (const activity of ['saq', 'dbq', 'leq'] as const) {
      const writing = packet.activities[activity]
      if (!writing || (packet.staging && activity !== 'saq')) continue
      const passage = activity === 'saq' ? classroomPassage(writing.passage) : undefined
      questions.push({
        id: writing.id, version: packet.version, topic: packet.topic,
        activity, prompt: writing.label,
        ...(passage ? { passage } : {}),
        stimulus: activity === 'saq'
          ? [writing.passage?.text, writing.passage?.attribution].filter(Boolean).join('\n\n') || null
          : null,
        parts: writing.parts.map(({ letter, prompt }) => ({
          id: letter, prompt, reviewIfShort: activity !== 'saq' || !/^(identify|name)\b/i.test(prompt.trim()),
        })),
        ...(activity === 'dbq' && writing.documents ? { documents: writing.documents } : {}),
      })
    }
    return questions
  })
  if (course === 'world' && (!topics || topics.some(topic => topic.endsWith('.0')))) {
    const nativeIds = new Set(items.map(item => item.id))
    items.push(...await releasedWorldWriting(nativeIds))
  }
  if (course === 'calc-ab' && packets.length && (!topics || topics.some(topic => topic.endsWith('.0')))) {
    items.push(...calcReleasedWriting())
  }
  if (!topics) return items
  const selected = new Set(topics)
  return items.filter(item => selected.has(item.topic))
}

export async function classroomInventory(course: string): Promise<ClassroomInventory> {
  const [outline, items] = await Promise.all([getV2CourseOutline(course), classroomCatalog(course)])
  const topicItems = new Map<string, ClassroomQuestion[]>()
  const writingOwners = new Map<string, number>()
  const vocabOwners = new Map<string, number>()
  for (const item of items) {
    const list = topicItems.get(item.topic) ?? []
    list.push(item)
    topicItems.set(item.topic, list)
    if (course === 'calc-ab' && item.topic.endsWith('.0')) writingOwners.set(item.id, (writingOwners.get(item.id) ?? 0) + 1)
    if (item.activity === 'vocab') vocabOwners.set(item.id, (vocabOwners.get(item.id) ?? 0) + 1)
  }
  return {
    units: outline.flatMap(unit => {
      const topics = course === 'world' || course === 'calc-ab'
        ? [...unit.topics, { id: releasedWritingTopic(unit.id), title: course === 'calc-ab' ? 'Released FRQs' : 'Released writing' }]
        : unit.topics
      const available = topics.flatMap(topic => {
        const questions = topicItems.get(topic.id)
        if (!questions?.length) return []
        const formats = course === 'calc-ab' ? classroomFormats : classroomFormats.filter(format => !format.startsWith('calc'))
        const counts: Partial<Record<ClassroomFormat, number>> = Object.fromEntries(formats.map(activity => [activity, 0]))
        const sharedVocabIds: string[] = []
        const sharedWritingIds: string[] = []
        for (const question of questions) {
          const format = assignmentFormat(question, course)
          counts[format] = (counts[format] ?? 0) + 1
          if (question.activity === 'leq' && (writingOwners.get(question.id) ?? 0) > 1) sharedWritingIds.push(question.id)
          if (question.activity === 'vocab' && (vocabOwners.get(question.id) ?? 0) > 1) sharedVocabIds.push(question.id)
        }
        return [{ ...topic, counts, ...(sharedVocabIds.length ? { sharedVocabIds } : {}), ...(sharedWritingIds.length ? { sharedWritingIds } : {}) }]
      })
      return available.length ? [{ id: unit.id, title: unit.title, topics: available }] : []
    }),
  }
}
