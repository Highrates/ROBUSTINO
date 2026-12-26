#!/usr/bin/env node
/**
 * Persist descriptions for published products whose description is empty.
 * Usage: cd /root/robustino-api && node scripts/backfill-product-descriptions.mjs [--dry-run]
 */
import 'dotenv/config'
import pool, { withClient } from '../src/db.js'
import { normalizeProductContent } from '../../shared/productContent.js'
import { getProductDescription, hasProductDescription } from '../../shared/productDescription.js'

const dryRun = process.argv.includes('--dry-run')

try {
  await withClient(async (client) => {
    await client.query('BEGIN')
    try {
      const { rows } = await client.query(
        `SELECT * FROM products
         WHERE status = 'published'
         ORDER BY display_order ASC NULLS LAST, created_at DESC
         FOR UPDATE`
      )
      let updated = 0
      let corrected = 0
      for (const original of rows) {
        const product = normalizeProductContent(original)
        const fields = ['name', 'type', 'description', 'full_description', 'seo_title', 'seo_description', 'card_excerpt']
          .filter((field) => product[field] !== original[field])
        if (fields.length) {
          console.log(`${dryRun ? '[dry-run] ' : ''}${product.id}: correct ${fields.join(', ')}`)
          if (!dryRun) {
            const assignments = fields.map((field, i) => `${field} = $${i + 1}`).join(', ')
            await client.query(
              `UPDATE products SET ${assignments}, updated_at = NOW() WHERE id = $${fields.length + 1}`,
              [...fields.map((field) => product[field]), product.id]
            )
          }
          corrected += 1
        }
        if (hasProductDescription(product)) continue
        const description = getProductDescription(product)
        console.log(`${dryRun ? '[dry-run] ' : ''}${product.id} ${product.name}: ${description}`)
        if (!dryRun) {
          await client.query(
            'UPDATE products SET description = $1, updated_at = NOW() WHERE id = $2',
            [description, product.id]
          )
        }
        updated += 1
      }
      await client.query(dryRun ? 'ROLLBACK' : 'COMMIT')
      console.log(`[product-content] ${dryRun ? 'to correct' : 'corrected'}=${corrected}`)
      console.log(`[product-descriptions] ${dryRun ? 'missing' : 'updated'}=${updated}`)
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    }
  })
} finally {
  await pool.end()
}
