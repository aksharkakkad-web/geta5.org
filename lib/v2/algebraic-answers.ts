export type AlgebraicAnswerKey = { variable: string; expression: string }

type Rational = readonly [numerator: bigint, denominator: bigint]
type Polynomial = Map<number, Rational>

const zero = BigInt(0)
const one = BigInt(1)
const ten = BigInt(10)
const coefficientLimit = one << BigInt(512)
const maxDegree = 128
const maxPiDegree = 8
const degreeStride = maxPiDegree + 1
const maxTextLength = 384
const maxTokens = 160
const maxOperations = 12_000
const decimalPattern = /^(?:\d+(?:\.\d*)?|\.\d+)$/
const fractionCommands = new Set(['\\frac', '\\dfrac', '\\tfrac'])

class UnsupportedExpression extends Error {}

function unsupported(): never {
  throw new UnsupportedExpression()
}

function rational(numerator: bigint, denominator = one): Rational {
  if (denominator === zero) unsupported()
  if (numerator === zero) return [zero, one]
  if (denominator < zero) {
    numerator = -numerator
    denominator = -denominator
  }
  let divisor = numerator < zero ? -numerator : numerator
  let remainder = denominator
  while (remainder !== zero) [divisor, remainder] = [remainder, divisor % remainder]
  const reducedNumerator = numerator / divisor
  const reducedDenominator = denominator / divisor
  if (reducedNumerator > coefficientLimit || reducedNumerator < -coefficientLimit || reducedDenominator > coefficientLimit) {
    unsupported()
  }
  return [reducedNumerator, reducedDenominator]
}

function constant(coefficient: bigint): Polynomial {
  return coefficient === zero ? new Map() : new Map([[0, [coefficient, one]]])
}

function addTerm(result: Polynomial, degree: number, [numerator, denominator]: Rational) {
  const [previous, scale] = result.get(degree) ?? [zero, one]
  const value = rational(previous * denominator + numerator * scale, scale * denominator)
  if (value[0] === zero) result.delete(degree)
  else result.set(degree, value)
}

function tokenize(text: string): string[] {
  if (text.length > maxTextLength) unsupported()
  const tokens = text.replace(/−/gu, '-').replace(/[·×]/gu, '*')
    .replace(/\\left(?=\s*\()|\\right(?=\s*\))|\\[,;:! ]/g, ' ')
    .match(/\\[a-z]+|\d+(?:\.\d*)?|\.\d+|\S/giu) ?? []
  if (!tokens.length || tokens.length > maxTokens) unsupported()
  return tokens.map(token => token === '\\cdot' || token === '\\times' ? '*' : token)
}

function isPi(token: string | undefined) {
  return token === 'π' || token === '\\pi'
}

class PolynomialParser {
  private position = 0
  private operations = 0

  constructor(private tokens: string[], private variable: string) {}

  parse(): Polynomial {
    const result = this.sum()
    if (this.peek() !== undefined) unsupported()
    return result
  }

  private peek(): string | undefined {
    return this.tokens[this.position]
  }

  private take(): string {
    const token = this.peek()
    if (token === undefined) unsupported()
    this.position += 1
    return token
  }

  private expect(token: string) {
    if (this.take() !== token) unsupported()
  }

  private sum(): Polynomial {
    const result = this.product()
    while (this.peek() === '+' || this.peek() === '-') {
      const sign = this.take() === '-' ? -one : one
      for (const [degree, [numerator, denominator]] of this.product()) {
        this.spend()
        addTerm(result, degree, [sign * numerator, denominator])
      }
    }
    return result
  }

  private product(): Polynomial {
    let result = this.unary()
    for (;;) {
      const token = this.peek()
      if (token === '*') {
        this.take()
        result = this.multiply(result, this.unary())
      } else if (token === '/') {
        this.take()
        const start = this.position
        const denominator = this.unary()
        // Inline division followed by juxtaposition has two common readings.
        if (this.implicitFactor(this.peek())) unsupported()
        result = this.divide(result, denominator, start)
      } else if (this.implicitFactor(token)) {
        // A digit followed directly by a fraction can denote a mixed number.
        if (fractionCommands.has(token) && decimalPattern.test(this.tokens[this.position - 1])) unsupported()
        result = this.multiply(result, this.unary())
      } else {
        return result
      }
    }
  }

  private implicitFactor(token: string | undefined): token is string {
    return token !== undefined && (token === '(' || token === '{' || token === this.variable || isPi(token) || fractionCommands.has(token))
  }

  private unary(): Polynomial {
    if (this.peek() === '+') {
      this.take()
      return this.unary()
    }
    if (this.peek() === '-') {
      this.take()
      return this.multiply(constant(-one), this.unary())
    }
    const start = this.position
    const base = this.atom()
    if (this.peek() !== '^') return base
    const end = this.position
    this.take()
    const exponent = this.exponent()
    // Avoid accepting a zeroth power that may be undefined at a zero of its base.
    if (exponent === 0 && (base.size === 0 || this.usesSymbol(start, end))) unsupported()
    let result = constant(one)
    let factor = base
    for (let power = exponent; power > 0; power = Math.floor(power / 2)) {
      if (power % 2 === 1) result = this.multiply(result, factor)
      if (power > 1) factor = this.multiply(factor, factor)
    }
    return result
  }

  private exponent(): number {
    const start = this.take()
    const close = start === '{' ? '}' : start === '(' ? ')' : null
    const digits = close ? this.take() : start
    if (!/^\d{1,3}$/.test(digits) || Number(digits) > maxDegree) unsupported()
    if (close) this.expect(close)
    return Number(digits)
  }

  private atom(): Polynomial {
    const token = this.take()
    if (token === '(' || token === '{') return this.group(token === '(' ? ')' : '}')
    if (fractionCommands.has(token)) {
      const numerator = this.fractionArgument()
      const start = this.position
      return this.divide(numerator, this.fractionArgument(), start)
    }
    if (token === this.variable) return new Map([[degreeStride, [one, one]]])
    if (isPi(token)) return new Map([[1, [one, one]]])
    if (!decimalPattern.test(token) || token.length > 24) unsupported()
    const [whole, digits = ''] = token.split('.')
    const coefficient = rational(BigInt(whole + digits), ten ** BigInt(digits.length))
    return coefficient[0] === zero ? new Map() : new Map([[0, coefficient]])
  }

  private group(close: string): Polynomial {
    const result = this.sum()
    this.expect(close)
    return result
  }

  private fractionArgument(): Polynomial {
    const token = this.take()
    if (token === '{') return this.group('}')
    if (token === this.variable) return new Map([[degreeStride, [one, one]]])
    if (isPi(token)) return new Map([[1, [one, one]]])
    if (!/^\d+$/.test(token)) unsupported()
    // TeX's unbraced arguments each consume one token, as in MathLive's \frac12.
    if (token.length > 1) this.tokens.splice(this.position, 0, token.slice(1))
    return constant(BigInt(token[0]))
  }

  private usesSymbol(start: number, end = this.position): boolean {
    return this.tokens.slice(start, end).some(token => token === this.variable || isPi(token))
  }

  private divide(numerator: Polynomial, denominator: Polynomial, start: number): Polynomial {
    const divisor = denominator.get(0)
    if (!divisor || denominator.size !== 1 || this.usesSymbol(start)) unsupported()
    const [divisorNumerator, divisorDenominator] = divisor
    const result: Polynomial = new Map()
    for (const [degree, [value, scale]] of numerator) {
      this.spend()
      result.set(degree, rational(value * divisorDenominator, scale * divisorNumerator))
    }
    return result
  }

  private multiply(left: Polynomial, right: Polynomial): Polynomial {
    const result: Polynomial = new Map()
    for (const [leftDegree, [leftNumerator, leftDenominator]] of left) {
      for (const [rightDegree, [rightNumerator, rightDenominator]] of right) {
        this.spend()
        const variablePower = Math.floor(leftDegree / degreeStride) + Math.floor(rightDegree / degreeStride)
        const piPower = leftDegree % degreeStride + rightDegree % degreeStride
        if (variablePower > maxDegree || piPower > maxPiDegree) unsupported()
        addTerm(result, leftDegree + rightDegree, [leftNumerator * rightNumerator, leftDenominator * rightDenominator])
      }
    }
    return result
  }

  private spend() {
    this.operations += 1
    if (this.operations > maxOperations) unsupported()
  }
}

/** Compare bounded all-real polynomials over exact rational coefficients in the variable and π. */
export function checkAlgebraicAnswer(input: string, key: AlgebraicAnswerKey): boolean | null {
  if (!/^[a-z]$/i.test(key.variable)) return null
  try {
    const expected = new PolynomialParser(tokenize(key.expression), key.variable).parse()
    const answer = new PolynomialParser(tokenize(input), key.variable).parse()
    if (answer.size !== expected.size) return false
    for (const [degree, [numerator, denominator]] of answer) {
      const coefficient = expected.get(degree)
      if (coefficient?.[0] !== numerator || coefficient[1] !== denominator) return false
    }
    return true
  } catch (error) {
    if (error instanceof UnsupportedExpression) return null
    throw error
  }
}
