import DOMPurify from 'dompurify';

/**
 * Sanitize staff/server-authored rich HTML before it is rendered via
 * `dangerouslySetInnerHTML`. Single source so every rich-HTML surface strips
 * scripts / inline event handlers the same way. Uses DOMPurify (the standard)
 * — never hand-roll HTML sanitization (GUIDELINES A2 + Part B web/XSS).
 * Returns a safe HTML string; empty input yields an empty string.
 */
export function sanitizeHtml(html: string | null | undefined): string {
  if (!html) return '';
  return DOMPurify.sanitize(html);
}
