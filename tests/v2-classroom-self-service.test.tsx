/** @jest-environment jsdom */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import ClassroomWorkspace from '@/components/v2/classroom/ClassroomWorkspace'

const mockClassroomRequest = jest.fn()

jest.mock('@/components/v2/V2Provider', () => ({
  useV2: () => ({ ready: true, configured: true, authenticated: true }),
}))
jest.mock('@/lib/v2/classroom-client', () => ({
  classroomRequest: (...args: unknown[]) => mockClassroomRequest(...args),
  classroomError: (error: Error) => error.message,
}))
jest.mock('@/components/v2/classroom/TeacherWorkspace', () => ({
  __esModule: true,
  default: () => <h1>Your classes</h1>,
}))

test('a signed-in student can open their teacher workspace from the classroom tab', async () => {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  mockClassroomRequest
    .mockResolvedValueOnce({ teacher: false })
    .mockRejectedValueOnce(new Error('Please try again.'))
    .mockResolvedValueOnce({ enabled: true })
    .mockResolvedValueOnce({ teacher: true, classes: [] })

  try {
    await act(async () => root.render(<ClassroomWorkspace teacherView join={false} builder={false} />))
    expect(mockClassroomRequest.mock.calls).toEqual([[]])
    const open = host.querySelector<HTMLButtonElement>('button')!
    expect(open.textContent).toBe('Open teacher workspace')

    await act(async () => open.click())
    expect(host.querySelector('[role="alert"]')?.textContent).toBe('Please try again.')
    expect(open.disabled).toBe(false)

    await act(async () => open.click())
    expect(mockClassroomRequest.mock.calls).toEqual([
      [], ['', { action: 'enable-teacher' }], ['', { action: 'enable-teacher' }], [],
    ])
    expect(host.querySelector('h1')?.textContent).toBe('Your classes')
  } finally {
    await act(async () => root.unmount())
    host.remove()
  }
})
