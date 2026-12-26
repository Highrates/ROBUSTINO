import { isGeneratedPreview } from '../../../shared/ogPreview.js'
import fs from 'fs/promises'
import path from 'path'
import { SPA_DIST, escapeHtml, formatPageTitle } from './config.js'
import { normalizeSeoText } from '../../../shared/productContent.js'

let cachedTemplate = null
let cachedTemplateMtime = 0

const FALLBACK_TEMPLATE = `<!doctype html>
<html lang="ru">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>ROBUSTINO</title>
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>`

export async function getTemplateVersion() {
  if (!SPA_DIST) return 'fallback'
  try {
    const stat = await fs.stat(path.join(SPA_DIST, 'index.html'))
    return String(stat.mtimeMs)
  } catch {
    return 'fallback'
  }
}

async function loadTemplate() {
  if (!SPA_DIST) return FALLBACK_TEMPLATE
  const indexPath = path.join(SPA_DIST, 'index.html')
  try {
    const stat = await fs.stat(indexPath)
    if (cachedTemplate && stat.mtimeMs === cachedTemplateMtime) {
      return cachedTemplate
    }
    cachedTemplate = await fs.readFile(indexPath, 'utf8')
    cachedTemplateMtime = stat.mtimeMs
    return cachedTemplate
  } catch {
    return FALLBACK_TEMPLATE
  }
}

function upsertMeta(html, attr, key, content) {
  if (!content) return html
  const reName = new RegExp(
    `<meta[^>]+${attr}=["']${key}["'][^>]*>`,
    'i'
  )
  const tag = `<meta ${attr}="${key}" content="${escapeHtml(content)}" />`
  if (reName.test(html)) {
    return html.replace(reName, () => tag)
  }
  return html.replace(/<\/head>/i, () => `  ${tag}\n  </head>`)
}

function upsertLink(html, rel, href) {
  const re = new RegExp(`<link[^>]+rel=["']${rel}["'][^>]*>`, 'i')
  const tag = `<link rel="${rel}" href="${escapeHtml(href)}" />`
  if (re.test(html)) return html.replace(re, () => tag)
  return html.replace(/<\/head>/i, () => `  ${tag}\n  </head>`)
}

/**
 * Build HTML document with SEO meta + crawlable content snippet.
 */
export async function buildSeoHtml(meta) {
  let html = await loadTemplate()
  const title = meta.title ? formatPageTitle(meta.title) : 'ROBUSTINO'
  const description = normalizeSeoText(meta.description || '')
  const canonical = meta.canonical
  const image = meta.image
  const ogType =
    meta.type === 'product' ? 'product' : meta.type === 'article' ? 'article' : 'website'

  html = html.replace(/<title>[^<]*<\/title>/i, () => `<title>${escapeHtml(title)}</title>`)
  html = upsertMeta(html, 'name', 'description', description)
  if (meta.noindex) {
    html = upsertMeta(html, 'name', 'robots', 'noindex, follow')
    html = html.replace(
      '<meta name="robots" content="noindex, follow" />',
      '<meta name="robots" content="noindex, follow" id="seo-robots" />'
    )
  }
  if (canonical) html = upsertLink(html, 'canonical', canonical)

  html = upsertMeta(html, 'property', 'og:site_name', 'ROBUSTINO')
  html = upsertMeta(html, 'property', 'og:title', title)
  html = upsertMeta(html, 'property', 'og:description', description)
  if (canonical) html = upsertMeta(html, 'property', 'og:url', canonical)
  html = upsertMeta(html, 'property', 'og:type', ogType)
  if (image) html = upsertMeta(html, 'property', 'og:image', image)
  html = upsertMeta(html, 'property', 'og:locale', 'ru_RU')
  if (image) {
    html = upsertMeta(html, 'property', 'og:image:alt', meta.imageAlt || meta.h1 || title)
    if (isGeneratedPreview(image)) {
      html = upsertMeta(html, 'property', 'og:image:type', 'image/jpeg')
      html = upsertMeta(html, 'property', 'og:image:width', '1200')
      html = upsertMeta(html, 'property', 'og:image:height', '630')
    }
  }

  html = upsertMeta(html, 'name', 'twitter:card', image ? 'summary_large_image' : 'summary')
  html = upsertMeta(html, 'name', 'twitter:title', title)
  html = upsertMeta(html, 'name', 'twitter:description', description)
  if (image) {
    html = upsertMeta(html, 'name', 'twitter:image', image)
    html = upsertMeta(html, 'name', 'twitter:image:alt', meta.imageAlt || meta.h1 || title)
  }

  if (meta.jsonLd) {
    const json = JSON.stringify(meta.jsonLd).replace(/</g, '\\u003c')
    // id lets the SPA remove this before Helmet injects route JSON-LD (no duplicates)
    const script = `<script type="application/ld+json" id="seo-json-ld">${json}</script>`
    html = html.replace(/<\/head>/i, () => `  ${script}\n  </head>`)
  }

  const h1 = escapeHtml(meta.h1 || title)
  const bodyText = escapeHtml(meta.bodyText || description)
  let breadcrumbHtml = ''
  if (Array.isArray(meta.breadcrumbs) && meta.breadcrumbs.length >= 2) {
    const parts = meta.breadcrumbs
      .map((c, i) => {
        const name = escapeHtml(c.name || '')
        const isLast = i === meta.breadcrumbs.length - 1
        if (!isLast && c.path) {
          return `<li><a href="${escapeHtml(c.path)}">${name}</a></li>`
        }
        return `<li><span>${name}</span></li>`
      })
      .join('')
    breadcrumbHtml = `<nav aria-label="Хлебные крошки"><ol>${parts}</ol></nav>`
  }
  const linkHtml = (link) =>
    link.path
      ? `<a href="${escapeHtml(link.path)}">${escapeHtml(link.name)}</a>`
      : `<span>${escapeHtml(link.name)}</span>`

  const sectionsHtml = (meta.sections || [])
    .filter((section) => section.items?.length)
    .map((section) => {
      const heading = section.title ? `<h2>${escapeHtml(section.title)}</h2>` : ''
      const items = section.items
        .map((item) => {
          const children = item.children?.length
            ? `<ul>${item.children.map((child) => `<li>${linkHtml(child)}</li>`).join('')}</ul>`
            : ''
          return `<li>${linkHtml(item)}${children}</li>`
        })
        .join('')
      return `<section>${heading}<ul>${items}</ul></section>`
    })
    .join('')

  const navigationHtml = meta.navigation === false
    ? ''
    : `<nav aria-label="Основная навигация">${[
        ['/', 'Главная'],
        ['/products', 'Каталог'],
        ['/about', 'О нас'],
        ['/projects', 'Реализованные объекты'],
        ['/articles', 'Статьи'],
        ['/upholstery', 'Обивка'],
        ['/#contacts', 'Контакты'],
      ]
        .map(([href, name]) => `<a href="${href}">${name}</a>`)
        .join(' / ')}</nav>`

  const seoBlock = meta.empty
    ? ''
    : `<div id="seo-content" style="font-family: Commissioner, sans-serif; color: #363636; max-width: 90vw; margin: 0 auto; padding: 24px 0;">${navigationHtml}${breadcrumbHtml}<h1>${h1}</h1><p>${bodyText}</p>${sectionsHtml}<footer><p>ROBUSTINO — бренд фабрики <a href="https://ratco.ru/">РАТКО</a> · <a href="mailto:info@ratco.ru">info@ratco.ru</a></p></footer></div>`

  if (!meta.canonical) {
    html = html.replace(/<link[^>]+rel=["']canonical["'][^>]*>/i, '')
  }

  if (/id=["']root["']/.test(html)) {
    html = html.replace(
      /(<div[^>]*id=["']root["'][^>]*>)/i,
      (match) => `${match}${seoBlock}`
    )
  } else {
    html = html.replace(/<body[^>]*>/i, (m) => `${m}\n${seoBlock}`)
  }

  return html
}
