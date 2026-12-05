import { existsSync, readFileSync } from 'node:fs'
import { worldOutline } from '@/lib/v2/course-outline'
import { parseWorldUnitGuide } from '@/lib/v2/unit-guide'

const firstUnit = worldOutline[0]
const draft = [
  '# Unit sample',
  'This is a test introduction.',
  '- [First topic](#topic-1-1)',
  ...firstUnit.topics.map(({ id, title }) => [
    `<a id="topic-${id.replace('.', '-')}"></a>`,
    `## ${id} · ${title}`,
    '### Example concept',
    'This is a **practice paragraph**.',
    '**Quiz recap**',
    '- Main point',
    '### Sources',
    '- [Example](https://example.com/)',
  ].join('\n\n')),
].join('\n\n')

describe('AP World unit guide reading', () => {
  it('keeps the source of truth in one unit while assigning recaps, sources and videos to their topics', () => {
    const result = parseWorldUnitGuide(draft, firstUnit)
    expect(result?.topics.map(topic => topic.id)).toEqual(firstUnit.topics.map(topic => topic.id))
    expect(result?.intro).toBe('This is a test introduction.')
    expect(result?.topics[0].reading).toContain('**practice paragraph**')
    expect(result?.topics[0].reading).not.toContain('### Sources')
    expect(result?.topics[0].recap).toBe('- Main point')
    expect(result?.topics[0].sources).toContain('https://example.com/')
    expect(result?.topics[0].video?.scope).toBe('topic')
    expect(result?.topics.at(-1)?.video?.scope).toBe('unit')
  })

  it('returns no unit guide for an incomplete or out-of-order source', () => {
    expect(parseWorldUnitGuide(draft.replace('## 1.3 ·', '## 1.4 ·'), firstUnit)).toBeNull()
    expect(parseWorldUnitGuide(draft.slice(0, draft.indexOf('## 1.7 ·')), firstUnit)).toBeNull()
    expect(parseWorldUnitGuide(draft.replace('**Quiz recap**', '**Last notes**'), firstUnit)).toBeNull()
  })
})

// The reviewed catalog is supplied as a separate deployment input.
const withCatalog = existsSync('content/v2-unit-guides/world/1.md') ? describe : describe.skip
withCatalog('installed AP World unit guide catalog', () => {
  it.each(worldOutline)('imports every topic, recap, source list, and video in Unit $id', unit => {
    const unitDraft = readFileSync('content/v2-unit-guides/world/' + unit.id + '.md', 'utf8')
    const guide = parseWorldUnitGuide(unitDraft, unit)
    expect(guide?.topics.map(topic => topic.id)).toEqual(unit.topics.map(topic => topic.id))
    for (const topic of guide!.topics) {
      expect(topic.sources).toContain('https://')
      expect(topic.recap).toMatch(/^-/)
      expect(topic.video?.videoId).toHaveLength(11)
    }
  })
})
