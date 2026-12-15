import { isHistoryReleaseCourse, isV2PagePathname, legacyRootAuthKeys, usesCalcAbCourse, usesCleanV2Routes, usesHistoryCourses, v2InternalPathname, v2Route } from './routes'

export const TRIAL_LIMIT = 3

export type StudyAttempt = {
  id: string
  itemId: string
  itemVersion?: string
  sessionId: string
  answer: unknown
  correct?: boolean | null
}

export function safeV2Return(value: string | null | undefined): string {
  const fallback = v2Route('/v2/dashboard')
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || /[\\\u0000-\u0020\u007f]/.test(value)) return fallback
  if (!usesCleanV2Routes() && !/^\/v2(?:\/|\?|$)/.test(value)) return fallback
  try {
    const route = new URL(value, 'https://geta5.invalid')
    const path = v2InternalPathname(route.pathname)
    if (route.origin !== 'https://geta5.invalid' || !isV2PagePathname(route.pathname) || /^\/v2\/account(?:\/|$)/.test(path)) return fallback
    if (/%(?:2f|5c|25)/i.test(route.pathname)) return fallback
    if (path === '/v2' && legacyRootAuthKeys.some(key => route.searchParams.has(key))) return fallback
    return v2Route(route.pathname + route.search + route.hash)
  } catch {
    return fallback
  }
}

const systemFiles = new Set(['tokens.css', 'components.css', 'patterns.css', 'learning.css', 'experience.css', 'learning-sounds.js', 'action-feedback.js', 'mascot.css', 'mascot.js'])
const screens = new Set(['course', 'dashboard', 'splash', 'mcq', 'vocab', 'frq', 'study-guide', 'completion', 'feedback', 'tutor', 'teacher'])
const motionFiles = new Set(['dashboard-breeze.js', 'course-breeze.js', 'course-data.js', 'panda-motion.js', 'splash.js', 'zipline-entry.js', 'welcome-ollie.js'])
const image = /\.(?:png|webp|jpe?g|svg|avif|gif|woff2)$/i

export function selectV2Asset(parts: string[]): string | null {
  if (!parts.length || parts.some(part => !/^[\w-][\w. -]*$/.test(part))) return null
  const [section, child] = parts
  const file = parts[parts.length - 1]
  if (section === 'system') {
    if (parts.length === 2 && systemFiles.has(file)) return parts.join('/')
    if (child === 'panda-scenes' && ['pose-studies', 'static-states', 'completion-pose-studies'].includes(parts[2]) && image.test(file)) return parts.join('/')
    return null
  }
  if (!['class-picker', 'teacher-flow-wireframe'].includes(section) && !(section === 'screens' && screens.has(child))) return null
  const relative = parts.slice(section === 'screens' ? 2 : 1)
  if (relative.length === 1 && (/\.css$/.test(file) || motionFiles.has(file))) return parts.join('/')
  if (relative[0] === 'assets' && image.test(file)) return parts.join('/')
  return null
}

export function recordGuestAttempt(entries: StudyAttempt[], attempt: StudyAttempt) {
  const existing = entries.find(entry => entry.itemId === attempt.itemId)
  if (existing) return { entries, accepted: existing }
  if (entries.length >= TRIAL_LIMIT) return { entries, accepted: null }
  return { entries: [...entries, attempt], accepted: attempt }
}

export const v2Courses = [
  { id: 'world', name: 'AP World History: Modern', legacy: 'ap-world-history', art: 'world-history-belly-down-v3-tucked-legs.png' },
  { id: 'calc-ab', name: 'AP Calculus AB', legacy: 'ap-calculus-ab', art: 'calculus-ab-straightedge-v1.png' },
  { id: 'gov', name: 'AP U.S. Government & Politics', legacy: 'ap-government', art: 'government-ballot-v1.png' },
  { id: 'apush', name: 'AP U.S. History', legacy: 'ap-us-history', art: 'world-history-belly-down-v3-tucked-legs.png' },
  { id: 'comp-gov', name: 'AP Comparative Government & Politics', legacy: 'ap-comparative-government', art: 'government-ballot-v1.png' },
  { id: 'psych', name: 'AP Psychology', legacy: 'ap-psychology', art: 'psychology-brain-v2.png' },
  { id: 'chem', name: 'AP Chemistry', legacy: 'ap-chemistry', art: 'chemistry-experiment-v2.png' },
  { id: 'calc-bc', name: 'AP Calculus BC', legacy: 'ap-calculus-bc', art: 'calculus-bc-blackboard-v2.png' },
  { id: 'precalc', name: 'AP Precalculus', legacy: 'ap-precalculus', art: 'precalculus-blackboard-v2.png' },
  { id: 'csp', name: 'AP Computer Science Principles', legacy: 'ap-csp', art: 'csp-desktop-v2.png' },
] as const

export const v2TeacherCourses = v2Courses.filter(course => course.id !== 'comp-gov')

export function v2TeacherCourseAvailable(course: string) {
  return course === 'world' || (course === 'calc-ab' && usesCalcAbCourse())
}

export const v2Art = '/v2-assets/system/panda-scenes/pose-studies/'

export function v2CourseComingSoon(courseId: string, worldOnly: boolean) {
  if (courseId === 'calc-ab') return !usesCalcAbCourse()
  if (isHistoryReleaseCourse(courseId)) return !usesHistoryCourses()
  return worldOnly && courseId !== 'world' && v2Courses.some(course => course.id === courseId)
}

export function v2OrderedCourses(worldOnly: boolean) {
  return [...v2Courses].sort((left, right) =>
    Number(v2CourseComingSoon(left.id, worldOnly)) - Number(v2CourseComingSoon(right.id, worldOnly)))
}
