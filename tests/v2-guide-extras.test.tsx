/** @jest-environment jsdom */

import { renderToStaticMarkup } from 'react-dom/server'
import { GuideTakeaways, GuideVideo } from '../components/v2/study/GuideExtras'

it('renders the assigned video inline before any interaction and keeps the external fallback', () => {
  const root = document.createElement('div')
  root.innerHTML = renderToStaticMarkup(<GuideVideo id="topic-1-2-video" heading="h3" heimler
    scope="topic" videoId="HfIWZhXt7fY" topicTitle="Topic 1.2" />)

  const player = root.querySelector('iframe')
  expect(player?.getAttribute('src')).toBe('https://www.youtube-nocookie.com/embed/HfIWZhXt7fY?playsinline=1')
  expect(player?.getAttribute('title')).toContain('Topic 1.2')
  expect(player?.getAttribute('loading')).toBe('lazy')
  expect(player?.closest('[hidden]')).toBeNull()
  expect(root.querySelector('button')).toBeNull()
  expect(root.querySelector('a')?.href).toBe('https://www.youtube.com/watch?v=HfIWZhXt7fY')
})

it('keeps the recap anchor and accessible heading when renaming the review panel', () => {
  const root = document.createElement('div')
  root.innerHTML = renderToStaticMarkup(<GuideTakeaways id="quiz-summary" heading="h2">
    <ul><li>Review fact</li></ul>
  </GuideTakeaways>)

  const panel = root.querySelector('section#quiz-summary')
  const heading = panel?.querySelector('h2')
  expect(heading?.textContent).toBe('Key takeaways')
  expect(panel?.getAttribute('aria-labelledby')).toBe(heading?.id)
  expect(panel?.querySelector('ul li')?.textContent).toBe('Review fact')
})
