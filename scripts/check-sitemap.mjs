#!/usr/bin/env node
/**
 * Verify the sitemap and crawl the site without JavaScript.
 *
 * node scripts/check-sitemap.mjs
 * node scripts/check-sitemap.mjs --base http://127.0.0.1:4000 --report /tmp/crawl.json
 * node scripts/check-sitemap.mjs --submit
 *
 * --submit notifies IndexNow (Yandex, Bing) only after a successful production check.
 */
import fs from 'node:fs/promises'

const args = process.argv.slice(2)
function option(name, fallback) {
  const i = args.indexOf(name)
  if (i < 0) return fallback
  if (!args[i + 1] || args[i + 1].startsWith('--')) {
    throw new Error(`Missing value for ${name}`)
  }
  return args[i + 1]
}

const base = new URL(option('--base', 'https://robustino.ru')).origin
const reportPath = option('--report', null)
const submit = args.includes('--submit')
const production = 'https://robustino.ru'
const indexNowKey = 'f1c7e4b9f4304e18158ecc37100b2443'

const decode = (s) =>
  String(s || '').replace(/&(?:amp|quot|apos|lt|gt|#39|#x27);/gi, (entity) => ({
    '&amp;': '&',
    '&quot;': '"',
    '&apos;': "'",
    '&lt;': '<',
    '&gt;': '>',
    '&#39;': "'",
    '&#x27;': "'",
  })[entity.toLowerCase()])

function normalize(url) {
  const u = new URL(url)
  return decodeURIComponent(u.pathname)
}

function attributes(tag) {
  const result = {}
  for (const m of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    result[m[1].toLowerCase()] = decode(m[2] ?? m[3])
  }
  return result
}

async function get(path) {
  const res = await fetch(base + path, {
    redirect: 'manual',
    headers: { Accept: 'text/html,application/xhtml+xml,application/xml,*/*;q=0.8' },
    signal: AbortSignal.timeout(30000),
  })
  return { status: res.status, headers: res.headers, body: await res.text() }
}

const errors = []
const sitemap = await get('/sitemap.xml')
if (sitemap.status !== 200) throw new Error(`Sitemap returned HTTP ${sitemap.status}`)

const entries = [...sitemap.body.matchAll(/<url>([\s\S]*?)<\/url>/g)].map((m) => ({
  loc: decode(m[1].match(/<loc>([\s\S]*?)<\/loc>/)?.[1]),
  lastmod: m[1].match(/<lastmod>([\s\S]*?)<\/lastmod>/)?.[1] || null,
}))

const productsResponse = await get('/api/products')
if (productsResponse.status !== 200) {
  throw new Error(`Products API returned HTTP ${productsResponse.status}`)
}
const products = (JSON.parse(productsResponse.body)).filter((p) => p.status === 'published')

const byPath = new Map()
for (const entry of entries) {
  const path = normalize(entry.loc)
  if (byPath.has(path)) errors.push(`Duplicate sitemap URL: ${entry.loc}`)
  byPath.set(path, entry)
}

const productPaths = new Set()
for (const p of products) {
  if (!p.slug) {
    errors.push(`Published product without slug: ${p.id} ${p.name}`)
    continue
  }
  const path = `/product/${p.slug}`
  productPaths.add(path)
  const entry = byPath.get(path)
  if (!entry) {
    errors.push(`Published product missing from sitemap: ${p.id} ${p.name}`)
    continue
  }
  if (!entry.lastmod || Number.isNaN(Date.parse(entry.lastmod))) {
    errors.push(`Missing or invalid lastmod: ${entry.loc}`)
  }
}
for (const path of byPath.keys()) {
  if (path.startsWith('/product/') && !productPaths.has(path)) {
    errors.push(`Sitemap contains a product that is not published: ${path}`)
  }
}

const pages = new Map()
const queue = ['/']
const queued = new Set(['/'])

async function inspect(path) {
  let res
  try {
    res = await get(path)
  } catch (error) {
    errors.push(`${path}: ${error.message}`)
    return { status: 0, location: null, canonical: [], noindex: false, links: [] }
  }
  const canonical = []
  const links = []
  let noindex = /noindex/i.test(res.headers.get('x-robots-tag') || '')
  for (const m of res.body.matchAll(/<link\b[^>]*>/gi)) {
    const a = attributes(m[0])
    if (a.rel === 'canonical') canonical.push(a.href)
  }
  for (const m of res.body.matchAll(/<meta\b[^>]*>/gi)) {
    const a = attributes(m[0])
    if (['robots', 'googlebot', 'yandex'].includes((a.name || '').toLowerCase())) {
      noindex ||= /noindex/i.test(a.content || '')
    }
  }
  for (const m of res.body.matchAll(/<a\b[^>]*>/gi)) {
    const href = attributes(m[0]).href
    if (!href) continue
    const u = new URL(href, base + path)
    if (u.origin === base) links.push(u.pathname)
  }
  return {
    status: res.status,
    location: res.headers.get('location'),
    canonical,
    noindex,
    links,
  }
}

while (queue.length) {
  const path = queue.shift()
  const key = decodeURIComponent(path)
  if (pages.has(key)) continue
  const page = await inspect(path)
  pages.set(key, page)
  for (const link of page.links) {
    const next = decodeURIComponent(link)
    if (!queued.has(next) && !pages.has(next)) {
      queued.add(next)
      queue.push(link)
    }
  }
}

const report = []
for (const [path, entry] of byPath) {
  const reachable = pages.has(path)
  const page = pages.get(path) || await inspect(new URL(entry.loc).pathname)
  const problems = []
  if (page.status !== 200) problems.push(`HTTP ${page.status}`)
  if (page.canonical.length !== 1 || page.canonical[0] !== entry.loc) {
    problems.push(`canonical mismatch: ${JSON.stringify(page.canonical)}`)
  }
  if (page.noindex) problems.push('noindex')
  if (!reachable) problems.push('not reachable from homepage without JavaScript')
  for (const problem of problems) errors.push(`${entry.loc}: ${problem}`)
  report.push({
    url: entry.loc,
    status: page.status,
    canonical: page.canonical,
    lastmod: entry.lastmod,
    reachable,
    problems,
  })
}

const result = {
  checkedAt: new Date().toISOString(),
  base,
  publishedProducts: products.length,
  sitemapProducts: [...byPath.keys()].filter((p) => p.startsWith('/product/')).length,
  sitemapUrls: entries.length,
  crawledUrls: pages.size,
  errors,
  pages: report,
}

if (submit) {
  if (base !== production) {
    errors.push('Submission is only allowed for https://robustino.ru')
  } else if (entries.some((e) => new URL(e.loc).origin !== production)) {
    errors.push('Sitemap contains URLs outside the production domain')
  }
  if (!errors.length) {
    const keyLocation = `${production}/${indexNowKey}.txt`
    const keyResponse = await get(`/${indexNowKey}.txt`)
    if (keyResponse.status !== 200 || keyResponse.body.trim() !== indexNowKey) {
      errors.push('IndexNow verification file is not available on production')
    } else {
      const response = await fetch('https://api.indexnow.org/indexnow', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify({
          host: 'robustino.ru',
          key: indexNowKey,
          keyLocation,
          urlList: entries.map((e) => e.loc),
        }),
        signal: AbortSignal.timeout(30000),
      })
      result.submission = { service: 'IndexNow', status: response.status }
      if (![200, 202].includes(response.status)) {
        errors.push(`IndexNow returned HTTP ${response.status}: ${await response.text()}`)
      }
    }
  }
}

if (reportPath) await fs.writeFile(reportPath, JSON.stringify(result, null, 2) + '\n')
console.log(
  `Products: ${result.sitemapProducts}/${result.publishedProducts}; ` +
  `sitemap URLs: ${result.sitemapUrls}; crawled: ${result.crawledUrls}; errors: ${errors.length}`
)
for (const error of errors) console.error(`- ${error}`)
if (result.submission) console.log(`IndexNow: HTTP ${result.submission.status}`)
if (errors.length) process.exitCode = 1
