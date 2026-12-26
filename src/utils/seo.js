import { getProductTitle } from '@shared/productContent.js'
import { previewImage, firstProductImage, DEFAULT_PREVIEW_SOURCE } from '@shared/ogPreview.js'
import { formatSeoTitle, normalizeProductContent } from '@shared/productContent.js'
import { buildFaqPageEntity } from '@shared/faqJsonLd'
import { entityPath, getProductDescription } from '@shared/productDescription.js'

import {
  buildBreadcrumbListEntity,
  productBreadcrumbCrumbs,
} from '@shared/breadcrumbs'

/** Public site origin (browser). Override with VITE_SITE_URL if needed. */
export const SITE_URL = (
  typeof import.meta !== 'undefined' && import.meta.env?.VITE_SITE_URL
    ? String(import.meta.env.VITE_SITE_URL)
    : 'https://robustino.ru'
).replace(/\/$/, '')

export const DEFAULT_TITLE = 'ROBUSTINO — кресла для актовых и зрительных залов'
export const DEFAULT_DESCRIPTION =
  'Производитель кресел ROBUSTINO: кресла для актовых, зрительных и конференц-залов. Каталог моделей, проекты и обивка.'

export const DEFAULT_OG_IMAGE = previewImage(DEFAULT_PREVIEW_SOURCE)
export const ORGANIZATION_LOGO = '/logo-org.png'

/** Keep in sync with server/src/seo/config.js formatPageTitle */
export function formatPageTitle(title) {
  return formatSeoTitle(title, DEFAULT_TITLE)
}

/** Truncate plain text for meta description (~160 chars). */
export function truncateMeta(text, max = 160) {
  const plain = String(text || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (plain.length <= max) return plain
  return `${plain.slice(0, max - 1).trim()}…`
}

export function absoluteUrl(pathOrUrl) {
  if (!pathOrUrl) return SITE_URL
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl
  const path = pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`
  return `${SITE_URL}${path}`
}

/**
 * @param {object} product
 */
export function productSeo(product) {
  if (!product) {
    return {
      title: DEFAULT_TITLE,
      description: DEFAULT_DESCRIPTION,
      path: '/products',
      image: DEFAULT_OG_IMAGE,
    }
  }
  product = normalizeProductContent(product)
  const path = entityPath('product', product) || '/products'
  const canonicalPath = path

  const title = formatPageTitle(
    getProductTitle(product)
  )
  const productDescription = getProductDescription(product)
  const description =
    product.seo_description?.trim() ||
    product.card_excerpt?.trim() ||
    truncateMeta(productDescription) ||
    DEFAULT_DESCRIPTION
  const sourceImage = firstProductImage(product)
  const image = sourceImage ? previewImage(sourceImage) : DEFAULT_OG_IMAGE

  const crumbs = productBreadcrumbCrumbs(product.name, path)
  const breadcrumbLd = buildBreadcrumbListEntity(crumbs, absoluteUrl)

  const seo = {
    title,
    description,
    path,
    canonical: absoluteUrl(canonicalPath),
    image,
    imageAlt: product.name,
    type: 'product',
    noindex: Boolean(product.status && product.status !== 'published'),
    breadcrumbs: crumbs.map((c) => ({
      name: c.name,
      to: c.path,
    })),
  }

  const graph = []
  if (!product.status || product.status === 'published') {
    graph.push({
      '@type': 'Product',
      name: product.name,
      description: truncateMeta(productDescription || description, 500),
      image: [absoluteUrl(sourceImage || image)],
      brand: { '@type': 'Brand', name: 'ROBUSTINO' },
      manufacturer: {
        '@type': 'Organization',
        name: 'РАТКО',
        legalName: 'ООО «РАТКО М»',
        url: 'https://ratco.ru/',
      },
      sku: product.slug,
      url: absoluteUrl(path),
    })
  }
  if (breadcrumbLd) graph.push(breadcrumbLd)

  if (graph.length) {
    seo.jsonLd = {
      '@context': 'https://schema.org',
      '@graph': graph,
    }
  }

  return seo
}

export function articleSeo(article) {
  if (!article) {
    return {
      title: formatPageTitle('Статьи'),
      description: DEFAULT_DESCRIPTION,
      path: '/articles',
      image: DEFAULT_OG_IMAGE,
    }
  }
  const title = formatPageTitle(
    article.seo_title?.trim() || `${article.title} — ROBUSTINO`
  )
  const description =
    article.seo_description?.trim() ||
    truncateMeta(article.excerpt || article.subtitle || article.content) ||
    DEFAULT_DESCRIPTION
  const image = article.cover_image ? previewImage(article.cover_image) : DEFAULT_OG_IMAGE
  return {
    title,
    description,
    path: entityPath('article', article),
    image,
    imageAlt: article.title,
    type: 'article',
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'Article',
      headline: article.title,
      description,
      image: absoluteUrl(article.cover_image || image),
      datePublished: article.published_at || article.article_date || undefined,
      author: { '@type': 'Organization', name: 'ROBUSTINO' },
      publisher: {
        '@type': 'Organization',
        name: 'ROBUSTINO',
        logo: {
          '@type': 'ImageObject',
          url: absoluteUrl(ORGANIZATION_LOGO),
        },
      },
      url: absoluteUrl(entityPath('article', article)),
    },
  }
}

export function pageSeo(link) {
  const name = link?.name || 'Страница'
  const description = truncateMeta(link?.rich_text || link?.page_content) || DEFAULT_DESCRIPTION
  const key = link?.slug || link?.id
  return {
    title: formatPageTitle(name),
    description,
    path: key ? entityPath('page', link) : '/',
    image: DEFAULT_OG_IMAGE,
    type: 'website',
  }
}

function homeBaseGraph() {
  return [
    {
      '@type': 'Organization',
      name: 'ROBUSTINO',
      url: SITE_URL,
      email: 'info@ratco.ru',
      parentOrganization: {
        '@type': 'Organization',
        name: 'РАТКО',
        legalName: 'ООО «РАТКО М»',
        url: 'https://ratco.ru/',
      },
      logo: {
        '@type': 'ImageObject',
        url: absoluteUrl(ORGANIZATION_LOGO),
        width: 512,
        height: 512,
      },
    },
    {
      '@type': 'WebSite',
      name: 'ROBUSTINO',
      url: SITE_URL,
      description: DEFAULT_DESCRIPTION,
    },
  ]
}

/** Home SeoHead props; merges FAQPage into @graph when FAQs are loaded. */
export function buildHomeSeo(faqs = []) {
  const graph = homeBaseGraph()
  const faqEntity = buildFaqPageEntity(faqs)
  if (faqEntity) graph.push(faqEntity)
  return {
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
    path: '/',
    image: DEFAULT_OG_IMAGE,
    type: 'website',
    jsonLd: {
      '@context': 'https://schema.org',
      '@graph': graph,
    },
  }
}

export const STATIC_PAGES = {
  home: buildHomeSeo(),
  products: {
    title: formatPageTitle('Каталог кресел'),
    description:
      'Каталог кресел ROBUSTINO для актовых, зрительных и конференц-залов. Модели, характеристики и проекты.',
    path: '/products',
    image: DEFAULT_OG_IMAGE,
  },
  about: {
    title: formatPageTitle('О компании'),
    description:
      'ROBUSTINO — производитель надёжных кресел для актовых и зрительных залов. История и подход к производству.',
    path: '/about',
    image: DEFAULT_OG_IMAGE,
  },
  articles: {
    title: formatPageTitle('Статьи'),
    description: 'Статьи и материалы ROBUSTINO о креслах для залов, проектах и обивке.',
    path: '/articles',
    image: DEFAULT_OG_IMAGE,
  },
  projects: {
    title: formatPageTitle('Реализованные объекты'),
    description:
      'Реализованные объекты ROBUSTINO: актовые и зрительные залы, оснащённые нашими креслами.',
    path: '/projects',
    image: DEFAULT_OG_IMAGE,
  },
  upholstery: {
    title: formatPageTitle('Обивка'),
    description: 'Варианты обивки кресел ROBUSTINO: коллекции тканей и цветов.',
    path: '/upholstery',
    image: DEFAULT_OG_IMAGE,
  },
}
