/** Only same-origin paths are followed after sign-in; anything else could send people to a look-alike site. */
export function safeRedirect(target: string | undefined): string {
  if (!target?.startsWith('/')) return '/'
  const url = new URL(target, window.location.origin)
  return url.origin === window.location.origin ? url.pathname + url.search + url.hash : '/'
}
