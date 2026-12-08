'use client'

import { useEffect, useId, useRef, useState } from 'react'
import type { MathfieldElement } from 'mathlive'
import { V2LoadingLine } from '@/components/v2/V2Loading'
import { CalcMath } from './CalcMath'
import 'mathlive/fonts.css'

const symbols = [
  ['Definite integral', String.raw`\int_a^b`, String.raw`\int_{#?}^{#?} #0\,dx`],
  ['Indefinite integral', String.raw`\int`, String.raw`\int #0\,dx`],
  ['Derivative', String.raw`\frac{d}{dx}`, String.raw`\frac{d}{dx}\left(#0\right)`],
  ['Limit', String.raw`\lim`, String.raw`\lim_{x\to #?} #0`],
  ['Sum', String.raw`\sum`, String.raw`\sum_{i=#?}^{#?} #0`],
  ['Fraction', String.raw`\frac ab`, String.raw`\frac{#@}{#?}`],
  ['Power', 'x^n', '^{#?}'],
  ['Square root', String.raw`\sqrt{x}`, String.raw`\sqrt{#0}`],
  ['Prime', String.raw`{}^{\prime}`, "'"],
  ['Pi', String.raw`\pi`, String.raw`\pi`],
  ['Infinity', String.raw`\infty`, String.raw`\infty`],
  ['Plus or minus', String.raw`\pm`, String.raw`\pm`],
]
const numericSymbols = [
  ['Insert minus sign', '-', '-'],
  ['Insert decimal point', '.', '.'],
  ['Fraction', String.raw`\frac ab`, String.raw`\frac{#@}{#?}`],
]
const arrows = [
  ['Move cursor left', '←', 'moveToPreviousChar'],
  ['Move cursor right', '→', 'moveToNextChar'],
] as const

export function CalcMathField({ label, value, onChange, onCommit, numeric = false, readOnly = false, focusOnMount = false }: {
  label: string; value: string; onChange: (value: string) => void; onCommit: () => void
  numeric?: boolean; readOnly?: boolean; focusOnMount?: boolean
}) {
  const id = useId()
  const host = useRef<HTMLDivElement>(null)
  const field = useRef<MathfieldElement | null>(null)
  const latest = useRef({ value, onChange, onCommit, readOnly })
  useEffect(() => { latest.current = { value, onChange, onCommit, readOnly } }, [value, onChange, onCommit, readOnly])
  const focusOrigin = useRef<Element | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'unavailable'>('loading')

  useEffect(() => {
    let cancelled = false
    let mounted: MathfieldElement | undefined
    const target = host.current!
    focusOrigin.current = focusOnMount ? document.activeElement : null
    void import('mathlive').then(({ MathfieldElement }) => {
      if (cancelled) return
      MathfieldElement.fontsDirectory = null
      MathfieldElement.soundsDirectory = null
      MathfieldElement.computeEngine = null
      const math = new MathfieldElement()
      mounted = math
      math.setAttribute('aria-labelledby', id + '-label')
      math.setAttribute('aria-describedby', id + '-help')
      math.setAttribute('aria-label', label)
      math.mathVirtualKeyboardPolicy = 'auto'
      math.value = latest.current.value
      math.readOnly = latest.current.readOnly
      target.append(math)
      math.menuItems = []
      math.keybindings = math.keybindings.filter(({ command }) =>
        !Array.isArray(command) || command[0] !== 'switchMode' || command[1] !== 'latex')
      math.addEventListener('click', () => { if (!math.hasFocus()) math.focus() })
      // MathLive's on-screen Return commits through beforeinput instead of keydown.
      math.addEventListener('beforeinput', event => {
        const input = event as InputEvent
        if ((input.inputType || input.data) !== 'insertLineBreak' || input.isComposing) return
        event.preventDefault()
        latest.current.onCommit()
      })
      math.addEventListener('input', () => {
        const limit = numeric ? 96 : 1500
        if (math.value.length > limit) math.setValue(latest.current.value, { silenceNotifications: true })
        else {
          latest.current.value = math.value
          latest.current.onChange(math.value)
        }
      })
      field.current = math
      if (focusOrigin.current && focusOrigin.current === document.activeElement) math.focus()
      setStatus('ready')
    }).catch(() => {
      if (!cancelled) {
        mounted?.remove()
        setStatus('unavailable')
      }
    })
    return () => {
      cancelled = true
      mounted?.remove()
      if (field.current === mounted) field.current = null
    }
  }, [id, label, numeric, focusOnMount])

  useEffect(() => {
    if (!field.current) return
    if (field.current.value !== value) field.current.setValue(value, { silenceNotifications: true })
    field.current.readOnly = readOnly
  }, [value, readOnly])

  return <div className="calc-study-math-entry">
    <label id={id + '-label'} className="g5-label" htmlFor={status === 'unavailable' && numeric ? id : undefined}
      onClick={() => field.current?.focus()}>{label}</label>
    <div ref={host} />
    {status === 'loading' && <V2LoadingLine field message="Loading math editor…" />}
    {status === 'unavailable' && (numeric
      ? <input id={id} className="g5-input" inputMode="decimal" enterKeyHint="go" value={value} readOnly={readOnly} maxLength={96}
        ref={input => { if (focusOrigin.current && focusOrigin.current === document.activeElement) input?.focus() }}
        onChange={event => onChange(event.currentTarget.value)} />
      : <p className="g5-caption" role="status">The math editor couldn’t load. Work it out on paper, then check the solution.</p>)}
    {status === 'ready' && !readOnly && <>
      <p id={id + '-help'} className="g5-caption g5-muted">{numeric ? 'Use the arrow keys to move.' : 'Use the arrow keys to move. Press Tab or tap a blank to fill it.'}</p>
      <div className="calc-study-symbols" role="group" aria-label={'Math keys for ' + label}>
        {arrows.map(([name, symbol, command]) => <button key={name} type="button" className="g5-button g5-button--secondary"
          aria-label={name} title={name} onClick={() => {
            const math = field.current
            math?.focus()
            math?.executeCommand(command)
          }}>{symbol}</button>)}
        {(numeric ? numericSymbols : symbols).map(([name, symbol, insertion]) => <button key={name} type="button"
          className="g5-button g5-button--secondary" aria-label={name} title={name} onClick={() => {
            const math = field.current
            math?.focus()
            math?.insert(insertion, { format: 'latex', selectionMode: 'placeholder' })
          }}><span aria-hidden><CalcMath inline>{'$' + symbol + '$'}</CalcMath></span></button>)}
      </div>
    </>}
  </div>
}
