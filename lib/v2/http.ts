/** Next can normalize the internal request URL to localhost. The browser sends the public Host. */
export function v2RequestOrigin(request: Request): string {
  const internal = new URL(request.url)
  const host = request.headers.get('host')
  const forwarded = request.headers.get('x-forwarded-proto')
  const protocol = forwarded === 'https' || forwarded === 'http' ? forwarded + ':' : internal.protocol
  if (host && /^(?:\[[a-f0-9:]+\]|[a-z0-9.-]+)(?::\d{1,5})?$/i.test(host)) {
    try { return new URL(protocol + '//' + host).origin } catch { /* Use the internal origin. */ }
  }
  return internal.origin
}
