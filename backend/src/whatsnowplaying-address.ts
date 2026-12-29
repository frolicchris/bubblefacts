/**
 * What's Now Playing's WebSocket on a computer, or null when `host` isn't a name or address alone (no http://, port or path)
 * Same rule as wnpHostOk in desktop/src/settings.ts; keep them alike
 */
export function wnpAddress(host: string, port: number): string | null {
  // One colon is a port typed along; an IPv6 address has more
  if (!/^[\w.:-]+$/.test(host) || /^[^:]*:[^:]*$/.test(host)) return null;
  const url = `ws://${host.includes(":") ? `[${host}]` : host}:${port}/wsstream`;
  return URL.canParse(url) ? url : null;
}
