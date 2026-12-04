import staging from '@/components/v2/study/topic-1.1-staging.json'
import tapestry from '@/public/data/ap-world-history/mcq/unit-1.json'
import exchange from '@/public/data/ap-world-history/mcq/unit-2.json'
import { choiceLetters, type BankQuestion } from '@/components/v2/classroom/question-bank/model'

type SourceItem = {
  id: string
  question: string
  stimulus: { content: unknown } | null
  choices: { id: string; text: string; is_correct: boolean }[]
}

function fixture(source: SourceItem, topic: string, label: string, version: string): BankQuestion {
  const correctIndex = source.choices.findIndex(choice => choice.is_correct)
  const stimulus = source.stimulus?.content
  if (source.stimulus && typeof stimulus !== 'string') throw new Error('Expected a text stimulus in the demo fixture.')
  return {
    id: source.id, kind: 'mcq', version, topic, label,
    prompt: source.question,
    stimulus: typeof stimulus === 'string' ? stimulus : null,
    choices: source.choices.map(choice => choice.text),
    answer: choiceLetters[correctIndex] ?? null,
  }
}

const eastAsia = '1.1 East Asia'
const eastAsiaBank = [
  'Civil service examinations',
  'Education and social mobility',
  'Confucian principles in government',
  'Education and the Song state',
  'Recruiting imperial officials',
  'Evaluating a claim about opportunity',
]
const eastAsiaQuestions = eastAsiaBank.map((label, index) =>
  fixture(staging.mcq.questions[index], eastAsia, label, 'world-1.1-staging-1'))

const tradeQuestions = [
  fixture(exchange.questions[0], '2.1 The Silk Roads', 'Caravanserais and trade', 'demo-legacy-world-2'),
  fixture(exchange.questions[5], '2.1 The Silk Roads', 'Exchange beyond trade', 'demo-legacy-world-2'),
  fixture(exchange.questions[1], '2.2 The Mongol Empire', 'Mongol policies and Eurasian trade', 'demo-legacy-world-2'),
  fixture(exchange.questions[6], '2.3 The Indian Ocean', 'Monsoon winds and maritime trade', 'demo-legacy-world-2'),
]

const starterSet = [...eastAsiaQuestions, ...tradeQuestions]
const alternatives = [
  fixture(tapestry.questions[0], eastAsia, 'Civil service and state power', 'demo-legacy-world-1'),
  fixture(exchange.questions[7], '2.1 The Silk Roads', 'Reports of travel and exchange', 'demo-legacy-world-2'),
  fixture(exchange.questions[14], '2.3 The Indian Ocean', 'Merchant diaspora communities', 'demo-legacy-world-2'),
]
export const bank = [...starterSet, ...alternatives]
export const initialIds = starterSet.map(item => item.id)
