import { createElement as h, Fragment } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ReactMarkdown from 'react-markdown'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'

const mathPlugins = [remarkMath]
const htmlPlugins = [rehypeKatex]

function checkedMarkup(markup, label) {
  const error = /<span class="katex-error"[^>]*>[\s\S]*?<\/span>/.exec(markup)
  if (error) throw new Error(`Invalid LaTeX in ${label}: ${error[0]}`)
  return markup
}

function markdown(value, inline = false) {
  return h(ReactMarkdown, {
    skipHtml: true,
    remarkPlugins: mathPlugins,
    rehypePlugins: htmlPlugins,
    ...(inline ? { components: { p: ({ children }) => h(Fragment, null, children) } } : {}),
  }, value)
}

function blockList(blocks, label) {
  return blocks.map((block, index) => block.type === 'table' ? h('div', {
    className: 'g5-learning-table-scroll',
    role: 'region',
    'aria-label': label + ' table',
    tabIndex: 0,
    key: index,
  }, h('table', { className: 'g5-learning-table' },
    h('thead', null, h('tr', null, ...block.columns.map((cell, column) =>
      h('th', { key: column, scope: 'col' }, markdown(cell, true))))),
    h('tbody', null, ...block.rows.map((row, rowIndex) => h('tr', { key: rowIndex },
      ...row.map((cell, column) => column === 0
        ? h('th', { key: column, scope: 'row' }, markdown(cell, true))
        : h('td', { key: column }, markdown(cell, true)))))),
  )) : h('div', { className: 'calc-prose-block', key: index }, markdown(block.markdown)))
}

function plot({ id, title, description, caption, bounds, curve, points, ticks, verticalLabel = "f(x)" }) {
  const [xmin, xmax, ymin, ymax] = bounds
  const x = value => 48 + (value - xmin) * 516 / (xmax - xmin)
  const y = value => 20 + (ymax - value) * 226 / (ymax - ymin)
  const xAxis = y(0)
  const yAxis = x(0)
  const tick = value => String(value).replace('-', '−')
  return h('figure', { className: 'calc-guide-figure' },
    h('svg', { viewBox: '0 0 600 275', role: 'img', 'aria-labelledby': id + '-title ' + id + '-description' },
      h('title', { id: id + '-title' }, title),
      h('desc', { id: id + '-description' }, description),
      h('path', { className: 'calc-axis', d: `M48 ${xAxis}H576 M${yAxis} 18V250` }),
      ...ticks.map(value => h('g', { key: value },
        h('path', { className: 'calc-axis', d: `M${x(value)} ${xAxis - 4}v8` }),
        h('text', { x: x(value), y: xAxis + 19, textAnchor: 'middle' }, tick(value)),
      )),
      h('text', { x: 584, y: xAxis + 4 }, 'x'),
      h('text', { x: yAxis + 8, y: 16 }, verticalLabel),
      h('polyline', { className: 'calc-curve', points: curve.map(([a, b]) => `${x(a).toFixed(2)},${y(b).toFixed(2)}`).join(' ') }),
      ...points.map(({ at, value, label, dx, dy, open }) => h('g', { key: at },
        h('circle', { className: open ? 'calc-plot-point calc-plot-hole' : 'calc-plot-point', cx: x(at), cy: y(value), r: open ? 8 : 5 }),
        label && h('text', { x: x(at) + dx, y: y(value) + dy }, label),
      )),
    ),
    h('figcaption', null, markdown(caption, true)),
  )
}

function workedFigure(figure) {
  if (figure.type === 'derivative-sign') {
    const curve = Array.from({ length: 201 }, (_, step) => {
      const x = -2.7 + step * 6.4 / 200
      return [x, (x + 2) * (x - 1) ** 2 * (x - 3)]
    })
    return plot({
      id: figure.type, title: 'Graph of the example derivative', verticalLabel: 'f′(x)',
      description: 'The derivative crosses from positive to negative at negative two, touches zero at one, and crosses from negative to positive at three.',
      caption: figure.caption, bounds: [-2.7, 3.7, -25, 66], curve,
      points: [-2, 1, 3].map(at => ({ at, value: 0 })), ticks: [-2, 1, 3],
    })
  }
  if (figure.type !== 'candidate-values') throw new Error(`Unknown guide figure ${figure.type}`)
  return plot({
    id: figure.type, title: 'Graph of the example function on its closed interval', verticalLabel: 'g(x)',
    description: 'The graph descends from the left endpoint negative two, two to the corner one, one half, then rises to the right endpoint three, three and one half.',
    caption: figure.caption, bounds: [-2.5, 3.6, -0.45, 4.35],
    curve: [[-2, 2], [1, 0.5], [3, 3.5]], ticks: [-2, 1, 3],
    points: [{ at: -2, value: 2, label: '(−2, 2)', dx: 9, dy: -10 },
      { at: 1, value: 0.5, label: '(1, ½)', dx: 10, dy: 3 },
      { at: 3, value: 3.5, label: '(3, 3½)', dx: -61, dy: -10 }],
  })
}

function criticalPointFigures(prefix) {
  const examples = [
    {
      kind: 'Smooth point', id: 'smooth-point', fn: x => x * x,
      caption: String.raw`$f(x)=x^2$. The curve flattens at zero, where $f'(0)=0$.`,
      description: 'An upward-opening parabola bottoms out at a filled point at zero and flattens there.',
    },
    {
      kind: 'Corner', id: 'corner', fn: Math.abs,
      caption: String.raw`$f(x)=\lvert x\rvert$. The one-sided slopes are $-1$ and $1$.`,
      description: 'Two straight lines meet at a filled point at zero, making a V with different slopes on each side.',
    },
    {
      kind: 'Cusp', id: 'cusp', fn: x => Math.abs(x) ** (2 / 3),
      caption: String.raw`$f(x)=\lvert x\rvert^{2/3}$. The slopes grow steeply in opposite directions near zero.`,
      description: 'Two curved branches meet at a filled point at zero, with slopes that approach negative infinity on the left and positive infinity on the right.',
    },
    {
      kind: 'Gap', id: 'gap', fn: x => x * x, open: true,
      caption: String.raw`$f(x)=x^2$ for $x\ne 0$. The hole at zero leaves no function value there.`,
      description: 'An upward-opening parabola has an open circle at zero. No function value is defined at that input.',
    },
  ]
  return h('div', { className: 'calc-critical-grid', role: 'group', 'aria-label': 'Four ways a candidate point can look' },
    ...examples.map(example => h('div', { className: 'calc-critical-example', key: example.id },
      h('h4', null, example.kind),
      plot({
        id: prefix + example.id, title: example.kind, description: example.description,
        caption: example.caption, bounds: [-1.5, 1.5, -0.35, 2.4],
        curve: Array.from({ length: 121 }, (_, i) => {
          const x = (i - 60) / 40
          return [x, example.fn(x)]
        }),
        points: [{ at: 0, value: 0, open: example.open }], ticks: [-1, 0, 1],
      }),
    )),
  )
}

function signChartFigure(prefix) {
  const title = prefix + 'sign-chart-title'
  const description = prefix + 'sign-chart-description'
  return h('figure', { className: 'calc-guide-figure calc-sign-chart' },
    h('svg', { viewBox: '0 0 540 116', role: 'img', 'aria-labelledby': title + ' ' + description },
      h('title', { id: title }, 'Worked example sign chart'),
      h('desc', { id: description }, 'The derivative is positive before negative one, negative between negative one and two, and positive after two.'),
      h('path', { className: 'calc-axis', d: 'M26 65H514 M26 65l8-5 M26 65l8 5 M514 65l-8-5 M514 65l-8 5 M170 58v14 M370 58v14' }),
      h('text', { x: 170, y: 96 }, '−1'),
      h('text', { x: 370, y: 96 }, '2'),
      h('text', { x: 94, y: 42 }, '+'),
      h('text', { x: 270, y: 42 }, '−'),
      h('text', { x: 448, y: 42 }, '+'),
    ),
    h('figcaption', null, 'The signs describe the derivative between the marks. Read left to right to see where the function rises or falls.'),
  )
}


function guideContents(headings) {
  return h('aside', { className: 'calc-guide-toc' },
    h('details', { className: 'g5-card calc-contents', open: true },
      h('summary', null, 'Contents'),
      h('nav', { 'aria-label': 'Study guide contents' }, ...headings.map(section =>
        h('a', { href: '#' + section.id, key: section.id }, section.title))),
    ),
  )
}

function coordinateFigure(figure, id) {
  const [xmin, xmax] = figure.x
  const [ymin, ymax] = figure.y
  const width = 548, height = 252, left = 38, top = 12
  const x = value => left + (value - xmin) * width / (xmax - xmin)
  const y = value => top + (ymax - value) * height / (ymax - ymin)
  const axisX = x(Math.min(xmax, Math.max(xmin, 0)))
  const axisY = y(Math.min(ymax, Math.max(ymin, 0)))
  const area = id + '-clip'
  const tickLabel = value => String(Number(value.toPrecision(4))).replace('-', '−')
  const horizontalTicks = Array.from({ length: 5 }, (_, i) => xmin + i * (xmax - xmin) / 4)
  const verticalTicks = Array.from({ length: 5 }, (_, i) => ymin + i * (ymax - ymin) / 4)
  return h('figure', { className: 'calc-guide-figure' },
    h('svg', { viewBox: '0 0 620 304', role: 'img', 'aria-labelledby': id + '-title ' + id + '-description' },
      h('title', { id: id + '-title' }, 'Worked calculus diagram'),
      h('desc', { id: id + '-description' }, figure.description),
      h('defs', null, h('clipPath', { id: area },
        h('rect', { x: left, y: top, width, height }))),
      h('path', { className: 'calc-axis', d: `M${left} ${axisY}h${width} M${axisX} ${top}v${height}` }),
      ...horizontalTicks.map(value => h('g', { key: value },
        h('path', { className: 'calc-axis', d: `M${x(value)} 260v8` }),
        h('text', { x: x(value), y: 285, textAnchor: 'middle' }, tickLabel(value)))),
      ...verticalTicks.map(value => h('g', { key: value },
        h('path', { className: 'calc-axis', d: `M34 ${y(value)}h8` }),
        h('text', { x: 30, y: y(value) + 5, textAnchor: 'end' }, tickLabel(value)))),
      h('text', { x: 601, y: axisY + 4 }, 'x'),
      h('text', { x: axisX + 7, y: 13 }, 'y'),
      h('g', { clipPath: 'url(#' + area + ')' },
        ...figure.curves.map((curve, index) => h('polyline', {
          key: index, className: 'calc-curve calc-curve-' + (figure.curves.length > 4 ? 0 : index % 4),
          points: curve.points.map(([a, b]) => `${x(a).toFixed(2)},${y(b).toFixed(2)}`).join(' '),
        })),
        ...(figure.markers || []).map((marker, index) => h('circle', {
          key: index, className: marker.open ? 'calc-plot-point calc-plot-hole' : 'calc-plot-point',
          cx: x(marker.x), cy: y(marker.y), r: marker.open ? 7 : 4,
        })),
      ),
    ),
    h('figcaption', null, markdown(figure.caption, true)),
  )
}


function sectionFigures(section, prefix) {
  return [
    section.visuals === 'critical-points' && criticalPointFigures(prefix),
    section.visuals === 'sign-chart-demo' && signChartFigure(prefix),
    section.figure && (section.figure.type ? workedFigure(section.figure) :
      coordinateFigure(section.figure, prefix + section.id + '-diagram')),
  ]
}

function guideSections(notes, prefix = '') {
  return notes.sections.map(section => {
    if (section.id === 'sources') {
      return h('details', { className: 'calc-sources', key: section.id }, h('summary', null, 'Sources'),
        ...blockList(section.blocks, 'Sources'))
    }
    return h('section', { key: section.id, id: prefix + section.id, className: 'calc-guide-section' },
      h('h3', null, section.title), ...blockList(section.blocks, section.title),
      ...sectionFigures(section, prefix),
    )
  })
}

function renderGuide(notes) {
  const headings = notes.sections.filter(section => section.id !== 'sources')
  return renderToStaticMarkup(h('div', null,
    h('section', { id: 'guide', className: 'calc-activity' }, h('h2', { className: 'g5-heading' }, 'Study guide'),
      h('div', { className: 'g5-learning-reader-layout' }, guideContents(headings),
        h('div', { className: 'g5-card calc-guide-reading' },
          h('div', { className: 'g5-learning-prose' }, ...guideSections(notes))))),
    h('section', { id: 'formulas', className: 'calc-activity calc-practice' }, h('h2', { className: 'g5-heading' }, 'Formulas & Concepts'),
      ...notes.cards.map(card => h('article', { key: card.id, id: card.id, className: 'g5-card calc-flashcard' },
        markdown(card.prompt),
        h('details', null, h('summary', null, 'Show answer'), markdown(card.answer)),
      )),
    ),
  ))
}

function subunitVideo(topic) {
  return h('section', { className: 'g5-card calc-video', 'aria-label': 'Topic ' + topic.id + ' video' },
    h('div', { className: 'g5-card-header' }, h('p', { className: 'g5-caption g5-muted' }, 'The Algebros'),
      h('a', { href: 'https://www.youtube.com/watch?v=' + topic.youtubeId, target: '_blank', rel: 'noopener' }, 'YouTube')),
    h('iframe', {
      title: 'FlippedMath video · Topic ' + topic.id,
      src: 'https://www.youtube-nocookie.com/embed/' + topic.youtubeId + '?playsinline=1',
      allow: 'encrypted-media; picture-in-picture; fullscreen',
      referrerPolicy: 'strict-origin-when-cross-origin',
      allowFullScreen: true, loading: 'lazy',
    }),
  )
}

function renderUnitGuide(guides, topics) {
  const title = 'Unit 5 · Analytical Applications of Differentiation'
  const headings = topics.map(topic => ({ id: 'topic-' + topic.id.replace('.', '-'), title: topic.id + ' ' + topic.title }))
  return renderToStaticMarkup(h('main', { className: 'g5-page g5-learning calc-pilot' },
    h('nav', { className: 'g5-cluster calc-topic-nav', 'aria-label': 'Calculus AB guides' },
      h('a', { href: 'unit-5.html' }, 'Unit 5 guide'),
      ...topics.map(topic => h('a', { key: topic.id, href: topic.id + '.html' }, 'Topic ' + topic.id))),
    h('p', { className: 'g5-caption g5-muted' }, 'AP Calculus AB'),
    h('h1', { className: 'g5-heading calc-pilot-title' }, title),
    h('p', null, 'Preview covers topics ' + topics.map(topic => topic.id).join(' and ') + '.'),
    h('div', { className: 'g5-learning-reader-layout calc-activity' },
      guideContents(headings),
      h('article', { className: 'g5-card calc-guide-reading' },
        h('div', { className: 'g5-learning-prose' }, ...topics.map((topic, index) =>
          h('section', { key: topic.id, id: headings[index].id, className: 'calc-subunit' },
            h('h2', { className: 'g5-heading' }, headings[index].title),
            subunitVideo(topic),
            ...guideSections(guides[topic.id], headings[index].id + '-'),
            h('a', { className: 'g5-button g5-button--quiet calc-subunit-practice', href: topic.id + '.html#practice' },
              'Practice ' + topic.id),
          ))),
      ),
    ),
  ))
}

const notationTemplates = [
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

function expressionInput(id) {
  return h('details', { className: 'calc-expression' },
    h('summary', null, 'Type your math'),
    h('div', { className: 'calc-expression-workspace' },
      h('p', { className: 'g5-caption calc-expression-title', id: id + '-expression-label' }, 'Your expression'),
      h('div', { 'data-expression-host': '', id: id + '-expression' },
        h('p', { className: 'g5-caption g5-muted', role: 'status' }, 'Loading math editor…')),
      h('p', { className: 'g5-caption g5-muted', id: id + '-expression-help' },
        'Use the arrow keys to move. Press Tab or tap a blank to fill it.')),
    h('div', { className: 'calc-expression-templates', role: 'group', 'aria-label': 'Insert math notation' },
      ...notationTemplates.map(([label, formula, insertion]) => h('button', {
        type: 'button', key: label, className: 'g5-button g5-button--secondary',
        disabled: true, 'data-insert-notation': insertion, 'aria-controls': id + '-expression',
        'aria-label': label, title: label,
      }, h('span', { 'aria-hidden': 'true' }, markdown('$' + formula + '$', true)))),
      ...[['left', '←', 'moveToPreviousChar'], ['right', '→', 'moveToNextChar']].map(([direction, symbol, command]) =>
        h('button', {
          type: 'button', key: direction, className: 'g5-button g5-button--secondary',
          disabled: true, 'data-math-move': command, 'aria-label': 'Move cursor ' + direction,
        }, symbol))),
  )
}

function topicPractice(topic) {
  return h('section', { className: 'calc-guide-section calc-course-practice', id: 'topic-' + topic.id.replace('.', '-') + '-practice' },
    h('h3', null, 'Practice ' + topic.id),
    ...topic.practice.map((item, index) => h('article', { key: item.id, id: item.id, className: 'g5-card calc-question' },
      h('h4', null, 'Question ' + (index + 1)),
      ...blockList(item.prompt, 'Practice question ' + (index + 1)),
      item.figure && coordinateFigure(item.figure, item.id + '-diagram'),
      item.form && h('div', { dangerouslySetInnerHTML: { __html: item.form } }),
      item.expression && expressionInput(item.id),
      h('details', null, h('summary', null, 'Show answer'), ...blockList(item.answer, 'Answer')),
    )),
    topic.reviewed.length > 0 && h('div', { className: 'g5-cluster calc-subunit-practice' },
      ...[...new Map(topic.reviewed.map(link => [link.label, link])).values()].map(link =>
        h('a', { key: link.label, className: 'g5-button g5-button--quiet', href: link.href }, link.label))),
  )
}

function courseUnit(unit) {
  const headings = unit.topics.map(topic => ({
    id: 'topic-' + topic.id.replace('.', '-'), title: topic.id + ' ' + topic.title,
  }))
  return renderToStaticMarkup(h('main', { className: 'g5-page g5-learning calc-pilot' },
    h('nav', { className: 'g5-cluster calc-topic-nav', 'aria-label': 'Calculus AB course' },
      h('a', { href: 'course.html' }, 'All units'),
      unit.hasFormulaDeck && h('a', { href: 'formulas.html#unit-' + unit.unit }, 'Formulas & Concepts'),
      h('a', { href: 'bank.html' }, 'Question bank'),
      h('a', { href: '#unit-frqs' }, 'Released FRQs')),
    h('p', { className: 'g5-caption g5-muted' }, 'AP Calculus AB · Unit ' + unit.unit),
    h('h1', { className: 'g5-heading calc-pilot-title' }, unit.title),
    h('div', { className: 'g5-learning-reader-layout calc-activity' },
      guideContents([...headings, { id: 'unit-synthesis', title: 'Put it together' }, { id: 'unit-frqs', title: 'Released FRQs' }]),
      h('article', { className: 'g5-card calc-guide-reading' },
        h('div', { className: 'g5-learning-prose' },
          h('section', { className: 'calc-unit-overview' }, h('h2', { className: 'g5-heading' }, 'Unit overview'),
            ...blockList(unit.overview, 'Unit overview')),
          ...unit.topics.map((topic, index) =>
            h('section', { key: topic.id, id: headings[index].id, className: 'calc-subunit' },
              h('h2', { className: 'g5-heading' }, headings[index].title), subunitVideo(topic),
              ...guideSections(topic, headings[index].id + '-'),
              unit.hasFormulaDeck && h('a', { className: 'g5-button g5-button--quiet calc-subunit-practice',
                href: 'formulas.html#' + headings[index].id }, 'Review formulas and concepts'),
              topicPractice(topic),
            )),
          h('section', { id: 'unit-synthesis', className: 'calc-subunit' },
            h('h2', { className: 'g5-heading' }, 'Put it together'), ...blockList(unit.synthesis, 'Unit synthesis')),
          h('section', { id: 'unit-frqs', className: 'calc-subunit' },
            h('h2', { className: 'g5-heading' }, 'Released AP free-response questions'),
            h('p', null, 'Try the whole question on paper, then compare your work with the official scoring guide. A question can draw on skills from several units.'),
            h('details', null, h('summary', null, `Browse ${unit.frqs.length} questions tied to this unit`),
              h('ul', null, ...unit.frqs.map(question => h('li', { key: question.id },
                h('a', { href: 'bank.html#' + question.id },
                  question.year + (question.form === 'form-b' ? ' Form B' : '') + ' · Question ' + question.question))))),
            h('p', null, h('a', { href: 'bank.html#released-frqs' }, 'See all verified released FRQs'))),
          h('details', { className: 'calc-sources' }, h('summary', null, 'Sources'),
            h('ul', null, ...unit.sources.map((source, index) => h('li', { key: index },
              h('a', { href: source.url, target: '_blank', rel: 'noopener' }, source.title))))),
        ),
      ),
    ),
  ))
}

function courseIndex(units, stats, titles) {
  const ready = new Set(units.map(unit => unit.unit))
  return renderToStaticMarkup(h('main', { className: 'g5-page g5-learning calc-pilot' },
    h('nav', { className: 'g5-cluster calc-topic-nav', 'aria-label': 'Calculus AB' },
      h('a', { href: 'course.html' }, 'Study guides'),
      stats.formulaCards > 0 && h('a', { href: 'formulas.html' }, 'Formulas & Concepts'),
      h('a', { href: 'bank.html' }, 'Question bank'),
      h('a', { href: 'bank.html#released-frqs' }, 'Released FRQs')),
    h('h1', { className: 'g5-heading calc-pilot-title' }, 'AP Calculus AB'),
    h('p', null, `${units.length} of ${titles.length} unit guides · ${stats.guideTopics} of ${stats.topics.length} topics · ${stats.releasedFrqs} released FRQs`),
    h('div', { className: 'g5-grid calc-activity calc-course-grid' }, ...titles.map((title, i) => {
      const number = i + 1
      const rows = stats.topics.filter(topic => topic.id.startsWith(number + '.'))
      return h('article', { className: 'g5-card', key: number },
        h('p', { className: 'g5-caption g5-muted' }, 'Unit ' + number),
        h('h2', { className: 'g5-heading' }, title),
        h('p', null, `${rows.length} topics · ${rows.reduce((total, row) => total + row.originalPractice, 0)} in-guide questions`),
        ready.has(number) ? h('a', { className: 'g5-button g5-button--primary', href: 'unit-' + number + '.html' }, 'Open guide')
          : h('p', { className: 'g5-caption g5-muted' }, 'Guide in review'))
    })),
  ))
}

function renderFormulaDeck(deck) {
  return renderToStaticMarkup(h('main', { className: 'g5-page g5-learning calc-pilot calc-formulas' },
    h('nav', { className: 'g5-cluster calc-topic-nav', 'aria-label': 'Calculus AB' },
      h('a', { href: 'course.html' }, 'Study guides'),
      h('a', { href: 'formulas.html' }, 'Formulas & Concepts'),
      h('a', { href: 'bank.html#released-frqs' }, 'Released FRQs')),
    h('p', { className: 'g5-caption g5-muted' }, 'AP Calculus AB'),
    h('h1', { className: 'g5-heading calc-pilot-title' }, 'Formulas & Concepts'),
    h('p', null, 'Try each prompt yourself, then reveal the answer to check your reasoning.'),
    h('nav', { className: 'g5-cluster calc-activity-nav calc-activity', 'aria-label': 'Jump to a unit' },
      ...deck.units.map(unit => h('a', { key: unit.unit, href: '#unit-' + unit.unit }, 'Unit ' + unit.unit))),
    ...deck.units.map(unit =>
      h('section', { id: 'unit-' + unit.unit, className: 'calc-activity calc-practice calc-formula-unit', key: unit.unit },
        h('details', { className: 'g5-card' },
          h('summary', null, 'Unit ' + unit.unit + ' · ' + unit.title),
          ...unit.topics.map(topic => {
            const heading = 'topic-' + topic.id.replace('.', '-')
            return h('section', { id: heading, className: 'calc-formula-topic', key: topic.id },
              h('h2', { className: 'g5-heading' }, topic.id + ' ' + topic.title),
              ...topic.cards.map(card => h('details', { className: 'g5-card calc-flashcard calc-formula-card',
                id: card.id, key: card.id },
                h('summary', null,
                  h('span', { className: 'g5-caption g5-muted calc-formula-kind' },
                    card.kind === 'formula' ? 'Formula' : 'Concept'),
                  markdown(card.prompt, true)),
                ...blockList(card.answer, 'Answer'))),
              h('a', { href: 'unit-' + unit.unit + '.html#' + heading }, 'Read the guide'),
            )
          }),
        ),
      )),
    h('details', { className: 'calc-activity calc-sources' }, h('summary', null, 'Sources'),
      h('ul', null, ...deck.sources.map(source => h('li', { key: source.url },
        h('a', { href: source.url, target: '_blank', rel: 'noopener' }, source.title))))),
  ))
}

process.stdin.setEncoding('utf8')
let input = ''
for await (const chunk of process.stdin) input += chunk
const {
  guides, questions, topics, courseUnits = [], courseCoverage, unitTitles, formulaDeck, packageFigures = [],
} = JSON.parse(input)
const result = {
  ...(formulaDeck && { formulaDeck: checkedMarkup(renderFormulaDeck(formulaDeck), 'the formula deck') }),
  courseUnits: Object.fromEntries(courseUnits.map(unit => ['unit-' + unit.unit, checkedMarkup(courseUnit(unit), `Unit ${unit.unit}`)])),
  ...(courseCoverage && { courseIndex: courseIndex(courseUnits, courseCoverage, unitTitles) }),
  unit: renderUnitGuide(guides, topics),
  guides: Object.fromEntries(Object.entries(guides).map(([topic, notes]) => [topic, renderGuide(notes)])),
  questions: Object.fromEntries(Object.entries(questions).map(([id, sections]) => [
    id, Object.fromEntries(Object.entries(sections).map(([field, blocks]) => {
      const markup = renderToStaticMarkup(h('div', null, ...blockList(blocks, 'Question ' + id.split('-').at(-1))))
      return [field, checkedMarkup(markup, `${id} ${field}`)]
    })),
  ])),
}
if (packageFigures.length) {
  const { default: sharp } = await import('sharp')
  const style = `<style>
    text { fill: #223519; font-family: sans-serif; font-size: 15px; }
    .calc-axis { fill: none; stroke: #809276; stroke-width: 1.3; }
    .calc-curve { fill: none; stroke: #367809; stroke-width: 3.2; stroke-linejoin: round; }
    .calc-curve-1 { stroke: #244d87; } .calc-curve-2 { stroke: #795000; } .calc-curve-3 { stroke: #a12b32; }
    .calc-plot-point { fill: #367809; } .calc-plot-hole { fill: #f7faf3; stroke: #367809; stroke-width: 3; }
  </style>`
  result.packageFigures = Object.fromEntries(await Promise.all(packageFigures.map(async ({ key, section, figure }) => {
    const markup = renderToStaticMarkup(h('div', null, ...(section ? sectionFigures(section, key + '-')
      : [coordinateFigure(figure, key + '-diagram')])))
    const charts = Array.from(markup.matchAll(/<svg\b[^>]*role="img"[^>]*>[\s\S]*?<\/svg>/g), match => match[0])
    if (!charts.length) throw new Error('Missing chart for ' + key)
    return [key, await Promise.all(charts.map(async chart => {
      const description = /<desc\b[^>]*>([\s\S]+?)<\/desc>/.exec(chart)?.[1]?.replaceAll('<!-- -->', '')
      if (!description) throw new Error('Missing chart description for ' + key)
      const signStyle = section?.visuals === 'sign-chart-demo'
        ? '<style>text { text-anchor: middle; font-size: 23px; }</style>' : ''
      const svg = chart.replace(/^<svg([^>]+)>/, '<svg xmlns="http://www.w3.org/2000/svg"$1>' + style + signStyle)
      return { description, png: (await sharp(Buffer.from(svg), { density: 144 }).png().toBuffer()).toString('base64') }
    }))]
  })))
}
const output = JSON.stringify(result)
if (output.includes('katex-error')) throw new Error('Invalid LaTeX in preview content')
process.stdout.write(output)
