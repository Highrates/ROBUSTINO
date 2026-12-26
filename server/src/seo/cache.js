import fs from 'fs/promises'
import path from 'path'
import crypto from 'crypto'
import { SEO_CACHE_DIR } from './config.js'
import { buildSeoHtml, getTemplateVersion } from './shell.js'
import { STATIC, productMeta, articleMeta, faqMeta, getHomeMeta } from './meta.js'
import { entityPath } from '../../../shared/productDescription.js'
import {
  getPublishedProductBySlug,
  getPublishedArticleBySlug,
  getActiveFaqPage,
  listAllSeoPaths,
  listPublishedProductSlugs,
  listPublishedArticleSlugs,
  listSeoProjects,
  listActiveInternalFaqPages,
} from './queries.js'

function cacheFileForPath(urlPath) {
  const safe =
    urlPath === '/'
      ? '_root'
      : urlPath.replace(/^\//, '').replace(/[^a-zA-Z0-9/_-]/g, '_').replace(/\//g, '__')
  // Cyrillic slugs can otherwise produce identical filenames.
  const suffix = /[^a-zA-Z0-9/_-]/.test(urlPath) || safe.length > 180
    ? `-${crypto.createHash('sha256').update(urlPath).digest('hex').slice(0, 16)}`
    : ''
  return path.join(SEO_CACHE_DIR, `${safe.slice(0, 180)}${suffix}.html`)
}

async function cacheMarker(meta) {
  const hash = crypto
    .createHash('sha256')
    .update('seo-links-v3')
    .update(await getTemplateVersion())
    .update(JSON.stringify(meta))
    .digest('hex')
  return `<!-- seo-cache:${hash} -->`
}

const productLink = (p) => ({ name: p.name, path: entityPath('product', p) })
const articleLink = (a) => ({ name: a.title, path: entityPath('article', a) })

function catalogItems(products) {
  const byId = new Map(products.map((p) => [p.id, p]))
  const roots = products.filter((p) => !p.show_only_on_main_model)
  const rootIds = new Set(roots.map((p) => p.id))
  const children = new Map()

  for (const p of products) {
    if (rootIds.has(p.id)) continue
    let parent = byId.get(p.parent_product_id)
    const seen = new Set([p.id])
    while (parent && !rootIds.has(parent.id) && !seen.has(parent.id)) {
      seen.add(parent.id)
      parent = byId.get(parent.parent_product_id)
    }
    if (parent && rootIds.has(parent.id)) {
      if (!children.has(parent.id)) children.set(parent.id, [])
      children.get(parent.id).push(productLink(p))
    } else {
      roots.push(p)
    }
  }

  return roots.map((p) => ({
    ...productLink(p),
    ...(children.has(p.id) ? { children: children.get(p.id) } : {}),
  }))
}

export async function ensureCacheDir() {
  await fs.mkdir(SEO_CACHE_DIR, { recursive: true })
}

export async function readCachedHtml(urlPath) {
  try {
    return await fs.readFile(cacheFileForPath(urlPath), 'utf8')
  } catch {
    return null
  }
}

async function readCachedHtmlWithStat(urlPath) {
  try {
    const file = cacheFileForPath(urlPath)
    const [html, stat] = await Promise.all([fs.readFile(file, 'utf8'), fs.stat(file)])
    return { html, mtimeMs: stat.mtimeMs }
  } catch {
    return null
  }
}

export async function writeCachedHtml(urlPath, html) {
  await ensureCacheDir()
  await fs.writeFile(cacheFileForPath(urlPath), html, 'utf8')
}

export async function invalidateCachedPath(urlPath) {
  if (!urlPath) return
  try {
    await fs.unlink(cacheFileForPath(urlPath))
  } catch {
    /* ignore missing */
  }
}

export async function invalidateCachedPaths(urlPaths) {
  await Promise.all([...new Set(urlPaths.filter(Boolean))].map(invalidateCachedPath))
}

/**
 * Resolve meta for a public URL path. Returns null for unknown / unpublished / deleted.
 * Dynamic entities include `updatedAt` for cache freshness checks.
 */
export async function resolveMetaForPath(urlPath) {
  if (urlPath === '/') {
    const [home, products, articles, pages] = await Promise.all([
      getHomeMeta(),
      listPublishedProductSlugs(),
      listPublishedArticleSlugs(),
      listActiveInternalFaqPages(),
    ])
    return {
      ...home,
      sections: [
        { title: 'Каталог', items: catalogItems(products) },
        { title: 'Статьи', items: articles.map(articleLink) },
        {
          title: 'Информация',
          items: pages.map((p) => ({ name: p.name, path: entityPath('page', p) })),
        },
      ],
    }
  }

  if (urlPath === '/products') {
    const products = await listPublishedProductSlugs()
    return {
      ...STATIC[urlPath],
      sections: [{ items: catalogItems(products) }],
      updatedAt: null,
    }
  }

  if (urlPath === '/articles') {
    const articles = await listPublishedArticleSlugs()
    return {
      ...STATIC[urlPath],
      sections: [{ items: articles.map(articleLink) }],
      updatedAt: null,
    }
  }

  if (urlPath === '/projects') {
    const projects = await listSeoProjects()
    return {
      ...STATIC[urlPath],
      sections: [
        {
          // Projects currently open in a modal. Add a path to each item when dedicated project pages exist;
          // the SEO template renders items with a path as links.
          items: projects.map((project) => ({
            name: project.name,
            children: (project.products || []).map(productLink),
          })),
        },
      ],
      updatedAt: null,
    }
  }

  if (Object.prototype.hasOwnProperty.call(STATIC, urlPath)) {
    return { ...STATIC[urlPath], updatedAt: null }
  }

  let m = urlPath.match(/^\/product\/([^/]+)$/)
  if (m) {
    const product = await getPublishedProductBySlug(decodeURIComponent(m[1]))
    if (!product) return null
    const products = await listPublishedProductSlugs()
    const related = products.filter(
      (p) =>
        p.id !== product.id &&
        (p.parent_product_id === product.id ||
          p.id === product.parent_product_id ||
          (product.parent_product_id && p.parent_product_id === product.parent_product_id))
    )
    return {
      ...productMeta(product),
      sections: [{ title: 'Конфигурации модели', items: related.map(productLink) }],
      updatedAt: product.updated_at || null,
    }
  }

  m = urlPath.match(/^\/article\/([^/]+)$/)
  if (m) {
    const article = await getPublishedArticleBySlug(decodeURIComponent(m[1]))
    if (!article) return null
    return { ...articleMeta(article), updatedAt: article.updated_at || null }
  }

  m = urlPath.match(/^\/page\/([^/]+)$/)
  if (m) {
    const page = await getActiveFaqPage(decodeURIComponent(m[1]))
    if (!page) return null
    return { ...faqMeta(page), updatedAt: page.updated_at || null }
  }

  return null
}

export async function renderAndCache(urlPath, metaHint = null) {
  const meta = metaHint || (await resolveMetaForPath(urlPath))
  if (!meta) {
    await invalidateCachedPath(urlPath)
    return null
  }
  const html = `${await buildSeoHtml(meta)}\n${await cacheMarker(meta)}`
  await writeCachedHtml(urlPath, html)
  return html
}

/**
 * Serve SEO HTML with revalidation:
 * - deleted / unpublished / unknown → drop cache, return null (caller → 404)
 * - entity updated after cache mtime → rebuild
 * - otherwise serve disk cache
 */
export async function getHtmlForPath(urlPath, { useCache = true } = {}) {
  const meta = await resolveMetaForPath(urlPath)
  if (!meta) {
    await invalidateCachedPath(urlPath)
    return null
  }

  if (useCache) {
    const cached = await readCachedHtmlWithStat(urlPath)
    if (cached) {
      // Rebuild when content, linked entities, or the frontend build changes.
      const marker = await cacheMarker(meta)
      if (cached.html.endsWith(marker)) {
        return cached.html
      }
    }
  }

  return renderAndCache(urlPath, meta)
}

/** Warm all public SEO paths into disk cache. */
export async function warmAllSeoCache() {
  const paths = await listAllSeoPaths()
  const results = { ok: 0, fail: 0, paths: [] }
  for (const p of paths) {
    try {
      const html = await renderAndCache(p)
      if (!html) {
        results.fail += 1
        continue
      }
      results.ok += 1
      results.paths.push(p)
    } catch (e) {
      results.fail += 1
      console.error('[seo-cache] warm failed', p, e.message)
    }
  }
  return results
}

/** Invalidate + optionally rewarm a product/article path after publish. */
export async function refreshPath(urlPath) {
  await invalidateCachedPath(urlPath)
  return renderAndCache(urlPath)
}

/**
 * After product/article mutate: drop old slug cache if slug changed,
 * then refresh or drop the current path by status.
 */
export async function syncEntitySeoCache({
  kind,
  oldSlug,
  newSlug,
  published,
}) {
  const prefix = kind === 'article' ? '/article/' : '/product/'
  const encoded = (slug) => `${prefix}${encodeURIComponent(slug)}`
  const pathsToDrop = []
  if (oldSlug && oldSlug !== newSlug) {
    pathsToDrop.push(encoded(oldSlug))
  }
  if (!published && newSlug) {
    pathsToDrop.push(encoded(newSlug))
  }
  await invalidateCachedPaths(pathsToDrop)

  if (published && newSlug) {
    return refreshPath(encoded(newSlug))
  }
  return null
}

/** FAQ internal page: warm when active+internal, else drop. */
export async function syncFaqSeoCache(row, { oldSlug, oldId } = {}) {
  if (!row?.id) return null
  const pagePath = entityPath('page', row)
  const drop = []
  if (oldSlug && oldSlug !== row.slug) drop.push(`/page/${encodeURIComponent(oldSlug)}`)
  if (oldId) drop.push(`/page/${oldId}`)
  if (drop.length) await invalidateCachedPaths(drop)

  const live =
    row.is_active !== false && row.is_internal_page === true && !!row.slug
  if (live) return refreshPath(pagePath)
  await invalidateCachedPath(pagePath)
  return null
}
