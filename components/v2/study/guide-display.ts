type MarkdownNode = {
  type: string
  tagName?: string
  value?: string
  properties?: { href?: string; className?: string[] }
  children?: MarkdownNode[]
}

const element = (tagName: string, children: MarkdownNode[], className?: string): MarkdownNode => ({
  type: 'element', tagName, children, ...(className && { properties: { className: [className] } }),
})

const text = (value: string): MarkdownNode => ({ type: 'text', value })

/** Place appended citations under the reading without removing links written into a sentence. */
export function guideCitations() {
  return (root: MarkdownNode) => {
    const sources = new Map<string, MarkdownNode>()
    for (const paragraph of root.children ?? []) {
      const children = paragraph.children
      if (paragraph.tagName !== 'p' || !children?.length) continue
      const cited: MarkdownNode[] = []
      let split = children.length
      while (split > 0) {
        const child = children[split - 1]
        if (child.tagName === 'a' && /^https:\/\//i.test(child.properties?.href ?? '')) cited.unshift(child)
        else if (child.type !== 'text' || !/^[\s·.;,|]*$/.test(child.value ?? '')) break
        split -= 1
      }
      const prose = children[split - 1]
      if (!cited.length || prose?.type !== 'text' || !/[.!?…][”"]?\s*$/.test(prose.value ?? '')) continue
      paragraph.children = children.slice(0, split)
      for (const citation of cited) {
        const label = (citation.children ?? []).map(child => child.value ?? '').join('')
        sources.set(citation.properties?.href + ' ' + label, citation)
      }
    }
    if (sources.size) root.children?.push(element('details', [
      element('summary', [text('Sources')]),
      element('ul', [...sources.values()].map(link => element('li', [link]))),
    ], 'study-source-references'))
  }
}

/** Give unstyled review bullets a visual anchor using terms already in that topic's vocabulary. */
export function guideTermEmphasis(terms: string[]) {
  const escaped = [...new Set(terms)].filter(term => term.length >= 4 && term.length <= 60)
    .sort((a, b) => b.length - a.length).map(term => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const pattern = escaped.length && new RegExp('(^|[^\\p{L}\\p{N}])(' + escaped.join('|') + ')(?=$|[^\\p{L}\\p{N}])', 'iu')

  return (root: MarkdownNode) => {
    if (!pattern) return
    const hasStrong = (node: MarkdownNode): boolean =>
      node.tagName === 'strong' || (node.children ?? []).some(hasStrong)
    const mark = (node: MarkdownNode): boolean => {
      const children = node.children ?? []
      for (const [index, child] of children.entries()) {
        if (child.tagName === 'a' || child.tagName === 'code') continue
        if (child.type !== 'text') {
          if (mark(child)) return true
          continue
        }
        const value = child.value ?? ''
        const match = pattern.exec(value)
        if (!match) continue
        const start = match.index + match[1].length
        children.splice(index, 1,
          text(value.slice(0, start)),
          element('strong', [text(match[2])]),
          text(value.slice(start + match[2].length)),
        )
        return true
      }
      return false
    }
    const visit = (node: MarkdownNode) => {
      if (node.tagName === 'li') {
        if (!hasStrong(node)) mark(node)
      } else node.children?.forEach(visit)
    }
    visit(root)
  }
}
