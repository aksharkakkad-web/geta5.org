import { checkAlgebraicAnswer } from '@/lib/v2/algebraic-answers'

describe('exact Calc polynomial answers', () => {
  it.each([
    ['x', '2(x+1)', '2x+2'],
    ['x', '(x-1)(x+1)', 'x^2-1'],
    ['x', '(x+1)^3', 'x^3+3x^2+3x+1'],
    ['x', '(x+1)^2/2', '.5x^2+x+0.5'],
    ['x', '(300x^92-16)x^7-7', '300x^{99}-16x^7-7'],
    ['x', String.raw`\frac{x^2+2x}{4}+\frac14`, '(x+1)^2/4'],
    ['x', String.raw`\left(x+2\right)\cdot\left(x−2\right)`, 'x^2-4'],
    ['x', String.raw`\frac{\frac{x}{2}}{\frac{1}{4}}`, '2x'],
    ['x', 'x/3+x/3+x/3', 'x'],
    ['x', '0.1+0.2', '0.3'],
    ['x', '1/2*x', String.raw`\tfrac{1}{2}\,x`],
    ['r', '4πr^2', String.raw`\pi r(2r+2r)`],
    ['r', String.raw`2\pi\times r\cdot2r`, '4πr^2'],
    ['t', String.raw`−32t+40`, '8(5-4t)'],
    ['x', 'x-x', '0'],
    ['x', '-(x^2-2x)', '-x^2+2x'],
  ])('matches equivalent %s polynomials %s and %s', (variable, input, expression) => {
    expect(checkAlgebraicAnswer(input, { variable, expression })).toBe(true)
  })

  it.each([
    ['x', 'x', '-x'],
    ['x', 'x^2', 'x^3'],
    ['x', '-x^2', '(-x)^2'],
    ['x', '2(x+1)', '2x+1'],
    ['r', '12.566r^2', String.raw`4\pi r^2`],
    ['x', '0.333333', '1/3'],
  ])('rejects unequal %s polynomials %s and %s', (variable, input, expression) => {
    expect(checkAlgebraicAnswer(input, { variable, expression })).toBe(false)
  })

  it.each([
    '(x^2-1)/(x-1)',
    String.raw`\frac{x^2-1}{x-1}`,
    'x/(x-x+1)',
    '0*(1/x)',
    '0/0',
    'x^-1',
    'x^{1/2}',
    '(x-x)^0',
    'x^0',
    '2^2^3',
    'x+sin(x)',
    String.raw`\sqrt{x^2}`,
    String.raw`x+\placeholder{}`,
    'x+y',
    '1/2x',
    '1 2x',
    String.raw`2\frac13`,
    String.raw`\frac{x}{2`,
    'x+(1}',
    'x**2',
    'x=2',
    'x^1000000000',
    '(x^127)^2',
    'π^9',
    '9'.repeat(100),
    '(123456789012345678901234x)^128',
    'x+'.repeat(100) + '0',
    ' '.repeat(400) + 'x',
    '',
  ])('returns the self-check result for unsupported input %s', input => {
    expect(checkAlgebraicAnswer(input, { variable: 'x', expression: 'x+1' })).toBeNull()
  })

  it('returns the self-check result for unsupported keys', () => {
    expect(checkAlgebraicAnswer('x+1', { variable: 'x', expression: '1/(x+1)' })).toBeNull()
    expect(checkAlgebraicAnswer('2', { variable: '__proto__', expression: '2' })).toBeNull()
  })
})
