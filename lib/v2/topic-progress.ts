import type { requireProgressSession } from './progress-server'
import { ProgressError } from './progress-validation'
import { getServerStudyPackages } from './study-server'
import { loadUnitWrittenPractice } from './unit-written'
import { loadHistoryReleasedPractice, type HistoryReleaseCourse } from './course-release'
import type { WrittenActivity } from './study-types'

export type WorldTopicProgress = {
  mcq: { answered: number; total: number } | null
  written: 'completed' | 'incomplete' | null
}

type ProgressDb = Awaited<ReturnType<typeof requireProgressSession>>['db']
type ReceiptItem = { item_id: string; item_version: string; activity: 'mcq' | WrittenActivity }

function itemKey({ activity, item_id, item_version }: ReceiptItem) {
  return `${activity}/${item_version}/${item_id}`
}

function receiptFilter(items: ReceiptItem[]) {
  const groups = new Map<string, string[]>()
  // The catalog only accepts letters, digits, dots, underscores, colons and hyphens in IDs and versions.
  for (const { activity, item_id, item_version } of items) {
    const scope = `activity.eq.${activity},item_version.eq."${item_version}"`
    const ids = groups.get(scope) ?? []
    ids.push(`"${item_id}"`)
    groups.set(scope, ids)
  }
  return Array.from(groups, ([scope, ids]) => `and(${scope},item_id.in.(${ids.join(',')}))`).join(',')
}

async function readAcceptedItems(db: ProgressDb, userId: string, items: ReceiptItem[], accepted: Set<string>) {
  if (!items.length) return

  const filter = receiptFilter(items)
  // Keep REST URLs short even for catalogs with unusually long IDs or large banks.
  if (new URLSearchParams({ or: `(${filter})` }).toString().length > 5500) {
    const middle = Math.floor(items.length / 2)
    await readAcceptedItems(db, userId, items.slice(0, middle), accepted)
    await readAcceptedItems(db, userId, items.slice(middle), accepted)
    return
  }

  const pending = new Map(items.map(item => [itemKey(item), item]))
  let remainingFilter = filter
  while (pending.size > 0) {
    const { data, error } = await db.from('v2_practice_attempts').select('item_id,item_version,activity')
      .eq('user_id', userId).eq('source', 'practice').or(remainingFilter).limit(100)
    if (error || !data) throw new ProgressError(503, 'persistence_unavailable')
    if (!data.length) return

    // Exclude confirmed items before reading again so retries cannot hide other items behind the row limit.
    const previousSize = pending.size
    for (const receipt of data) {
      const key = itemKey(receipt as ReceiptItem)
      if (pending.delete(key)) accepted.add(key)
    }
    if (pending.size === previousSize) throw new ProgressError(503, 'persistence_unavailable')
    remainingFilter = receiptFilter([...pending.values()])
  }
}

export async function getTopicProgress(db: ProgressDb, userId: string, unit: string, course: 'world' | HistoryReleaseCourse): Promise<Record<string, WorldTopicProgress>> {
  const [packages, written] = await Promise.all([getServerStudyPackages(),
    course === 'world' ? loadUnitWrittenPractice() : loadHistoryReleasedPractice(course)])
  if (course !== 'world' && !written) throw new ProgressError(503, 'persistence_unavailable')
  if (course !== 'world' && !written?.units.some(({ unit: id }) => id === unit)) throw new ProgressError(400, 'invalid_unit')
  const entries = written?.units.find(({ unit: id }) => id === unit)?.entries ?? []
  const topics = packages.filter(packet => packet.course === course && packet.topic.startsWith(unit + '.')).map(packet => {
    const mcqs: ReceiptItem[] = packet.activities.mcq?.questions.map(({ id }) => ({
      item_id: id, item_version: packet.version, activity: 'mcq',
    })) ?? []
    const submissions: ReceiptItem[] = entries.flatMap(entry => entry.kind === 'original' && entry.topic === packet.topic &&
      entry.revision === packet.version && entry.id === packet.activities[entry.activity]?.id
      ? [{ item_id: entry.id, item_version: packet.version, activity: entry.activity }] : [])
    return { topic: packet.topic, mcqs, submissions }
  })
  const items = topics.flatMap(({ mcqs, submissions }) => [...mcqs, ...submissions])
  const accepted = new Set<string>()
  await readAcceptedItems(db, userId, items, accepted)

  return Object.fromEntries(topics.map(({ topic, mcqs, submissions }) => [topic, {
    mcq: mcqs.length ? { answered: mcqs.filter(item => accepted.has(itemKey(item))).length, total: mcqs.length } : null,
    written: submissions.length ? (submissions.every(item => accepted.has(itemKey(item))) ? 'completed' : 'incomplete') : null,
  }]))
}
