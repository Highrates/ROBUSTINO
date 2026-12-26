import { OG_IMAGES } from './ogImages.js'

export const DEFAULT_PREVIEW_SOURCE = '/hero-Archi.png'

export function firstProductImage(product) {
  return Array.isArray(product?.images)
    ? product.images.find((image) => typeof image === 'string' && image.trim()) || null
    : null
}

export function previewImage(source) {
  const value = typeof source === 'string' && source.trim() ? source.trim() : DEFAULT_PREVIEW_SOURCE
  try {
    const url = new URL(value, 'https://robustino.ru')
    if (url.hostname === 'robustino.ru' || url.hostname === 'www.robustino.ru') {
      const key = decodeURIComponent(url.pathname)
      if (Object.prototype.hasOwnProperty.call(OG_IMAGES, key)) return OG_IMAGES[key]
    }
  } catch {
    // Keep the original value if it cannot be parsed.
  }
  return value
}

export function isGeneratedPreview(image) {
  if (typeof image !== 'string') return false
  try {
    return /^\/og\/[a-f0-9]+\.jpg$/.test(new URL(image, 'https://robustino.ru').pathname)
  } catch {
    return false
  }
}
