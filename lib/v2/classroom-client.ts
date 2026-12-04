import { v2AccountHeaders } from './account-context-client'
import { v2Courses } from './shell'
export class ClassroomRequestError extends Error {
  constructor(message: string, readonly code: string) {
    super(message)
  }
}

export async function classroomRequest<T>(query = '', body?: object): Promise<T> {
  let response: Response
  try {
    response = await fetch(`/api/v2/classroom${query}`, {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: v2AccountHeaders(body ? { 'Content-Type': 'application/json' } : undefined),
      ...(body ? {
        method: 'POST',
        body: JSON.stringify(body),
      } : {}),
    })
  } catch {
    throw new ClassroomRequestError('Connection lost. Your work is still open. Try again.', 'network')
  }
  const result = await response.json().catch(() => null)
  if (!response.ok || !result) {
    throw new ClassroomRequestError(result?.message || 'This classroom could not be loaded. Try again.', result?.error || 'unavailable')
  }
  return result as T
}

export function classroomError(error: unknown): string {
  return error instanceof ClassroomRequestError ? error.message : 'Something went wrong. Try again.'
}

export function localDate(instant: string): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(instant))
}

export function courseName(course: string): string {
  return v2Courses.find(item => item.id === course)?.name ?? course
}

export function localInputValue(date: Date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}

export function toInstant(value: string) {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime()) || localInputValue(date) !== value) {
    throw new Error('Choose a valid date and time for each period.')
  }
  return date.toISOString()
}
