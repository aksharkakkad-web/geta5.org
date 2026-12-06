import { guideCitations, guideTermEmphasis } from '../components/v2/study/guide-display'

const text = (value: string) => ({ type: 'text', value })
const element = (tagName: string, children: Parameters<ReturnType<typeof guideCitations>>[0][]) => ({
  type: 'element', tagName, children,
})
const link = (label: string, href: string) => ({
  ...element('a', [text(label)]), properties: { href },
})

it('gathers appended citations while keeping a link used in a sentence', () => {
  const citation = link('OpenStax', 'https://openstax.org/')
  const inline = link('the museum collection', 'https://www.metmuseum.org/')
  const first = element('p', [text('Paper money circulated in Song China. '), citation])
  const second = element('p', [text('Find examples in '), inline, text('.')])
  const third = element('p', [text('Its use expanded. '), citation])
  const root = element('div', [first, second, third])

  guideCitations()(root)

  expect(first.children).toEqual([text('Paper money circulated in Song China. ')])
  expect(second.children).toEqual([text('Find examples in '), inline, text('.')])
  expect(root.children.at(-1)).toMatchObject(element('details', [
    element('summary', [text('Sources')]),
    element('ul', [element('li', [citation])]),
  ]))
  expect(root.children.at(-1)?.children?.[0]).toHaveProperty('properties', {})
  expect(root.children.at(-1)?.children?.[1]).toHaveProperty('properties', {})
  expect(root.children.at(-1)?.children?.[1].children?.[0]).toHaveProperty('properties', {})
})

it('bolds one vocabulary term per unstyled bullet and preserves authored emphasis', () => {
  const plain = element('li', [text('The scholar gentry prepared for service exams.')])
  const authored = element('li', [element('strong', [text('Elite access')]), text(' shaped the scholar gentry.')])

  guideTermEmphasis(['gentry', 'scholar gentry', 'service exams'])(element('ul', [plain, authored]))

  expect(plain.children).toEqual([
    text('The '), { ...element('strong', [text('scholar gentry')]), properties: {} }, text(' prepared for service exams.'),
  ])
  expect(authored.children).toEqual([
    element('strong', [text('Elite access')]), text(' shaped the scholar gentry.'),
  ])
})
