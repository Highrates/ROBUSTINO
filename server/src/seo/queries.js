import { normalizeProductContent } from '../../../shared/productContent.js'
import { query } from '../db.js'
import { entityPath } from '../../../shared/productDescription.js'

/** All published models are indexable; catalog visibility only controls the UI. */
export async function listPublishedProductSlugs() {
  const { rows } = await query(
    `SELECT id, name, type, slug, parent_product_id, show_only_on_main_model,
            COALESCE(updated_at, created_at) AS updated_at
     FROM products
     WHERE status = 'published'
       AND slug IS NOT NULL AND slug <> ''
     ORDER BY display_order ASC NULLS LAST, created_at DESC`
  )
  return rows.map(normalizeProductContent)
}

export async function listSeoProjects() {
  const { rows } = await query(
    `SELECT pr.id, pr.name,
            COALESCE(
              json_agg(
                json_build_object('id', p.id, 'name', p.name, 'slug', p.slug)
                ORDER BY p.display_order ASC NULLS LAST, p.created_at DESC
              ) FILTER (WHERE p.id IS NOT NULL),
              '[]'::json
            ) AS products
     FROM projects pr
     LEFT JOIN products p
       ON p.status = 'published'
      AND p.slug IS NOT NULL AND p.slug <> ''
      AND (
        p.id = pr.product_id
        OR EXISTS (
          SELECT 1 FROM product_projects pp
          WHERE pp.project_id = pr.id AND pp.product_id = p.id
        )
      )
     GROUP BY pr.id
     ORDER BY pr.display_order ASC NULLS LAST, pr.created_at DESC`
  )
  return rows.map((row) => ({ ...row, products: (row.products || []).map(normalizeProductContent) }))
}

/** Private shared links and admin previews; never include their content in SEO HTML. */
export async function getRestrictedDocument(kind, key, { admin = false, token = null } = {}) {
  if (kind === 'product') {
    const { rows } = await query(
      `SELECT id, slug, status, private_token
       FROM products
       WHERE slug = $1 OR private_token = $1 OR id::text = $1
       ORDER BY (slug = $1) DESC
       LIMIT 1`,
      [key]
    )
    const row = rows[0]
    if (!row) return null
    if (row.status === 'published') return { redirect: row.slug !== key ? row.slug : null }
    if (
      row.status === 'link_only' &&
      row.private_token &&
      (key === row.private_token || token === row.private_token)
    ) {
      return { private: true }
    }
    if (admin) return { private: true }
    return null
  }
  if (kind === 'article' && admin) {
    const { rows } = await query('SELECT id FROM articles WHERE slug = $1 LIMIT 1', [key])
    if (rows[0]) return { private: true }
  }
  return null
}

export async function listPublishedArticleSlugs() {
  const { rows } = await query(
    `SELECT slug, title, COALESCE(updated_at, published_at, created_at) AS updated_at, published_at FROM articles
     WHERE status = 'published' AND slug IS NOT NULL AND slug <> ''
     ORDER BY display_order ASC NULLS LAST, created_at DESC`
  )
  return rows
}

/** Active FAQ Q&A for homepage FAQPage schema. */
export async function listActiveFaqs() {
  const { rows } = await query(
    `SELECT id, question, answer, display_order, is_active, updated_at, created_at
     FROM faq
     WHERE is_active = true
     ORDER BY display_order ASC NULLS LAST, created_at ASC`
  )
  return rows
}

export async function listActiveInternalFaqPages() {
  const { rows } = await query(
    `SELECT id, name, slug, updated_at FROM faq_links
     WHERE is_active = true AND is_internal_page = true AND slug IS NOT NULL
     ORDER BY display_order ASC NULLS LAST`
  )
  return rows
}

export async function getPublishedProductBySlug(slug) {
  const { rows } = await query(
    `SELECT p.*,
            parent.slug AS parent_slug
     FROM products p
     LEFT JOIN products parent
       ON parent.id = p.parent_product_id
      AND parent.status = 'published'
     WHERE p.slug = $1
     LIMIT 1`,
    [slug]
  )
  const row = rows[0]
  if (!row || row.status !== 'published') return null
  return normalizeProductContent(row)
}

export async function getPublishedArticleBySlug(slug) {
  const { rows } = await query(
    `SELECT * FROM articles WHERE slug = $1 LIMIT 1`,
    [slug]
  )
  const row = rows[0]
  if (!row || row.status !== 'published') return null
  return normalizeProductContent(row)
}

/** Resolve by slug or legacy UUID id. */
export async function getActiveFaqPage(idOrSlug) {
  const key = String(idOrSlug || '')
  const byId =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      key
    )
  const { rows } = await query(
    byId
      ? `SELECT id, name, slug, rich_text, page_content, is_active, is_internal_page, updated_at
         FROM faq_links WHERE id = $1 LIMIT 1`
      : `SELECT id, name, slug, rich_text, page_content, is_active, is_internal_page, updated_at
         FROM faq_links WHERE slug = $1 LIMIT 1`,
    [key]
  )
  const row = rows[0]
  if (!row || row.is_active === false || !row.is_internal_page) return null
  return row
}

export async function listPublishedProductsForFeed() {
  const { rows } = await query(
    `SELECT * FROM products
     WHERE status = 'published'
     ORDER BY display_order ASC NULLS LAST, created_at DESC`
  )
  return rows.map(normalizeProductContent)
}

export async function listAllSeoPaths() {
  const staticPaths = [
    '/',
    '/products',
    '/about',
    '/articles',
    '/projects',
    '/upholstery',
  ]
  const [products, articles, pages] = await Promise.all([
    listPublishedProductSlugs(),
    listPublishedArticleSlugs(),
    listActiveInternalFaqPages(),
  ])
  return [
    ...staticPaths,
    ...products.map((p) => entityPath('product', p)),
    ...articles.map((a) => entityPath('article', a)),
    ...pages.map((p) => entityPath('page', p)),
  ]
}
