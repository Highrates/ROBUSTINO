import { getProductTitle } from '../../../shared/productContent.js'
import { firstProductImage } from '../../../shared/ogPreview.js'
import { normalizeProductContent, getProductHeading } from '../../../shared/productContent.js'
import {
  SITE_PUBLIC_URL,
  DEFAULT_TITLE,
  DEFAULT_DESCRIPTION,
  DEFAULT_OG_IMAGE,
  ORGANIZATION_LOGO,
  absoluteUrl,
  truncateMeta,
  formatPageTitle,
  resolveOgImage,
} from './config.js'
import { buildFaqPageEntity } from '../../../shared/faqJsonLd.js'
import {
  buildBreadcrumbListEntity,
  productBreadcrumbCrumbs,
} from '../../../shared/breadcrumbs.js'
import { listActiveFaqs } from './queries.js'
import { LISTING_CONTENT } from '../../../shared/listingContent.js'
import { entityPath, getProductDescription } from '../../../shared/productDescription.js'

/** Every published model has its own indexable URL, including configurations. */
function productMeta(product) {
  product = normalizeProductContent(product)
  const title = formatPageTitle(
    getProductTitle(product)
  )
  const productDescription = getProductDescription(product)
  const description =
    product.seo_description?.trim() ||
    product.card_excerpt?.trim() ||
    truncateMeta(productDescription) ||
    DEFAULT_DESCRIPTION
  const image = firstProductImage(product)
  const path = entityPath('product', product)
  const canonicalPath = path

  const crumbs = productBreadcrumbCrumbs(product.name, path)
  const breadcrumbLd = buildBreadcrumbListEntity(crumbs, absoluteUrl)

  const meta = {
    title,
    description,
    path,
    canonical: absoluteUrl(canonicalPath),
    image: resolveOgImage(image),
    imageAlt: product.name,
    type: 'product',
    h1: getProductHeading(product),
    bodyText: truncateMeta(productDescription, 800),
    noindex: false,
    breadcrumbs: crumbs,
  }

  const graph = [
    {
      '@type': 'Product',
      name: product.name,
      description: truncateMeta(productDescription || description, 500),
      image: image ? [absoluteUrl(image)] : [absoluteUrl(DEFAULT_OG_IMAGE)],
      brand: { '@type': 'Brand', name: 'ROBUSTINO' },
      manufacturer: {
        '@type': 'Organization',
        name: 'РАТКО',
        legalName: 'ООО «РАТКО М»',
        url: 'https://ratco.ru/',
      },
      sku: product.slug,
      url: absoluteUrl(path),
    },
  ]
  if (breadcrumbLd) graph.push(breadcrumbLd)

  if (graph.length) {
    meta.jsonLd = {
      '@context': 'https://schema.org',
      '@graph': graph,
    }
  }

  return meta
}

function articleMeta(article) {
  const title = formatPageTitle(
    article.seo_title?.trim() || `${article.title} — ROBUSTINO`
  )
  const description =
    article.seo_description?.trim() ||
    truncateMeta(article.excerpt || article.subtitle || article.content) ||
    DEFAULT_DESCRIPTION
  const path = entityPath('article', article)
  return {
    title,
    description,
    path,
    canonical: absoluteUrl(path),
    image: resolveOgImage(article.cover_image),
    imageAlt: article.title,
    type: 'article',
    h1: article.title,
    bodyText: truncateMeta(article.excerpt || article.content, 800),
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'Article',
      headline: article.title,
      description,
      image: absoluteUrl(article.cover_image || DEFAULT_OG_IMAGE),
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
      url: absoluteUrl(path),
    },
  }
}

function faqMeta(link) {
  const path = entityPath('page', link)
  const description =
    truncateMeta(link.rich_text || link.page_content) || DEFAULT_DESCRIPTION
  return {
    title: formatPageTitle(link.name),
    description,
    path,
    canonical: absoluteUrl(path),
    image: resolveOgImage(null),
    type: 'website',
    h1: link.name,
    bodyText: truncateMeta(link.page_content || link.rich_text, 800),
  }
}

function staticPage(partial) {
  return {
    image: resolveOgImage(null),
    type: 'website',
    ...partial,
    title: formatPageTitle(partial.title),
    canonical: partial.canonical || absoluteUrl(partial.path),
  }
}

function homeBaseGraph() {
  return [
    {
      '@type': 'Organization',
      name: 'ROBUSTINO',
      url: SITE_PUBLIC_URL,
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
      url: SITE_PUBLIC_URL,
      description: DEFAULT_DESCRIPTION,
    },
  ]
}

/** Home meta + Organization/WebSite + FAQPage from active FAQs. */
export async function getHomeMeta() {
  const faqs = await listActiveFaqs()
  const graph = homeBaseGraph()
  const faqEntity = buildFaqPageEntity(faqs)
  if (faqEntity) graph.push(faqEntity)

  let updatedAt = null
  for (const f of faqs) {
    const t = f.updated_at || f.created_at
    if (!t) continue
    const ms = new Date(t).getTime()
    if (!updatedAt || ms > new Date(updatedAt).getTime()) updatedAt = t
  }

  return {
    ...staticPage({
      title: DEFAULT_TITLE,
      description: DEFAULT_DESCRIPTION,
      path: '/',
      canonical: SITE_PUBLIC_URL + '/',
      h1: 'ROBUSTINO',
      bodyText: DEFAULT_DESCRIPTION,
    }),
    jsonLd: {
      '@context': 'https://schema.org',
      '@graph': graph,
    },
    updatedAt,
  }
}

const STATIC = {
  '/': staticPage({
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
    path: '/',
    canonical: SITE_PUBLIC_URL + '/',
    h1: 'ROBUSTINO',
    bodyText: DEFAULT_DESCRIPTION,
    jsonLd: {
      '@context': 'https://schema.org',
      '@graph': homeBaseGraph(),
    },
  }),
  '/products': staticPage({
    title: 'Каталог кресел — ROBUSTINO',
    description:
      'Каталог кресел ROBUSTINO для актовых, зрительных и конференц-залов. Модели, характеристики и проекты.',
    path: '/products',
    h1: LISTING_CONTENT['/products'].h1,
    bodyText: LISTING_CONTENT['/products'].intro,
  }),
  '/about': staticPage({
    title: 'О компании — ROBUSTINO',
    description:
      'ROBUSTINO — производитель надёжных кресел для актовых и зрительных залов. История и подход к производству.',
    path: '/about',
    h1: 'О компании',
    bodyText:
      'ROBUSTINO — бренд кресел фабрики РАТКО (ООО «РАТКО М», Обнинск) для актовых и зрительных залов.',
  }),
  '/articles': staticPage({
    title: 'Статьи — ROBUSTINO',
    description: 'Статьи и материалы ROBUSTINO о креслах для залов, проектах и обивке.',
    path: '/articles',
    h1: LISTING_CONTENT['/articles'].h1,
    bodyText: LISTING_CONTENT['/articles'].intro,
  }),
  '/projects': staticPage({
    title: 'Реализованные объекты — ROBUSTINO',
    description:
      'Реализованные объекты ROBUSTINO: актовые и зрительные залы, оснащённые нашими креслами.',
    path: '/projects',
    h1: LISTING_CONTENT['/projects'].h1,
    bodyText: LISTING_CONTENT['/projects'].intro,
  }),
  '/upholstery': staticPage({
    title: 'Обивка — ROBUSTINO',
    description: 'Варианты обивки кресел ROBUSTINO: коллекции тканей и цветов.',
    path: '/upholstery',
    h1: 'Обивка',
    bodyText: 'Варианты обивки кресел ROBUSTINO: коллекции тканей и цветов.',
  }),
}

export { productMeta, articleMeta, faqMeta, STATIC }
