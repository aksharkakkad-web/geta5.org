'use client'

import { useId } from 'react'
import { isWrittenQuestion, type ClassroomQuestion } from '@/lib/v2/classroom-model'
import StimulusImage from '@/components/v2/study/StimulusImage'
import StimulusTable from '@/components/v2/study/StimulusTable'
import { ClassroomChoiceContent, ClassroomMathContext, ClassroomMathText } from './ClassroomMath'
import ClassroomDocuments from './ClassroomDocuments'
import ClassroomPassage from './ClassroomPassage'
import ClassroomQuestionSource from './ClassroomQuestionSource'

export function assignmentQuestionLabel(question: ClassroomQuestion, calc = false) {
  if (question.activity === 'vocab') return 'Vocabulary'
  if (isWrittenQuestion(question)) {
    if (question.mathPractice || question.version === 'teacher-v1') return 'Written response'
    return calc && question.source ? 'Released FRQ' : question.activity.toUpperCase()
  }
  return 'Multiple choice'
}

export default function AssignmentQuestionPreview({ question, student = false, calc = false }: {
  question: ClassroomQuestion
  student?: boolean
  calc?: boolean
}) {
  const group = useId()
  const written = isWrittenQuestion(question) ? question : undefined
  const passage = 'stimulus' in question ? question.stimulus : null
  const table = 'stimulusTable' in question ? question.stimulusTable : undefined
  const image = 'stimulusImage' in question ? question.stimulusImage : undefined

  return <div className="v2-assignment-question-preview">
    {image && <div className="v2-classroom-stimulus"><StimulusImage image={image} /></div>}
    {table ? <div className="v2-classroom-stimulus"><StimulusTable table={table} /></div>
      : written?.passage ? <div className="v2-classroom-stimulus"><ClassroomPassage passage={written.passage} /></div>
        : passage && <p className="v2-classroom-stimulus"><ClassroomMathText text={passage} calc={calc} /></p>}
    {written && <>
      <ClassroomMathContext practice={written.mathPractice} />
      <ClassroomQuestionSource source={written.source} />
      <ClassroomDocuments documents={written.documents} />
    </>}
    <fieldset>
      <legend><ClassroomMathText calc={calc} text={written?.mathPractice?.blocks ? 'Solve the problem' : question.prompt} /></legend>
      {isWrittenQuestion(question) ? student ? question.parts.map(part => <label className="v2-classroom-written-part" key={part.id}>
        <span><ClassroomMathText calc={calc} text={question.activity === 'saq' ? `${part.id.toUpperCase()}. ${part.prompt}`
          : question.parts.length === 1 && part.prompt === question.prompt ? 'Your response' : part.prompt} /></span>
        <textarea className="g5-input" rows={4} />
      </label>) : (question.activity === 'saq' || question.parts.length !== 1 || question.parts[0].prompt !== question.prompt)
        && <ol>{question.parts.map(part => <li key={part.id}><ClassroomMathText text={part.prompt} calc={calc} /></li>)}</ol>
        : question.activity === 'vocab' ? student
          ? <label className="g5-field">Your answer<input className="g5-input" /></label>
          : <p>Expected term: {question.correctTerm}</p>
          : student ? question.choices.map(choice => <label className="v2-classroom-choice" key={choice.id}>
            <input type="radio" name={group} value={choice.id} /><span>{choice.id.toUpperCase()}</span><ClassroomChoiceContent choice={choice} calc={calc} />
          </label>) : <ul className="v2-question-options">{question.choices.map(choice => <li key={choice.id}
            className="v2-question-option" data-correct={choice.id === question.correctChoiceId}>
            <strong>{choice.id.toUpperCase()}.</strong>
            <div><ClassroomChoiceContent choice={choice} calc={calc} />{choice.id === question.correctChoiceId && <p className="v2-question-correct g5-caption">Correct answer</p>}</div>
          </li>)}</ul>}
    </fieldset>
  </div>
}
