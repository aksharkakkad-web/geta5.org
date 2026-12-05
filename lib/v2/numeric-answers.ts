const maxLength = 60
const decimalPattern = /^([+-]?)(\d*)(?:\.(\d*))?$/

function rational(value: string): [bigint, bigint] | null {
  const answer = value.trim().replace(/−/g, '-')
  if (!answer || answer.length > maxLength) return null

  const fraction = /^([+-]?\d+)\s*\/\s*([+-]?\d+)$/.exec(answer)
  if (fraction) {
    const denominator = BigInt(fraction[2])
    return denominator === BigInt(0) ? null : [BigInt(fraction[1]), denominator]
  }

  // MathLive may serialize a one-digit numerator or denominator without braces.
  const latex = /^([+-]?)\\frac(?:\{([+-]?\d+)\}|(\d))(?:\{([+-]?\d+)\}|(\d))$/.exec(answer)
  if (latex) {
    const numerator = BigInt(latex[2] ?? latex[3])
    const denominator = BigInt(latex[4] ?? latex[5])
    return denominator === BigInt(0) ? null : [latex[1] === '-' ? -numerator : numerator, denominator]
  }

  const decimal = decimalPattern.exec(answer)
  if (!decimal || (!decimal[2] && !decimal[3])) return null
  const [, sign, whole, digits = ''] = decimal
  return [BigInt(sign + whole + digits), BigInt(10) ** BigInt(digits.length)]
}

export function isNumericAnswer(value: unknown): value is string {
  return typeof value === 'string' && value.length <= maxLength && rational(value) !== null
}

/** Compare exact values without floating-point coercion or evaluating expressions. */
export function checkNumericAnswer(answer: unknown, keys: string[][]): boolean {
  if (!Array.isArray(answer) || answer.length !== keys.length || !answer.every(isNumericAnswer)) {
    throw new Error('Invalid numeric answer')
  }
  return keys.every((accepted, index) => {
    const [numerator, denominator] = rational(answer[index])!
    return accepted.some(value => {
      const key = rational(value)
      return key !== null && numerator * key[1] === key[0] * denominator
    })
  })
}
