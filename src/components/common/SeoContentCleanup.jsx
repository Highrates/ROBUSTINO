import { useEffect } from 'react'

/**
 * Removes server-injected SEO artifacts after React mounts:
 * - #seo-content (avoids duplicate H1)
 * - #seo-json-ld (avoids duplicate JSON-LD when Helmet injects route schema)
 */
export default function SeoContentCleanup() {
  useEffect(() => {
    document.getElementById('seo-content')?.remove()
    document.getElementById('seo-json-ld')?.remove()
    document.getElementById('seo-robots')?.remove()

    const removeInitialCanonical = () => {
      if (!document.querySelector('link[rel="canonical"][data-rh="true"]')) return false
      document
        .querySelectorAll('link[rel="canonical"]:not([data-rh="true"])')
        .forEach((link) => link.remove())
      document
        .querySelectorAll(
          'head meta:not([data-rh="true"])[property^="og:"], ' +
          'head meta:not([data-rh="true"])[name^="twitter:"], ' +
          'head meta:not([data-rh="true"])[name="description"]'
        )
        .forEach((meta) => meta.remove())
      return true
    }

    if (removeInitialCanonical()) return undefined
    const observer = new MutationObserver(() => {
      if (removeInitialCanonical()) observer.disconnect()
    })
    observer.observe(document.head, { childList: true, subtree: true })
    return () => observer.disconnect()
  }, [])
  return null
}
