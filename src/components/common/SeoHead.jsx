import { isGeneratedPreview } from '@shared/ogPreview.js'
import { Helmet } from 'react-helmet-async'
import { normalizeSeoText } from '@shared/productContent.js'
import {
  absoluteUrl,
  DEFAULT_TITLE,
  DEFAULT_DESCRIPTION,
  DEFAULT_OG_IMAGE,
  formatPageTitle,
} from '@/utils/seo'

/**
 * Per-route meta for SPA navigations. Server SEO shell covers first paint for bots.
 * Titles must already be brand-consistent via formatPageTitle / *Seo helpers —
 * SeoHead only normalizes as a safety net (same rule as server).
 */
export default function SeoHead({
  title = DEFAULT_TITLE,
  description = DEFAULT_DESCRIPTION,
  path = '/',
  /** Absolute or path override for canonical / og:url (e.g. parent product). */
  canonical,
  image,
  imageAlt,
  type = 'website',
  jsonLd,
  noindex = false,
}) {
  const url = canonical
    ? (/^https?:\/\//i.test(canonical) ? canonical : absoluteUrl(canonical))
    : absoluteUrl(path)
  const fullTitle = formatPageTitle(title)
  description = normalizeSeoText(description || '')
  const ogImage = absoluteUrl(image || DEFAULT_OG_IMAGE)
  const ogType =
    type === 'product' ? 'product' : type === 'article' ? 'article' : 'website'

  return (
    <Helmet defer={false}>
      <title>{fullTitle}</title>
      <meta name="description" content={description} />
      <link rel="canonical" href={url} />
      {noindex && <meta name="robots" content="noindex, follow" />}

      <meta property="og:site_name" content="ROBUSTINO" />
      <meta property="og:title" content={fullTitle} />
      <meta property="og:description" content={description} />
      <meta property="og:url" content={url} />
      <meta property="og:type" content={ogType} />
      <meta property="og:locale" content="ru_RU" />
      <meta property="og:image" content={ogImage} />
      <meta property="og:image:alt" content={imageAlt || fullTitle} />
      {isGeneratedPreview(ogImage) && <meta property="og:image:type" content="image/jpeg" />}
      {isGeneratedPreview(ogImage) && <meta property="og:image:width" content="1200" />}
      {isGeneratedPreview(ogImage) && <meta property="og:image:height" content="630" />}

      <meta name="twitter:card" content="summary_large_image" />
      <meta name="twitter:title" content={fullTitle} />
      <meta name="twitter:description" content={description} />
      <meta name="twitter:image" content={ogImage} />
      <meta name="twitter:image:alt" content={imageAlt || fullTitle} />

      {jsonLd && (
        <script type="application/ld+json">
          {JSON.stringify(jsonLd)}
        </script>
      )}
    </Helmet>
  )
}
