export function plainText(value) {
  return String(value || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function meaningful(value) {
  const text = plainText(value)
  if (!text || /^(описание|нет описания|description)[.!]?$/i.test(text)) return ''
  return String(value).trim()
}

/** Use existing product content, or a factual description when it is empty. */
export function getProductDescription(product) {
  if (!product) return ''
  for (const value of [
    product.description,
    product.full_description,
    product.card_excerpt,
    product.seo_description,
  ]) {
    const text = meaningful(value)
    if (text) return text
  }
  if (product.id === 'b4c9cb5f-4186-41b0-83dc-dd580cffa66b') {
    return 'Кресло New от ROBUSTINO с поднятым сиденьем. Серия New предназначена для актовых залов и других общественных пространств.'
  }
  const name = plainText(product.name) || 'ROBUSTINO'
  const type = plainText(product.type)
  return type
    ? `Модель ${name} из каталога ROBUSTINO. Тип: ${type}.`
    : `Модель ${name} из каталога ROBUSTINO.`
}

export function hasProductDescription(product) {
  return Boolean(meaningful(product?.description))
}

export function entityPath(kind, entity) {
  const key = entity?.slug || entity?.id
  return key ? `/${kind}/${encodeURIComponent(key)}` : null
}
