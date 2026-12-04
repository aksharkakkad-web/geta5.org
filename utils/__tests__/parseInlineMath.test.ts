import React from 'react'

jest.mock('@/components/KatexRenderer', () => ({
  __esModule: true,
  default: function KatexRenderer({ formula, displayMode }: { formula: string; displayMode: boolean }) {
    return null
  },
}))

import { parseInlineMath } from '@/utils/parseInlineMath'

type ParsedElement = React.ReactElement<{ children?: React.ReactNode; formula?: string; displayMode?: boolean }>
function meaningfulElements(result: React.ReactNode): ParsedElement[] {
  return React.Children.toArray(result).filter((node): node is ParsedElement =>
    React.isValidElement<ParsedElement['props']>(node) && (node.type !== 'span' || node.props.children !== '')
  )
}

describe('parseInlineMath', () => {
  it('returns empty text for an empty string', () => {
    expect(parseInlineMath('')).toBe('')
  })

  it('preserves plain text without introducing a math node', () => {
    expect(parseInlineMath('hello world')).toBe('hello world')
  })

  it('creates a KatexRenderer node for an isolated $formula$ token', () => {
    const nodes = meaningfulElements(parseInlineMath('$x^2$'))
    expect(nodes).toHaveLength(1)
    const el = nodes[0]
    expect(el.props.formula).toBe('x^2')
    expect(el.props.displayMode).toBe(false)
  })

  it('splits mixed text and math into three ordered nodes', () => {
    const nodes = meaningfulElements(parseInlineMath('Area is $\\pi r^2$ always'))
    expect(nodes).toHaveLength(3)
    expect((nodes[0]).props.children).toBe('Area is ')
    expect((nodes[1]).props.formula).toBe('\\pi r^2')
    expect((nodes[2]).props.children).toBe(' always')
  })

  it('handles multiple math tokens in one string', () => {
    const nodes = meaningfulElements(parseInlineMath('$a$ and $b$'))
    expect(nodes).toHaveLength(3) // KatexRenderer, span(' and '), KatexRenderer
    expect((nodes[0]).props.formula).toBe('a')
    expect((nodes[2]).props.formula).toBe('b')
  })
})
