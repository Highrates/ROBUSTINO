import { SITE_PUBLIC_URL, escapeXml } from './config.js'
import { entityPath } from '../../../shared/productDescription.js'
import {
  listPublishedProductSlugs,
  listPublishedArticleSlugs,
  listActiveInternalFaqPages,
} from './queries.js'

const STATIC_URLS = [
  { loc: '/', changefreq: 'weekly', priority: '1.0' },
  { loc: '/products', changefreq: 'weekly', priority: '0.9' },
  { loc: '/about', changefreq: 'monthly', priority: '0.6' },
  { loc: '/articles', changefreq: 'weekly', priority: '0.7' },
  { loc: '/projects', changefreq: 'weekly', priority: '0.7' },
  { loc: '/upholstery', changefreq: 'monthly', priority: '0.5' },
]

function urlEntry({ loc, lastmod, changefreq, priority }) {
  const last = lastmod
    ? `\n    <lastmod>${new Date(lastmod).toISOString().slice(0, 10)}</lastmod>`
    : ''
  return `  <url>
    <loc>${escapeXml(SITE_PUBLIC_URL + loc)}</loc>${last}
    <changefreq>${changefreq}</changefreq>
    <priority>${priority}</priority>
  </url>`
}

/** Build sitemap.xml body (single source of truth). */
export async function buildSitemapXml() {
  const [products, articles, pages] = await Promise.all([
    listPublishedProductSlugs(),
    listPublishedArticleSlugs(),
    listActiveInternalFaqPages(),
  ])

  const latest = (items) => {
    const times = items
      .map((item) => (item.updated_at ? new Date(item.updated_at).getTime() : NaN))
      .filter(Number.isFinite)
    return times.length ? new Date(Math.max(...times)) : null
  }
  const listingDates = {
    '/': latest([...products, ...articles]),
    '/products': latest(products),
    '/articles': latest(articles),
  }

  const entries = [
    ...STATIC_URLS.map((u) => urlEntry({ ...u, lastmod: listingDates[u.loc] })),
    ...products.map((p) =>
      urlEntry({
        loc: entityPath('product', p),
        lastmod: p.updated_at,
        changefreq: 'weekly',
        priority: '0.8',
      })
    ),
    ...articles.map((a) =>
      urlEntry({
        loc: entityPath('article', a),
        lastmod: a.updated_at || a.published_at,
        changefreq: 'monthly',
        priority: '0.6',
      })
    ),
      ...pages.map((p) =>
        urlEntry({
          loc: entityPath('page', p),
          lastmod: p.updated_at,
          changefreq: 'monthly',
          priority: '0.4',
        })
      ),
  ]

  const seen = new Set()
  const uniqueEntries = entries.filter((entry) => {
    const loc = entry.match(/<loc>(.*?)<\/loc>/)?.[1]
    if (seen.has(loc)) return false
    seen.add(loc)
    return true
  })

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${uniqueEntries.join('\n')}
</urlset>
`
}
