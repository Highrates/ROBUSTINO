import { Router } from 'express'
import express from 'express'
import { SPA_DIST } from './config.js'
import { getHtmlForPath } from './cache.js'
import { buildSeoHtml } from './shell.js'
import { getActiveFaqPage, getRestrictedDocument } from './queries.js'
import { sendSitemap, sendFeed } from './routes.js'
import { fail } from '../errors.js'
import { optionalAuth, isAdmin } from '../auth.js'
import { isUuid } from '../../../shared/slugify.js'

const router = Router()

const HTML_ROUTES = [
  '/',
  '/products',
  '/about',
  '/articles',
  '/projects',
  '/upholstery',
]

const ADMIN_ROUTES = [
  '/admin',
  '/admin/login',
  ...['products', 'articles', 'projects', 'faq', 'upholstery', 'collections', 'faq-links']
    .flatMap((section) => [
      `/admin/${section}`,
      `/admin/${section}/new`,
      `/admin/${section}/:id/edit`,
    ]),
  '/admin/presentation',
  '/admin/chat',
  '/admin/settings',
  '/styleguide',
]

function wantsHtml(req) {
  const accept = req.headers.accept || ''
  if (req.path === '/api' || req.path.startsWith('/api/') || req.path.startsWith('/media/')) {
    return false
  }
  if (/\.[a-z0-9]{2,5}$/i.test(req.path) && !req.path.endsWith('.html')) return false
  return (
    accept.includes('text/html') ||
    accept.includes('application/xhtml+xml') ||
    accept.includes('*/*') ||
    !accept
  )
}

function queryOf(req) {
  const index = req.originalUrl.indexOf('?')
  return index >= 0 ? req.originalUrl.slice(index) : ''
}

function redirectTrailingSlash(req, res) {
  if (req.path !== '/' && req.path.endsWith('/')) {
    const originalPath = req.originalUrl.split('?')[0]
    const normalized = '/' + originalPath.replace(/^\/+/, '').replace(/\/+$/, '')
    res.redirect(301, `${normalized}${queryOf(req)}`)
    return true
  }
  return false
}

async function sendNotFound(res) {
  const html = await buildSeoHtml({
    title: 'Страница не найдена — ROBUSTINO',
    description: 'Такой страницы нет или она была удалена.',
    h1: 'Страница не найдена',
    bodyText: 'Такой страницы нет или она была удалена.',
    noindex: true,
  })
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Robots-Tag', 'noindex, follow')
  return res.status(404).type('html').send(html)
}

async function sendPrivateShell(res) {
  const html = await buildSeoHtml({
    title: 'ROBUSTINO',
    noindex: true,
    empty: true,
    navigation: false,
  })
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Robots-Tag', 'noindex, nofollow')
  return res.status(200).type('html').send(html)
}

async function sendSeoHtml(res, urlPath, req = null) {
  const html = await getHtmlForPath(urlPath, { useCache: true })
  if (!html) {
    const match = urlPath.match(/^\/(product|article)\/([^/]+)$/)
    if (match && req) {
      const kind = match[1]
      const key = decodeURIComponent(match[2])
      const restricted = await getRestrictedDocument(kind, key, {
        admin: isAdmin(req),
        token: typeof req.query.token === 'string' ? req.query.token : null,
      })
      if (restricted?.redirect) {
        return res.redirect(
          301,
          `/product/${encodeURIComponent(restricted.redirect)}${queryOf(req)}`
        )
      }
      if (restricted?.private) return sendPrivateShell(res)
    }
    return sendNotFound(res)
  }
  return res.status(200).type('html').send(html)
}

async function handleDocument(req, res, urlPath) {
  try {
    if (!wantsHtml(req) && !(req.headers.accept || '').includes('text/html')) {
      return res.status(404).end()
    }
    if (redirectTrailingSlash(req, res)) return
    await sendSeoHtml(res, urlPath, req)
  } catch (e) {
    fail(res, e)
  }
}

for (const route of HTML_ROUTES) {
  router.get(route, (req, res) => handleDocument(req, res, route))
}

router.get('/product/:slug', optionalAuth, (req, res) =>
  handleDocument(req, res, `/product/${encodeURIComponent(req.params.slug)}`)
)

router.get('/article/:slug', optionalAuth, (req, res) =>
  handleDocument(req, res, `/article/${encodeURIComponent(req.params.slug)}`)
)

router.get('/page/:slug', async (req, res) => {
  try {
    if (!wantsHtml(req)) return res.status(404).end()
    if (redirectTrailingSlash(req, res)) return
    const key = req.params.slug
    const page = await getActiveFaqPage(key)
    if (!page?.slug) return await sendNotFound(res)
    // Legacy /page/:uuid → /page/:slug
    if (isUuid(key) && key !== page.slug) {
      return res.redirect(301, `/page/${encodeURIComponent(page.slug)}${queryOf(req)}`)
    }
    await sendSeoHtml(res, `/page/${encodeURIComponent(page.slug)}`, req)
  } catch (e) {
    fail(res, e)
  }
})

router.get(ADMIN_ROUTES, async (req, res) => {
  try {
    if (redirectTrailingSlash(req, res)) return
    await sendPrivateShell(res)
  } catch (e) {
    fail(res, e)
  }
})

router.get('/index.html', (req, res) => res.redirect(301, `/${queryOf(req)}`))

/**
 * Mount static assets from SPA_DIST and SEO document routes.
 * Call after /api routes in index.js.
 */
export function mountSpaAndSeo(app) {
  // Root aliases reuse the same handlers as /api/seo/*
  app.get('/sitemap.xml', sendSitemap)
  app.get('/feed.yml', sendFeed)

  app.use(router)

  app.use((req, res, next) => {
    if (
      req.path === '/api' ||
      req.path.startsWith('/api/') ||
      req.path === '/media' ||
      req.path.startsWith('/media/')
    ) {
      return next()
    }
    if (req.path === '/seo-cache' || req.path.startsWith('/seo-cache/')) {
      return res.status(404).end()
    }
    return next()
  })

  if (SPA_DIST) {
    app.use(
      express.static(SPA_DIST, {
        index: false,
        redirect: false,
        maxAge: '1y',
        setHeaders(res, filePath) {
          if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-cache')
          }
        },
      })
    )
  }

  app.get('*', async (req, res, next) => {
    try {
      if (req.path === '/api' || req.path.startsWith('/api/')) return next()
      if (req.path.startsWith('/media/')) return res.status(404).end()
      const browserNavigation = (req.headers.accept || '').includes('text/html')
      if (!wantsHtml(req) && !browserNavigation) return res.status(404).end()
      await sendNotFound(res)
    } catch (e) {
      fail(res, e)
    }
  })
}

export default router
