// Return a safe href only for http(s)/mailto URLs; otherwise undefined. Job/company
// URLs come from scraping, enrichment, or free-text input, so a value like
// `javascript:...` must never render as a live anchor (React does NOT sanitize href).
// Callers render plain text when this returns undefined.
export function safeHref(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  try {
    const u = new URL(raw, window.location.origin);
    return u.protocol === 'http:' || u.protocol === 'https:' || u.protocol === 'mailto:'
      ? u.href
      : undefined;
  } catch {
    return undefined;
  }
}
