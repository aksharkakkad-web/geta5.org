import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { worldOutline, type Unit } from './course-outline'
import { guideResources, type GuideResources } from './guide-resources'

export type UnitGuideTopic = {
  id: string
  title: string
  reading: string
  recap: string
  sources: string
  video: GuideResources['video']
}

export type UnitGuide = {
  unit: number
  title: string
  period: string
  intro: string
  topics: UnitGuideTopic[]
}

export function unitGuidesEnabled() {
  return process.env.NODE_ENV === 'development' || process.env.GETA5_V2_UNIT_GUIDES === '1'
}

export function parseWorldUnitGuide(input: string, unit: Unit): UnitGuide | null {
  const markdown = input.replace(/\r\n/g, '\n').trim()
  const headings = [...markdown.matchAll(/^## (\d+\.\d+) (?:·|—|–|-) (.+)$/gm)]
  if (!markdown.startsWith('# ') || headings.length !== unit.topics.length) return null

  const removeAnchors = (value: string) => value.replace(/^<a id="topic-\d+-\d+"><\/a>[ \t]*$/gm, '')
  const intro = removeAnchors(markdown.slice(0, headings[0].index))
    .replace(/^# [^\n]+\n/, '')
    .replace(/^- \[[^\n]+\]\(#topic-\d+-\d+\)[ \t]*$/gm, '')
    .trim()
  if (!intro) return null

  const topics: UnitGuideTopic[] = []
  for (const [index, heading] of headings.entries()) {
    const [line, id, title] = heading
    if (id !== unit.topics[index].id) return null
    const body = removeAnchors(markdown.slice(heading.index + line.length, headings[index + 1]?.index)).trim()
    const [readingAndRecap, sources, extraSources] = body.split(/^### Sources[ \t]*$/m)
    const [reading, recap, extraRecap] = readingAndRecap.split(/^(?:\*\*Quiz recap\*\*|### Quiz recap)[ \t]*$/m)
    const { video } = guideResources('world', id, '')
    if (!reading.trim() || !recap?.trim() || !sources?.trim() || extraSources !== undefined || extraRecap !== undefined || !video) return null
    topics.push({ id, title: title.trim(), reading: reading.trim(), recap: recap.trim(), sources: sources.trim(), video })
  }
  return { unit: unit.id, title: unit.title, period: unit.period, intro, topics }
}

export async function loadWorldUnitGuide(topic: string) {
  if (!unitGuidesEnabled()) return null
  const unit = worldOutline.find(entry => entry.topics.some(item => item.id === topic))
  if (!unit) return null
  const filename = path.join(process.cwd(), 'content', 'v2-unit-guides', 'world', unit.id + '.md')
  try {
    return parseWorldUnitGuide(await readFile(filename, 'utf8'), unit)
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
    return null
  }
}
