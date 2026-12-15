import { v2CourseComingSoon, v2OrderedCourses } from '@/lib/v2/shell'

export function V2CourseOptions({ picks, onChange, disabled, worldOnly, comparative = false }: {
  picks: string[]
  onChange: (picks: string[]) => void
  disabled: boolean
  worldOnly: boolean
  comparative?: boolean
}) {
  const visible = v2OrderedCourses(worldOnly).filter(course => worldOnly || course.id !== 'comp-gov' || comparative || picks.includes(course.id))

  return <fieldset className="v2-picker-options" disabled={disabled} aria-label="Your AP classes">
    {visible.map(course => v2CourseComingSoon(course.id, worldOnly)
      ? <button type="button" className="v2-picker-unavailable" aria-disabled="true" key={course.id}
          onClick={({ currentTarget }) => {
            if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
            currentTarget.getAnimations().find(animation => animation.id === 'course-unavailable')?.cancel()
            currentTarget.animate(
              [{ translate: '0' }, { translate: '-4px' }, { translate: '4px' }, { translate: '-2px' }, { translate: '0' }],
              { id: 'course-unavailable', duration: 230, easing: 'ease-out' },
            )
          }}>
          <span>{course.name}</span><span className="g5-caption v2-picker-status">Coming soon</span>
        </button>
      : <label key={course.id}>
          <input type="checkbox" checked={picks.includes(course.id)} onChange={event => {
            onChange(event.target.checked ? [...picks, course.id] : picks.filter(id => id !== course.id))
          }} />
          <span>{course.name}</span>
        </label>)}
  </fieldset>
}
