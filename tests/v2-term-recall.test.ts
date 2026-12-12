import { checkRecall, findStudyItem, type StudyPackage } from '@/lib/v2/study-types'

test.each([
  ['Sugar plantaton', 'Sugar plantation'],
  ['Vigilence committees', 'Vigilance committees'],
  ['Pendlteon Act', 'Pendleton Act'],
  ['Kīngitanga', 'Kingitanga'],
  ['Mexican American War', 'Mexican-American War'],
  ['Kings Proclamation', 'King’s Proclamation'],
])('accepts small spelling and formatting variations such as %s', (input, term) => {
  expect(checkRecall(input, term)).toBe(true)
})

test.each([
  ['Panic of 1818', 'Panic of 1819'],
  ['Chinese Revolution of 1912', 'Chinese Revolution of 1911'],
  ['Esquipulas I', 'Esquipulas II'],
  ['Henry XXIII', 'Henry XVIII'],
  ['Fifteenth Amendment', 'Fourteenth Amendment'],
  ['Qing', 'Ming'],
  ['Plantation', 'Sugar plantation'],
  ['Push factor', 'Pull factor'],
  ['House Rules', 'House Rules Committee'],
  ['Preservation', 'Reservation'],
  ['Party dealignment', 'Party realignment'],
  ['Pullman Strke 1895', 'Pullman Strike 1894'],
])('keeps the distinct answer %s separate from %s', (input, term) => {
  expect(checkRecall(input, term)).toBe(false)
})

function recallItem(course: string, id: string, answer: string, aliases?: string[]) {
  const packet: StudyPackage = {
    course, topic: '1.2', version: 'fixture', title: 'Vocabulary',
    activities: { vocab: { practiceIds: [id], cards: [{ id, prompt: 'Name the term.', answer, aliases }] } },
  }
  return findStudyItem(packet, id)
}

test('uses course variants and authored aliases in the server scorer', () => {
  const world = recallItem('world', 'whist-u2-d038', 'Genghis (Chinggis) Khan')
  expect(world?.check('Chinggis Khan')).toBe(true)
  expect(world?.check('Genghis Khan')).toBe(true)
  expect(world?.check('Kublai Khan')).toBe(false)
  const gov = recallItem('gov', 'government', 'Federal Election Commission', ['FEC'])
  expect(gov?.check('FEC')).toBe(true)
  expect(gov?.check('FED')).toBe(false)
})
