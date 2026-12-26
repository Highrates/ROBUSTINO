import { create } from 'zustand'
import { getProducts, getProduct, getProductBySlug, createProduct, updateProduct, deleteProduct, updateProductOrder } from '@utils/api'

// TTL для кэша в памяти (5 минут)
const CACHE_TTL = 5 * 60 * 1000

/**
 * Products store using Zustand
 */
const useProductsStore = create((set, get) => ({
  products: [],
  currentProduct: null,
  loading: false,
  error: null,
  lastFetched: null,
  listFetchAbortFlag: null,
  detailFetchAbortFlag: null,

  // Fetch all products с умным кэшированием и stale-while-revalidate
  fetchProducts: async (force = false) => {
    const state = get()
    
    if (state.listFetchAbortFlag) {
      state.listFetchAbortFlag.cancelled = true
    }
    
    // Проверяем свежесть кэша
    const hasData = state.products.length > 0
    const cacheAge = state.lastFetched ? Date.now() - state.lastFetched : Infinity
    const isCacheFresh = cacheAge < CACHE_TTL
    
    // Если кэш свежий и не форсируем обновление - возвращаем из кэша
    if (!force && hasData && isCacheFresh) {
      console.log(`[Products] Using cache (age: ${Math.round(cacheAge / 1000)}s)`)
      set({ error: null })
      return
    }
    
    // Stale-while-revalidate: показываем старые данные сразу, обновляем в фоне
    const showLoader = !hasData // Loader только если нет данных вообще
    
    const abortFlag = { cancelled: false }
    set({ loading: showLoader, error: null, listFetchAbortFlag: abortFlag })

    try {
      const products = await getProducts()
      
      if (abortFlag.cancelled) {
        return
      }

      set({ products, loading: false, lastFetched: Date.now(), listFetchAbortFlag: null })
      console.log('[Products] Data refreshed from server')
    } catch (error) {
      // Игнорируем ошибки отмененных запросов
      if (abortFlag.cancelled) {
        return
      }
      
      // Если есть старые данные - оставляем их, только логируем ошибку
      if (hasData) {
        console.warn('[Products] Failed to refresh, using stale data:', error.message)
        set({ loading: false, listFetchAbortFlag: null })
      } else {
        set({ error: error.message, loading: false, listFetchAbortFlag: null })
      }
    }
  },

  // Fetch single product by ID (options.forAdmin: true — для админки, разрешает черновики)
  fetchProduct: async (id, options = {}) => {
    const state = get()
    
    set({ currentProduct: null })
    
    if (state.detailFetchAbortFlag) {
      state.detailFetchAbortFlag.cancelled = true
    }

    const abortFlag = { cancelled: false }
    set({ loading: true, error: null, detailFetchAbortFlag: abortFlag })

    try {
      const product = await getProduct(id, options)
      
      if (abortFlag.cancelled) {
        return
      }

      set({ currentProduct: product, loading: false, detailFetchAbortFlag: null })
    } catch (error) {
      if (abortFlag.cancelled) {
        return
      }
      set({ 
        error: error.message || 'Продукт не найден', 
        loading: false, 
        detailFetchAbortFlag: null,
        currentProduct: null 
      })
    }
  },

  clearError: () => set({ error: null }),

  // Fetch single product by slug
  fetchProductBySlug: async (slug) => {
    const state = get()
    
    set({ currentProduct: null })
    
    if (state.detailFetchAbortFlag) {
      state.detailFetchAbortFlag.cancelled = true
    }

    const abortFlag = { cancelled: false }
    set({ loading: true, error: null, detailFetchAbortFlag: abortFlag })

    try {
      const product = await getProductBySlug(slug)
      
      // Проверяем, не был ли запрос отменен
      if (abortFlag.cancelled) {
        return
      }

      set({ currentProduct: product, loading: false, detailFetchAbortFlag: null })
    } catch (error) {
      if (abortFlag.cancelled) {
        return
      }
      set({ 
        error: error.message || 'Продукт не найден', 
        loading: false, 
        detailFetchAbortFlag: null,
        currentProduct: null 
      })
    }
  },

  // Add new product
  addProduct: async (productData) => {
    set({ loading: true, error: null })
    try {
      const newProduct = await createProduct(productData)
      set((state) => ({
        products: [newProduct, ...state.products],
        loading: false,
        lastFetched: Date.now(), // Обновляем timestamp кэша
      }))
      return newProduct
    } catch (error) {
      set({ error: error.message, loading: false })
      throw error
    }
  },

  // Update product
  editProduct: async (id, updates) => {
    set({ loading: true, error: null })
    try {
      const updatedProduct = await updateProduct(id, updates)
      set((state) => ({
        products: state.products.map((p) => (p.id === id ? updatedProduct : p)),
        loading: false,
        lastFetched: null, // Инвалидируем кэш - следующий fetch обновит данные
      }))
      return updatedProduct
    } catch (error) {
      set({ error: error.message, loading: false })
      throw error
    }
  },

  // Remove product
  removeProduct: async (id) => {
    set({ loading: true, error: null })
    try {
      await deleteProduct(id)
      set((state) => ({
        products: state.products.filter((p) => p.id !== id),
        loading: false,
        lastFetched: Date.now(), // Обновляем timestamp кэша
      }))
    } catch (error) {
      set({ error: error.message, loading: false })
      throw error
    }
  },

  // Clear current product
  clearCurrentProduct: () => set({ currentProduct: null }),

  // Optimistic update methods for better encapsulation
  setProductsOptimistic: (optimisticProducts) => {
    set({ products: optimisticProducts })
  },

  rollbackProducts: (previousProducts) => {
    set({ products: previousProducts })
  },

  // Update products order
  updateProductsOrder: async (orderedProducts) => {
    set({ loading: true, error: null })
    try {
      // Создаем массив обновлений для API
      const orderUpdates = orderedProducts.map((product, index) => ({
        id: product.id,
        display_order: index
      }))
      
      await updateProductOrder(orderUpdates)
      
      // Обновляем store с новым порядком
      set((state) => ({
        products: orderedProducts,
        loading: false,
        lastFetched: Date.now(), // Обновляем кэш
      }))
    } catch (error) {
      set({ error: error.message, loading: false })
      throw error
    }
  },
}))

export default useProductsStore

