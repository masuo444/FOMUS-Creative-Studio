// Small security helpers shared by route handlers and pages.

// Accept only same-site relative paths ("/dashboard", "/a?b=c").
// Rejects absolute URLs, protocol-relative ("//evil"), backslash tricks ("/\\evil"),
// userinfo tricks ("@evil" appended to an origin) and control characters.
export function safeRedirectPath(value: string | null | undefined, fallback = '/'): string {
  if (!value || typeof value !== 'string') return fallback
  if (!value.startsWith('/')) return fallback
  if (value.startsWith('//') || value.startsWith('/\\')) return fallback
  if (/[\u0000-\u001f\u007f\\]/.test(value)) return fallback
  return value
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

// Strip CR/LF so a value cannot break out of a single-line field such as an email subject.
export function singleLine(value: unknown, max: number): string {
  return String(value ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, max)
}

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
}

export function pick<T extends Record<string, unknown>>(obj: T, keys: readonly string[]): Partial<T> {
  const out: Record<string, unknown> = {}
  for (const k of keys) {
    if (obj && Object.prototype.hasOwnProperty.call(obj, k)) out[k] = obj[k]
  }
  return out as Partial<T>
}
