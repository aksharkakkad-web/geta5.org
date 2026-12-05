import { buildMixedVocab, resolveVersionedStudyItem } from '@/lib/v2/study-server'
import type { StudyPackage, VocabContent } from '@/lib/v2/study-types'

const shared = { id: 'shared', prompt: 'Shared definition', answer: 'Shared term' }

function packet(topic: string, cards: VocabContent['cards'], practiceIds = cards.map(card => card.id)): StudyPackage {
  return { course: 'world', topic, title: 'Test topic', version: 'world-' + topic, activities: { vocab: { cards, practiceIds } } }
}

test('mixed vocab keeps each selected term once and grades it with its original revision', async () => {
  const first = packet('1.2', [shared, { id: 'bank', prompt: 'Bank definition', answer: 'Bank term' }], [shared.id])
  const second = packet('1.3', [shared, { id: 'second', prompt: 'Other definition', answer: 'Other term' }])
  const extra = packet('1.4', [{ id: 'extra', prompt: 'Extra definition', answer: 'Extra term' }])
  const packets = [extra, second, first]
  const scope = { course: 'world', topics: ['1.2', '1.3', '1.5'] }

  const guest = buildMixedVocab(packets, scope, false)!
  expect(guest.content.practiceIds).toEqual(['shared', 'second'])
  expect(guest.content.cards.map(card => card.id)).toEqual(['shared', 'second'])
  expect(guest.scope.sources.second).toEqual({ topic: '1.3', version: second.version })
  expect((await resolveVersionedStudyItem('second', guest.scope.sources.second.version, packets))?.check('Other term')).toBe(true)
  expect(guest.scope.topics).toEqual(['1.2', '1.3'])

  const signedIn = buildMixedVocab(packets, scope, true)!
  expect(signedIn.content.cards.map(card => card.id)).toEqual(['shared', 'bank', 'second'])
  expect(signedIn.scope.version).toBe(guest.scope.version)
  expect(buildMixedVocab([first, { ...second, version: 'updated' }], scope, true)?.scope.version).not.toBe(guest.scope.version)
  expect(buildMixedVocab([first, extra], scope, true)).toBeUndefined()
})
