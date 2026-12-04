let current: string | undefined

export function setAccountContext(value?: string) {
  current = value
}

export function v2AccountHeaders(headers?: HeadersInit) {
  const result = new Headers(headers)
  if (current) result.set('X-GetA5-Account', current)
  return result
}
