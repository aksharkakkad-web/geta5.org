import { CalcBlocks, CalcFigure, CalcMath } from '@/components/v2/study/CalcMath'
import type { Choice, WrittenQuestion } from '@/lib/v2/classroom-model'

export function ClassroomMathText({ text, calc = false }: { text: string; calc?: boolean }) {
  return calc ? <CalcMath inline>{text}</CalcMath> : <>{text}</>
}

export function ClassroomChoiceContent({ choice, calc }: { choice: Choice; calc?: boolean }) {
  return <span className="v2-classroom-choice-content">
    <ClassroomMathText text={choice.text} calc={calc} />
    {choice.image && <img className="v2-classroom-choice-image" src={choice.image.src} alt={choice.image.alt}
      loading="lazy" referrerPolicy="no-referrer" />}
  </span>
}

export function ClassroomMathContext({ practice }: { practice?: WrittenQuestion['mathPractice'] }) {
  if (!practice?.blocks && !practice?.figure) return null
  return <div className="v2-classroom-stimulus">
    {practice.blocks && <CalcBlocks blocks={practice.blocks} />}
    {practice.figure && <CalcFigure figure={practice.figure} />}
  </div>
}
