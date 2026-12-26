import { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useParams, Link, useNavigate } from 'react-router-dom'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { useGLTF } from '@react-three/drei'
import Navbar from '@components/product/Navbar'
import ModelViewer from '@components/3d/ModelViewer'
import useProductsStore from '@store/productsStore'
import useUpholsteryStore from '@store/upholsteryStore'
import useProjectsStore from '@store/projectsStore'
import useArticlesStore from '@store/articlesStore'
import { getProductProjects } from '@utils/api'
import { getCatalogProducts, getNextCatalogProduct, getProductPath } from '@utils/catalogProducts'
import { trackObjectView, trackProductView } from '@/utils/yandexMetrika'
import SeoHead from '@components/common/SeoHead'
import Breadcrumbs from '@components/common/Breadcrumbs'
import { productSeo } from '@/utils/seo'
import { getProductDescription, hasProductDescription, plainText } from '@shared/productDescription.js'
import { ARCHI_W_ID, getProductHeading } from '@shared/productContent.js'
import Loader from '@components/common/Loader'
import NotFound from '@pages/NotFound'

// Register ScrollTrigger plugin
gsap.registerPlugin(ScrollTrigger)

const HAND_DRAWN_CIRCLE_PATH =
  'M24 11.5 C46 6.2, 74 8.4, 104 7.1 C136 5.7, 162 5.4, 178 11.8 C190.5 17.2, 194.2 25.4, 190.6 33.6 C186.4 42.2, 166 45.2, 136 43.8 C104 42.2, 68 46.1, 34 43.1 C15.2 41.4, 6.4 33.2, 8.1 23.4 C9.7 14.2, 17.4 8.6, 32 8.4 C39.5 8.2, 46.8 8.8, 53.5 10.1'

function HandDrawnCircle({ pathRef }) {
  return (
    <svg
      className="hand-drawn-circle"
      viewBox="0 0 200 48"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path ref={pathRef} d={HAND_DRAWN_CIRCLE_PATH} />
    </svg>
  )
}

function decodeRouteSlug(raw) {
  if (!raw) return raw
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

const Product = () => {
  const { slug: slugParam } = useParams()
  const slug = decodeRouteSlug(slugParam)
  const navigate = useNavigate()
  const { currentProduct, products, loading, error, fetchProductBySlug, fetchProducts } = useProductsStore()
  const { variants: upholsteryVariants, fetchVariants } = useUpholsteryStore()
  const { projects, fetchProjects } = useProjectsStore()
  const { articles, fetchArticles } = useArticlesStore()
  const [autoRotate, setAutoRotate] = useState(true)
  const [zoomLevel, setZoomLevel] = useState(0) // 0 = нормальный, 1 = приближенный, -1 = отдаленный
  const [modelScale, setModelScale] = useState(0.7) // Начальный scale для анимации (будет увеличиваться до 1)
  
  // Image viewer state
  const [isImageViewerOpen, setIsImageViewerOpen] = useState(false)
  const [currentImageIndex, setCurrentImageIndex] = useState(0)
  const [viewerImages, setViewerImages] = useState([])
  
  // Project modal state
  const [selectedProject, setSelectedProject] = useState(null)
  const [isProjectModalOpen, setIsProjectModalOpen] = useState(false)
  const [isProjectModalClosing, setIsProjectModalClosing] = useState(false)
  const projectModalCloseTimerRef = useRef(null)
  // Проекты, привязанные к продукту через product_projects (из админки «Реализованные объекты»)
  const [productProjects, setProductProjects] = useState([])
  const [isModelFormatMenuOpen, setIsModelFormatMenuOpen] = useState(false)
  const modelFormatMenuRef = useRef(null)
  const modelFormatMenuMobileRef = useRef(null)
  
  // Refs для анимаций
  const productSectionRef = useRef(null)
  const productContentTopRef = useRef(null)
  const modelContainerRef = useRef(null)
  const productInfoRefs = useRef([])
  const productContentBottomRef = useRef(null)
  const downloadsCircleRef = useRef(null)
  const downloadsCircleMobileRef = useRef(null)
  const downloadsMobileRef = useRef(null)
  
  // Refs для product-details-section
  const productDetailsSectionRef = useRef(null)
  const pdcLeftRef = useRef(null)
  const pdcRightRef = useRef(null)

  // Refs для синхронизации высот левого и правого product-content-mid
  const productContentMidLeftRef = useRef(null)
  const productContentMidRightRef = useRef(null)
  const [contentMidHeight, setContentMidHeight] = useState(224)

  // Refs для хранения анимаций и триггеров для правильной очистки
  const animationsRef = useRef([])
  const scrollTriggersRef = useRef([])
  const detailsAnimationsRef = useRef([])
  const detailsScrollTriggersRef = useRef([])
  const trackedProductIdRef = useRef(null)

  // Скроллим вверх при смене модели
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
    trackedProductIdRef.current = null
  }, [slug])

  // Загружаем все продукты для навигации по каталогу
  useEffect(() => {
    fetchProducts()
  }, [fetchProducts])

  // Загружаем варианты обивки (только если их нет или кэш устарел)
  useEffect(() => {
    // Загружаем только если вариантов нет или кэш устарел
    if (upholsteryVariants.length === 0) {
      fetchVariants()
    }
  }, [fetchVariants, upholsteryVariants.length])

  // Загружаем проекты для модального окна (список всех проектов)
  useEffect(() => {
    if (projects.length === 0) {
      fetchProjects()
    }
  }, [fetchProjects, projects.length])

  // Статьи для блока перелинковки на карточке товара
  useEffect(() => {
    fetchArticles().catch(() => {})
  }, [fetchArticles])

  // Загружаем проекты, привязанные к продукту через «Реализованные объекты» в админке
  useEffect(() => {
    if (!currentProduct?.id) {
      setProductProjects([])
      return
    }
    let cancelled = false
    getProductProjects(currentProduct.id)
      .then((projectsList) => {
        if (!cancelled) {
          setProductProjects(projectsList || [])
        }
      })
      .catch((err) => {
        if (!cancelled) {
          console.error('Ошибка загрузки проектов продукта:', err)
          setProductProjects([])
        }
      })
    return () => {
      cancelled = true
    }
  }, [currentProduct?.id])

  // Загружаем продукт при монтировании или изменении slug
  useEffect(() => {
    if (!slug) return

    // Сначала проверяем, есть ли продукт в уже загруженном списке по slug
    const productFromList = products.find(
      (p) => p.slug === slug && p.status === 'published'
    )

    if (!productFromList || currentProduct?.slug !== slug) {
      fetchProductBySlug(slug).catch(() => {
        // Ошибка уже обрабатывается в store
      })
    }
    // Убираем currentProduct?.slug из зависимостей, чтобы избежать бесконечного цикла
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, fetchProductBySlug])

  useEffect(() => {
    if (!currentProduct?.id || currentProduct.slug !== slug) return
    if (trackedProductIdRef.current === currentProduct.id) return
    trackedProductIdRef.current = currentProduct.id
    trackProductView(currentProduct)
  }, [currentProduct, slug])

  // Сбрасываем автоповорот при смене модели (при изменении slug)
  useEffect(() => {
    // Включаем автоповорот при переходе на новую модель
    setAutoRotate(true)
  }, [slug])

  // Проверяем настройки пользователя для уменьшенного движения
  const prefersReducedMotion = useMemo(() => {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  }, [])

  // Обводка PDF и 3D — рисуется как от руки
  useEffect(() => {
    if (!currentProduct) return
    const isMobile = window.matchMedia('(max-width: 767px)').matches
    const path = isMobile ? downloadsCircleMobileRef.current : downloadsCircleRef.current
    if (!path) return

    const length = path.getTotalLength()
    if (prefersReducedMotion) {
      gsap.set(path, { strokeDasharray: length, strokeDashoffset: 0 })
      return
    }

    gsap.set(path, { strokeDasharray: length, strokeDashoffset: length })
    const tween = gsap.to(path, {
      strokeDashoffset: 0,
      duration: 1.25,
      delay: isMobile ? 0.15 : 1.05,
      ease: 'power1.inOut',
      scrollTrigger: isMobile && downloadsMobileRef.current ? {
        trigger: downloadsMobileRef.current,
        start: 'top 90%',
        toggleActions: 'play none none none'
      } : undefined
    })

    return () => {
      tween.scrollTrigger?.kill()
      tween.kill()
    }
  }, [currentProduct, prefersReducedMotion])

  // Анимации появления страницы
  useEffect(() => {
    if (!currentProduct || !productSectionRef.current) return

    // Если пользователь предпочитает уменьшенное движение, пропускаем анимации
    if (prefersReducedMotion) {
      // Устанавливаем финальные значения без анимации
      const contentTop = productContentTopRef.current
      const modelContainer = modelContainerRef.current
      const productInfos = productInfoRefs.current
      const contentBottom = productContentBottomRef.current

      if (contentTop) {
        gsap.set(contentTop, { opacity: 1, y: 0 })
      }
      if (modelContainer) {
        gsap.set(modelContainer, { opacity: 1 })
      }
      if (productInfos && productInfos.length > 0) {
        gsap.set(productInfos, { opacity: 1, x: 0 })
      }
      if (contentBottom) {
        gsap.set(contentBottom, { opacity: 1, y: 0, xPercent: 0 })
      }
      setModelScale(1.1) // Устанавливаем финальный размер модели
      return
    }

    // Устанавливаем начальное состояние элементов
    const contentTop = productContentTopRef.current
    const modelContainer = modelContainerRef.current
    const productInfos = productInfoRefs.current
    const contentBottom = productContentBottomRef.current

    if (contentTop) {
      gsap.set(contentTop, {
        opacity: 0,
        y: 40
      })
    }

    if (modelContainer) {
      gsap.set(modelContainer, {
        opacity: 0
      })
    }

    if (productInfos && productInfos.length > 0) {
      gsap.set(productInfos, {
        opacity: 0,
        x: 40
      })
    }

    if (contentBottom) {
      gsap.set(contentBottom, {
        opacity: 0,
        y: 20,
        xPercent: 0
      })
    }

    // Небольшая задержка для обновления DOM
    const timeoutId = setTimeout(() => {
      ScrollTrigger.refresh()

      // Проверяем, видна ли секция сразу (для немедленного запуска анимации)
      const sectionRect = productSectionRef.current?.getBoundingClientRect()
      const isSectionVisible = sectionRect && sectionRect.top < window.innerHeight * 0.8

      // Анимация верхней части (заголовки и ссылки)
      if (contentTop) {
        // Добавляем will-change для оптимизации
        gsap.set(contentTop, { willChange: 'opacity, transform' })
        
        const anim = gsap.to(contentTop, {
          opacity: 1,
          y: 0,
          duration: 0.8,
          delay: 0.1,
          ease: 'power3.out',
          scrollTrigger: isSectionVisible ? undefined : {
            trigger: productSectionRef.current,
            start: 'top 80%',
            toggleActions: 'play none none none'
          },
          onComplete: () => {
            // Убираем will-change после анимации
            gsap.set(contentTop, { willChange: 'auto' })
          }
        })
        if (anim.scrollTrigger) {
          scrollTriggersRef.current.push(anim.scrollTrigger)
        }
        animationsRef.current.push(anim)
      }

      // Анимация 3D модели (увеличение и подкручивание)
      if (modelContainer) {
        // Добавляем will-change для оптимизации
        gsap.set(modelContainer, { willChange: 'opacity' })
        
        // Анимируем контейнер (opacity)
        const containerAnim = gsap.to(modelContainer, {
          opacity: 1,
          duration: 1.2,
          delay: 0.3,
          ease: 'power3.out',
          scrollTrigger: isSectionVisible ? undefined : {
            trigger: productSectionRef.current,
            start: 'top 80%',
            toggleActions: 'play none none none'
          },
          onComplete: () => {
            // Убираем will-change после анимации
            gsap.set(modelContainer, { willChange: 'auto' })
          }
        })
        if (containerAnim.scrollTrigger) {
          scrollTriggersRef.current.push(containerAnim.scrollTrigger)
        }
        animationsRef.current.push(containerAnim)

        // Анимируем только scale модели через состояние
        // Используем объект-прокси для анимации значений
        const modelAnimation = {
          scale: 0.7 // Начальный scale (будет увеличиваться до 1 - базовый размер)
        }

        const modelScaleAnim = gsap.to(modelAnimation, {
          scale: 1, // Конечный scale (базовый размер модели)
          duration: 1.2,
          delay: 0.3,
          ease: 'power3.out',
          onUpdate: function() {
            // Обновляем только scale
            setModelScale(modelAnimation.scale)
          },
          onComplete: function() {
            // Убеждаемся, что после анимации модель имеет правильный размер
            setModelScale(1)
          },
          scrollTrigger: isSectionVisible ? undefined : {
            trigger: productSectionRef.current,
            start: 'top 80%',
            toggleActions: 'play none none none'
          }
        })
        if (modelScaleAnim.scrollTrigger) {
          scrollTriggersRef.current.push(modelScaleAnim.scrollTrigger)
        }
        animationsRef.current.push(modelScaleAnim)
      }

      // Анимация информации о продукте (stagger)
      if (productInfos && productInfos.length > 0) {
        // Добавляем will-change для оптимизации
        gsap.set(productInfos, { willChange: 'opacity, transform' })
        
        const productInfosAnim = gsap.to(productInfos, {
          opacity: 1,
          x: 0,
          duration: 0.8,
          delay: 0.5,
          stagger: 0.1,
          ease: 'power2.out',
          scrollTrigger: isSectionVisible ? undefined : {
            trigger: productSectionRef.current,
            start: 'top 80%',
            toggleActions: 'play none none none'
          },
          onComplete: () => {
            // Убираем will-change после анимации
            gsap.set(productInfos, { willChange: 'auto' })
          }
        })
        if (productInfosAnim.scrollTrigger) {
          scrollTriggersRef.current.push(productInfosAnim.scrollTrigger)
        }
        animationsRef.current.push(productInfosAnim)
      }

      // Анимация нижней части (кнопки управления)
      if (contentBottom) {
        // Добавляем will-change для оптимизации
        gsap.set(contentBottom, { willChange: 'opacity, transform' })
        
        const contentBottomAnim = gsap.to(contentBottom, {
          opacity: 1,
          y: 0,
          xPercent: 0,
          duration: 0.8,
          delay: 0.7,
          ease: 'power3.out',
          scrollTrigger: isSectionVisible ? undefined : {
            trigger: productSectionRef.current,
            start: 'top 80%',
            toggleActions: 'play none none none'
          },
          onComplete: () => {
            // Убираем will-change после анимации
            gsap.set(contentBottom, { willChange: 'auto' })
          }
        })
        if (contentBottomAnim.scrollTrigger) {
          scrollTriggersRef.current.push(contentBottomAnim.scrollTrigger)
        }
        animationsRef.current.push(contentBottomAnim)
      }
    }, 150)

    return () => {
      clearTimeout(timeoutId)
      
      // Очистка всех анимаций
      animationsRef.current.forEach(anim => {
        if (anim && anim.kill) {
          anim.kill()
        }
      })
      animationsRef.current = []
      
      // Очистка всех ScrollTrigger
      scrollTriggersRef.current.forEach(trigger => {
        if (trigger && trigger.kill) {
          trigger.kill()
        }
      })
      scrollTriggersRef.current = []
      
      // Дополнительная очистка всех ScrollTrigger, связанных с этой секцией
      ScrollTrigger.getAll().forEach(trigger => {
        if (trigger.vars?.trigger === productSectionRef.current) {
          trigger.kill()
        }
      })
      
      // Убираем will-change при размонтировании
      const elements = [
        productContentTopRef.current,
        modelContainerRef.current,
        ...(productInfoRefs.current || []),
        productContentBottomRef.current
      ]
      elements.forEach(el => {
        if (el) gsap.set(el, { willChange: 'auto' })
      })
    }
  }, [currentProduct, prefersReducedMotion])

  // Анимации product-details-section
  useEffect(() => {
    if (!currentProduct || !productDetailsSectionRef.current) return

    const pdcLeft = pdcLeftRef.current
    const pdcRight = pdcRightRef.current

    if (prefersReducedMotion) {
      if (pdcLeft) gsap.set(pdcLeft, { opacity: 1, x: 0 })
      if (pdcRight) gsap.set(pdcRight, { opacity: 1, x: 0 })
      return
    }

    // Начальное состояние
    if (pdcLeft) {
      gsap.set(pdcLeft, { opacity: 0, x: -40 })
    }
    if (pdcRight) {
      gsap.set(pdcRight, { opacity: 0, x: 40 })
    }

    const timeoutId = setTimeout(() => {
      ScrollTrigger.refresh()

      const sectionRect = productDetailsSectionRef.current?.getBoundingClientRect()
      const isSectionVisible = sectionRect && sectionRect.top < window.innerHeight * 0.8

      if (pdcLeft) {
        gsap.set(pdcLeft, { willChange: 'opacity, transform' })
        const anim = gsap.to(pdcLeft, {
          opacity: 1,
          x: 0,
          duration: 0.8,
          delay: 0.1,
          ease: 'power3.out',
          scrollTrigger: isSectionVisible ? undefined : {
            trigger: productDetailsSectionRef.current,
            start: 'top 80%',
            toggleActions: 'play none none none'
          },
          onComplete: () => gsap.set(pdcLeft, { willChange: 'auto' })
        })
        if (anim.scrollTrigger) detailsScrollTriggersRef.current.push(anim.scrollTrigger)
        detailsAnimationsRef.current.push(anim)
      }

      if (pdcRight) {
        gsap.set(pdcRight, { willChange: 'opacity, transform' })
        const anim = gsap.to(pdcRight, {
          opacity: 1,
          x: 0,
          duration: 0.8,
          delay: 0.3,
          ease: 'power3.out',
          scrollTrigger: isSectionVisible ? undefined : {
            trigger: productDetailsSectionRef.current,
            start: 'top 80%',
            toggleActions: 'play none none none'
          },
          onComplete: () => gsap.set(pdcRight, { willChange: 'auto' })
        })
        if (anim.scrollTrigger) detailsScrollTriggersRef.current.push(anim.scrollTrigger)
        detailsAnimationsRef.current.push(anim)
      }
    }, 150)

    return () => {
      clearTimeout(timeoutId)
      detailsAnimationsRef.current.forEach(anim => anim?.kill?.())
      detailsAnimationsRef.current = []
      detailsScrollTriggersRef.current.forEach(trigger => trigger?.kill?.())
      detailsScrollTriggersRef.current = []
      ScrollTrigger.getAll().forEach(trigger => {
        if (trigger.vars?.trigger === productDetailsSectionRef.current) trigger.kill()
      })
      if (pdcLeft) gsap.set(pdcLeft, { willChange: 'auto' })
      if (pdcRight) gsap.set(pdcRight, { willChange: 'auto' })
    }
  }, [currentProduct, prefersReducedMotion])

  const catalogProducts = useMemo(() => getCatalogProducts(products), [products])

  const nextProduct = useMemo(
    () => getNextCatalogProduct(currentProduct, catalogProducts),
    [currentProduct, catalogProducts]
  )

  const nextProductPath = useMemo(() => getProductPath(nextProduct), [nextProduct])

  // Конфигурации модели — товары, у которых parent_product_id = текущий продукт (из админки)
  const modelConfigurations = useMemo(() => {
    if (!currentProduct?.id || !products?.length) return []
    return products
      .filter(p => p?.parent_product_id === currentProduct.id && p?.status === 'published')
      .sort((a, b) => {
        if (a.display_order != null && b.display_order != null) return a.display_order - b.display_order
        if (a.display_order != null) return -1
        if (b.display_order != null) return 1
        return 0
      })
  }, [currentProduct?.id, products])

  // Основная модель — родительский товар, если текущий продукт является конфигурацией
  const parentProduct = useMemo(() => {
    if (!currentProduct?.parent_product_id) return null
    return (
      products.find(
        (p) => p?.id === currentProduct.parent_product_id && p?.status === 'published'
      ) || null
    )
  }, [currentProduct?.parent_product_id, products])

  const sortByDisplayOrder = (a, b) => {
    if (a.display_order != null && b.display_order != null) return a.display_order - b.display_order
    if (a.display_order != null) return -1
    if (b.display_order != null) return 1
    return 0
  }

  // Список для блока «Конфигурации модели»: родитель + все конфигурации (включая текущую), как на странице дочернего товара
  const configProductsForBlock = useMemo(() => {
    if (!currentProduct?.id) return []
    const publishedChildren = (products || []).filter(
      (p) => p?.parent_product_id === currentProduct.id && p?.status === 'published'
    )

    if (parentProduct) {
      const siblings = (products || [])
        .filter((p) => p?.parent_product_id === parentProduct.id && p?.status === 'published')
        .sort(sortByDisplayOrder)
      const hasCurrent = siblings.some((p) => p.id === currentProduct.id)
      const withCurrent = hasCurrent ? siblings : [...siblings, currentProduct].sort(sortByDisplayOrder)
      return [parentProduct, ...withCurrent]
    }

    if (publishedChildren.length === 0 && modelConfigurations.length === 0) return []
    const children =
      modelConfigurations.length > 0 ? modelConfigurations : publishedChildren.sort(sortByDisplayOrder)
    return [currentProduct, ...children]
  }, [parentProduct, modelConfigurations, products, currentProduct])

  // Галерея: фото товара (со 2-го) + изображения из привязанных проектов
  const galleryImages = useMemo(() => {
    const productImgs = (currentProduct?.images || []).slice(1)
    const projectImgs = productProjects.flatMap((project) => project?.images || [])
    const seen = new Set()
    const result = []

    for (const url of [...productImgs, ...projectImgs]) {
      if (!url || seen.has(url)) continue
      seen.add(url)
      result.push(url)
    }

    return result
  }, [currentProduct?.images, productProjects])

  // Синхронизация высот левого и правого блоков product-content-mid (по максимальной высоте контента)
  useLayoutEffect(() => {
    const leftH = productContentMidLeftRef.current?.scrollHeight ?? 0
    const rightH = productContentMidRightRef.current?.scrollHeight ?? 0
    const maxH = Math.max(224, leftH, rightH)
    setContentMidHeight(maxH)
  }, [currentProduct, configProductsForBlock])

  // Закрытие меню форматов 3D модели по клику вне
  useEffect(() => {
    if (!isModelFormatMenuOpen) return
    const handleClickOutside = (e) => {
      const inDesktop = modelFormatMenuRef.current?.contains(e.target)
      const inMobile = modelFormatMenuMobileRef.current?.contains(e.target)
      if (!inDesktop && !inMobile) {
        setIsModelFormatMenuOpen(false)
      }
    }
    const handleEscape = (e) => {
      if (e.key === 'Escape') setIsModelFormatMenuOpen(false)
    }
    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('keydown', handleEscape)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleEscape)
    }
  }, [isModelFormatMenuOpen])

  // Сбрасываем меню форматов при смене модели
  useEffect(() => {
    setIsModelFormatMenuOpen(false)
  }, [slug])

  // Свежие статьи для SEO-перелинковки (категорий у статей пока нет — берём последние)
  const relatedArticles = useMemo(() => {
    return (articles || [])
      .filter((a) => a.status === 'published' && a.slug)
      .slice(0, 3)
  }, [articles])

  // productProjects загружаются через getProductProjects (таблица product_projects)

  // Открытие просмотра изображения
  const handleOpenImageViewer = (images, startIndex = 0) => {
    setViewerImages(images)
    setCurrentImageIndex(startIndex)
    setIsImageViewerOpen(true)
  }

  // Закрытие просмотра изображения
  const handleCloseImageViewer = () => {
    setIsImageViewerOpen(false)
    setViewerImages([])
    setCurrentImageIndex(0)
  }

  // Переход к следующему изображению
  const handleNextImage = () => {
    setCurrentImageIndex((prev) => (prev + 1) % viewerImages.length)
  }

  // Переход к предыдущему изображению
  const handlePrevImage = () => {
    setCurrentImageIndex((prev) => (prev - 1 + viewerImages.length) % viewerImages.length)
  }

  // Открытие модального окна проекта
  const handleOpenProjectModal = (project) => {
    trackObjectView(project)
    setSelectedProject(project)
    setIsProjectModalClosing(false)
    setIsProjectModalOpen(true)
  }

  // Закрытие модального окна проекта с анимацией
  const handleCloseProjectModal = () => {
    if (projectModalCloseTimerRef.current) {
      clearTimeout(projectModalCloseTimerRef.current)
    }
    
    setIsProjectModalClosing(true)
    projectModalCloseTimerRef.current = setTimeout(() => {
      setIsProjectModalOpen(false)
      setIsProjectModalClosing(false)
      setSelectedProject(null)
      projectModalCloseTimerRef.current = null
    }, 400) // Длительность анимации
  }

  // Предзагрузка следующей модели
  useEffect(() => {
    if (nextProduct?.model_url) {
      // Предзагружаем следующую модель только если она отличается от текущей
      const shouldPreload = !currentProduct?.model_url || 
                           nextProduct.model_url !== currentProduct.model_url
      
      if (shouldPreload) {
        // Предзагружаем следующую модель для быстрой загрузки при переходе
        // useGLTF.preload - метод для предзагрузки вне Canvas
        try {
          // Проверяем, что метод preload существует
          if (typeof useGLTF.preload === 'function') {
            useGLTF.preload(nextProduct.model_url)
          } else {
            console.warn('useGLTF.preload не доступен. Предзагрузка модели пропущена.')
          }
        } catch (error) {
          // Игнорируем ошибки предзагрузки (модель может быть недоступна)
          console.debug('Не удалось предзагрузить следующую модель:', error)
        }
      }
    }
  }, [nextProduct?.model_url, currentProduct?.model_url])
  
  const showroomUpholstery = useMemo(() => {
    const variantId = currentProduct?.showroom_upholstery_variant_id
    if (!variantId || !upholsteryVariants?.length) return null
    return upholsteryVariants.find((v) => v.id === variantId) || null
  }, [currentProduct?.showroom_upholstery_variant_id, upholsteryVariants])

  // Функции зума
  const handleZoomIn = () => {
    if (zoomLevel < 1) {
      setZoomLevel(zoomLevel + 1)
    }
  }

  const handleZoomOut = () => {
    if (zoomLevel > -1) {
      setZoomLevel(zoomLevel - 1)
    }
  }

  // Показываем загрузку только если загружаем первый раз
  if (loading && !currentProduct && !error) {
    return (
      <div className="product-page relative bg-main-bg">
        <SeoHead title="Загрузка — ROBUSTINO" description="Каталог кресел ROBUSTINO" path={`/product/${slug || ''}`} />
        <Navbar />
        <div className="padding-global product-page-content-pad">
          <Loader />
        </div>
      </div>
    )
  }

  // Показываем ошибку только если есть ошибка или продукт не найден после загрузки
  if ((error || (!currentProduct && !loading)) && slug) {
    if (!error || error === 'Продукт не найден' || /не опубликован/.test(error)) {
      return <NotFound />
    }
    return (
      <div className="product-page relative bg-main-bg">
        <SeoHead title="Продукт не найден — ROBUSTINO" description="Каталог кресел ROBUSTINO" path="/products" noindex />
        <Navbar />
        <div className="padding-global product-page-content-pad">
          <p className="text-red-500">
            Ошибка загрузки продукта: {error || 'Продукт не найден'}
            {slug && ` (slug: ${slug})`}
          </p>
          <Link to="/products" className="text-blue-600 hover:text-blue-800 mt-4 inline-block">
            Вернуться в каталог
          </Link>
        </div>
      </div>
    )
  }

  const parentSlug =
    currentProduct?.parent_slug ||
    products.find((p) => p.id === currentProduct?.parent_product_id)?.slug
  const seo = productSeo(currentProduct, { parentSlug })

  const breadcrumbItems = (seo.breadcrumbs || []).map((c) => ({
    name: c.name,
    to: c.to,
  }))

  return (
    <div className="product-page relative bg-main-bg">
      <SeoHead {...seo} />
      <Navbar />
      
      {/* Product Section - Fullscreen 3D Scene */}
      <section ref={productSectionRef} className="product-section relative">
        <div className="padding-global">
          <div className="container-large product-section-inner relative">
            {breadcrumbItems.length >= 2 && (
              <Breadcrumbs
                items={breadcrumbItems}
                className="product-breadcrumbs"
              />
            )}
            
            {/* 3D Model Container - Fullscreen */}
            <div 
              ref={modelContainerRef} 
              className="product-3d-scene absolute inset-0"
            >
              {currentProduct?.model_url ? (
                <ModelViewer 
                  modelPath={currentProduct.model_url}
                  enableControls={true}
                  autoRotate={autoRotate}
                  onUserInteraction={() => setAutoRotate(false)}
                  onAutoRotateEnd={() => setAutoRotate(false)}
                  zoomLevel={zoomLevel}
                  cameraPosition={[0, 0.5, 3]}
                  modelRotation={[0, -0.15, 0]}
                  scale={modelScale}
                />
              ) : (
                <div className="text-second-text text-sm flex items-center justify-center h-full" role="status" aria-live="polite">
                  3D модель не загружена
                </div>
              )}
            </div>
            
            {/* Product Content Top - Absolute Overlay */}
            <div 
              ref={productContentTopRef} 
              className="product-content-top absolute inline-flex justify-between items-start"
            >
              <div className="product-content-nav">
                {/* Следующая модель */}
                {nextProductPath ? (
                <Link
                    to={nextProductPath}
                  className="product-nav-link text-[14px] uppercase text-main-text hover:text-second-text transition-colors"
                  aria-label={`Следующая модель: ${nextProduct?.name || ''}`}
                  onClick={(e) => {
                    // Belt-and-suspenders: ensure navigation even if Link hit-testing flakes
                    e.preventDefault()
                    navigate(nextProductPath)
                  }}
                >
                  <span className="product-nav-link-full">Следующая модель</span>
                  <span className="product-nav-link-short">Далее</span>
                </Link>
                ) : (
                  <div className="product-nav-link product-nav-link--disabled text-[14px] uppercase text-second-text">
                    <span className="product-nav-link-full">Следующая модель</span>
                    <span className="product-nav-link-short">Далее</span>
                  </div>
                )}
              </div>

              {/* Product Titles — порядок как на Home и Products: сначала название, затем тип */}
              <div className="product-titles inline-flex flex-col justify-start items-center gap-0.5">
                {/* Product Name (основной заголовок) */}
                <h1 className="product-page-title text-[24px] text-main-text uppercase">
                  {currentProduct?.id === ARCHI_W_ID ? (
                    <>
                      {currentProduct.name}{' '}
                      <span className="product-page-purpose">Кресло для конференц-залов</span>
                    </>
                  ) : (
                    getProductHeading(currentProduct)
                  )}
                </h1>

                {/* Subtitle (тип) */}
                {currentProduct?.type && (
                <p className="product-page-subtitle text-[14px] text-second-text uppercase">
                    {currentProduct.type}
                </p>
                )}

                <div
                  className="product-materials-wrap inline-flex justify-start items-center gap-2.5 cursor-pointer hover:opacity-80 transition-opacity"
                  onClick={() => navigate('/upholstery')}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      navigate('/upholstery')
                    }
                  }}
                  aria-label="Перейти к вариантам обивки кресел"
                >
                  <div className="materials w-7 h-7 relative">
                    <div className="w-7 h-7 left-0 top-0 absolute rounded-full border-[0.50px] border-black/25" />
                    <div
                      className="w-6 h-6 left-[2px] top-[2px] absolute rounded-full backdrop-blur-[2px] bg-cover bg-center"
                      style={{
                        backgroundImage: `url(${showroomUpholstery?.image_url || '/materials/material1.jpg'})`,
                      }}
                    />
                  </div>
                  <div className="count-materials inline-flex justify-start items-center gap-1.5">
                    <span className="text-main-text" style={{ fontSize: '15px', fontWeight: 450 }}>
                      / {upholsteryVariants?.length || 0}
                    </span>
                    <span className="text-main-text" style={{ fontSize: '15px' }} aria-hidden="true">
                      →
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Product Content Mid - Absolute Overlay Left: конфигурации / основная модель (первое изображение, клик → страница товара) */}
            {configProductsForBlock.length > 0 && (
              <div
                ref={productContentMidLeftRef}
                className="product-content-mid product-content-mid-left absolute inline-flex flex-col justify-start items-start gap-4"
                style={{
                  minHeight: 224,
                  height: contentMidHeight
                }}
              >
                <p className="text-[14px] text-second-text uppercase" style={{ fontWeight: 450 }}>
                  Конфигурации модели
                </p>
                <div className="product-config-grid grid grid-cols-2 gap-2">
                  {configProductsForBlock.map((product) => {
                    const firstImage = product?.images?.[0]
                    const href = getProductPath(product) || `/product/${product.slug || product.id}`
                    return (
                      <Link
                        key={product.id}
                        to={href}
                        className="product-config-thumb block rounded overflow-hidden focus:outline-none focus:ring-2 focus:ring-offset-1 focus:ring-second-text hover:outline hover:outline-[0.5px] hover:outline-black/[0.16]"
                        aria-label={`Перейти к товару: ${product.name}`}
                      >
                        {firstImage ? (
                          <img
                            src={firstImage}
                            alt={product.name || 'Конфигурация кресла'}
                            className="product-config-thumb-img object-cover"
                            onError={(e) => {
                              e.target.style.display = 'none'
                            }}
                          />
                        ) : (
                          <div className="product-config-thumb-img bg-gray-200 flex items-center justify-center text-second-text text-xs">
                            Нет фото
                          </div>
                        )}
                      </Link>
                    )
                  })}
                </div>
              </div>
            )}

            {/* Product Content Mid - Absolute Overlay Right */}
            <div 
              ref={productContentMidRightRef}
              className="product-content-mid product-content-mid-right absolute inline-flex flex-col justify-start items-start gap-4"
              style={{
                minHeight: 224,
                height: contentMidHeight
              }}
            >
                  {/* Product Info 1 */}
                  <div ref={el => productInfoRefs.current[0] = el} className="product-info self-stretch inline-flex flex-col justify-start items-start gap-0.5">
                    <p className="text-[14px] text-second-text uppercase" style={{ fontWeight: 450 }}>
                      Срок поставки
                    </p>
                    <p className="text-[14px] text-main-text uppercase" style={{ fontWeight: 450 }}>
                      {currentProduct?.delivery_time || 'не указано'}
                    </p>
                  </div>

                  {/* Product Info 2 */}
                  <div ref={el => productInfoRefs.current[1] = el} className="product-info self-stretch inline-flex flex-col justify-start items-start gap-0.5">
                    <p className="text-[14px] text-second-text uppercase" style={{ fontWeight: 450 }}>
                      Объем товара в упаковке
                    </p>
                    <p className="text-[14px] text-main-text uppercase" style={{ fontWeight: 450 }}>
                      {currentProduct?.volume_m3 ? `${currentProduct.volume_m3} м³` : 'не указано'}
                    </p>
                  </div>

                  {/* Product Info 3 */}
                  <div ref={el => productInfoRefs.current[2] = el} className="product-info self-stretch inline-flex flex-col justify-start items-start gap-0.5">
                    <p className="text-[14px] text-second-text uppercase" style={{ fontWeight: 450 }}>
                      Вес
                    </p>
                    <p className="text-[14px] text-main-text uppercase" style={{ fontWeight: 450 }}>
                      {currentProduct?.weight_kg ? `${currentProduct.weight_kg} кг` : 'не указано'}
                    </p>
                  </div>

                  {/* Product Info 4 */}
                  <div ref={el => productInfoRefs.current[3] = el} className="product-info self-stretch inline-flex flex-col justify-start items-start gap-0.5">
                    <p className="text-[14px] text-second-text uppercase" style={{ fontWeight: 450 }}>
                      Наличие
                    </p>
                    <p className="text-[14px] text-main-text uppercase" style={{ fontWeight: 450 }}>
                      {currentProduct?.in_stock || 'не указано'}
                    </p>
                  </div>

                  <div ref={downloadsMobileRef} className="product-downloads-mobile">
                    <a
                      href={currentProduct?.document_url || '#'}
                      target={currentProduct?.document_url ? '_blank' : undefined}
                      rel={currentProduct?.document_url ? 'noopener noreferrer' : undefined}
                      className={`product-hero-download${currentProduct?.document_url ? '' : ' product-hero-download--disabled'}`}
                      aria-disabled={!currentProduct?.document_url}
                      onClick={(e) => {
                        if (!currentProduct?.document_url) e.preventDefault()
                      }}
                    >
                      <img src="/icons/doc.svg" alt="" width={18} height={18} />
                      <span>PDF</span>
                    </a>

                    {(() => {
                      const hasGlb = Boolean(currentProduct?.model_url)
                      const hasMax = Boolean(currentProduct?.model_max_url)
                      const hasAnyModel = hasGlb || hasMax
                      return (
                        <div
                          ref={modelFormatMenuMobileRef}
                          className={`product-model-download product-hero-download-wrap${hasAnyModel ? '' : ' product-model-download--disabled'}${isModelFormatMenuOpen ? ' is-open' : ''}`}
                        >
                          <button
                            type="button"
                            className="product-hero-download product-model-download-trigger"
                            disabled={!hasAnyModel}
                            aria-expanded={isModelFormatMenuOpen}
                            aria-haspopup="menu"
                            onClick={() => hasAnyModel && setIsModelFormatMenuOpen((open) => !open)}
                          >
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
                              <path d="M12 3L20 7.5V16.5L12 21L4 16.5V7.5L12 3Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"/>
                              <path d="M12 12L20 7.5M12 12V21M12 12L4 7.5" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"/>
                            </svg>
                            <span>3D</span>
                          </button>
                          {isModelFormatMenuOpen && hasAnyModel && (
                            <div className="product-model-download-menu product-hero-download-menu" role="menu">
                              {hasGlb && (
                                <a
                                  href={currentProduct.model_url}
                                  download
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="product-model-download-option"
                                  role="menuitem"
                                  onClick={() => setIsModelFormatMenuOpen(false)}
                                >
                                  GLB
                                </a>
                              )}
                              {hasMax && (
                                <a
                                  href={currentProduct.model_max_url}
                                  download
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="product-model-download-option"
                                  role="menuitem"
                                  onClick={() => setIsModelFormatMenuOpen(false)}
                                >
                                  MAX
                                </a>
                              )}
                            </div>
                          )}
                        </div>
                      )
                    })()}
                    <HandDrawnCircle pathRef={downloadsCircleMobileRef} />
                  </div>
            </div>

            {/* Product Content Bottom - Absolute Overlay */}
            <div 
              ref={productContentBottomRef} 
              className="product-content-bottom absolute p-2.5 inline-flex justify-center items-center gap-2.5"
            >
                     <div className="product-content-downloads">
                       <a
                         href={currentProduct?.document_url || '#'}
                         target={currentProduct?.document_url ? '_blank' : undefined}
                         rel={currentProduct?.document_url ? 'noopener noreferrer' : undefined}
                         className={`product-hero-download${currentProduct?.document_url ? '' : ' product-hero-download--disabled'}`}
                         aria-disabled={!currentProduct?.document_url}
                         onClick={(e) => {
                           if (!currentProduct?.document_url) e.preventDefault()
                         }}
                       >
                         <img src="/icons/doc.svg" alt="" width={18} height={18} />
                         <span>PDF</span>
                       </a>

                       {(() => {
                         const hasGlb = Boolean(currentProduct?.model_url)
                         const hasMax = Boolean(currentProduct?.model_max_url)
                         const hasAnyModel = hasGlb || hasMax
                         return (
                           <div
                             ref={modelFormatMenuRef}
                             className={`product-model-download product-hero-download-wrap${hasAnyModel ? '' : ' product-model-download--disabled'}${isModelFormatMenuOpen ? ' is-open' : ''}`}
                           >
                             <button
                               type="button"
                               className="product-hero-download product-model-download-trigger"
                               disabled={!hasAnyModel}
                               aria-expanded={isModelFormatMenuOpen}
                               aria-haspopup="menu"
                               onClick={() => hasAnyModel && setIsModelFormatMenuOpen((open) => !open)}
                             >
                               <svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
                                 <path d="M12 3L20 7.5V16.5L12 21L4 16.5V7.5L12 3Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"/>
                                 <path d="M12 12L20 7.5M12 12V21M12 12L4 7.5" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"/>
                               </svg>
                               <span>3D</span>
                             </button>
                             {isModelFormatMenuOpen && hasAnyModel && (
                               <div className="product-model-download-menu product-hero-download-menu" role="menu">
                                 {hasGlb && (
                                   <a
                                     href={currentProduct.model_url}
                                     download
                                     target="_blank"
                                     rel="noopener noreferrer"
                                     className="product-model-download-option"
                                     role="menuitem"
                                     onClick={() => setIsModelFormatMenuOpen(false)}
                                   >
                                     GLB
                                   </a>
                                 )}
                                 {hasMax && (
                                   <a
                                     href={currentProduct.model_max_url}
                                     download
                                     target="_blank"
                                     rel="noopener noreferrer"
                                     className="product-model-download-option"
                                     role="menuitem"
                                     onClick={() => setIsModelFormatMenuOpen(false)}
                                   >
                                     MAX
                                   </a>
                                 )}
                               </div>
                             )}
                           </div>
                         )
                       })()}
                       <HandDrawnCircle pathRef={downloadsCircleRef} />
                     </div>
                     <div className="inline-flex justify-start items-center gap-4">
                       {/* 3D Rotate Icon */}
                       <button
                         type="button"
                         className={`w-6 h-6 flex items-center justify-center cursor-pointer transition-opacity ${autoRotate ? 'opacity-100' : 'opacity-50'}`}
                         onClick={() => setAutoRotate(!autoRotate)}
                         aria-label={autoRotate ? 'Остановить автоповорот модели' : 'Включить автоповорот модели'}
                         aria-pressed={autoRotate}
                       >
                         <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className="w-6 h-6">
                           <path d="M15 14.8016C14.0969 14.9216 13.1003 15 12 15C7.02768 15 3 13.2099 3 11C3 8.79008 7.02768 7 12 7C16.9723 7 21 8.79008 21 11C21 11.8212 20.4394 12.5871 19.4844 13.2238" stroke="black" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                           <path d="M16.1562 14.802L13.0354 17.9061" stroke="black" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                           <path d="M16.1562 14.802L12.9714 12.1066" stroke="black" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                         </svg>
                       </button>

                       {/* Divider */}
                       <div className="w-0 h-4 origin-top-left rotate-[0deg] outline outline-1 outline-offset-[-0.50px] outline-black/25" aria-hidden="true"></div>

                       {/* Zoom + Icon */}
                       <button
                         type="button"
                         className={`w-[22px] h-[22px] flex items-center justify-center cursor-pointer transition-opacity ${zoomLevel >= 1 ? 'opacity-50 cursor-not-allowed' : ''}`}
                         onClick={handleZoomIn}
                         disabled={zoomLevel >= 1}
                         aria-label="Увеличить масштаб модели"
                       >
                         <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className="w-[22px] h-[22px]">
                           <path d="M9.19995 11.7H14.2" stroke="#666666" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                           <path d="M11.7 14.2V9.19995" stroke="#666666" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                           <path d="M11.5 21C16.7467 21 21 16.7467 21 11.5C21 6.25329 16.7467 2 11.5 2C6.25329 2 2 6.25329 2 11.5C2 16.7467 6.25329 21 11.5 21Z" stroke="#666666" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                           <path d="M22 22L20 20" stroke="#666666" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                         </svg>
                       </button>

                       {/* Zoom - Icon */}
                       <button
                         type="button"
                         className={`w-[22px] h-[22px] flex items-center justify-center cursor-pointer transition-opacity ${zoomLevel <= -1 ? 'opacity-50 cursor-not-allowed' : ''}`}
                         onClick={handleZoomOut}
                         disabled={zoomLevel <= -1}
                         aria-label="Уменьшить масштаб модели"
                       >
                         <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className="w-[22px] h-[22px]">
                           <path d="M9 11.7H14" stroke="#666666" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                           <path d="M11.5 21C16.7467 21 21 16.7467 21 11.5C21 6.25329 16.7467 2 11.5 2C6.25329 2 2 6.25329 2 11.5C2 16.7467 6.25329 21 11.5 21Z" stroke="#666666" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                           <path d="M22 22L20 20" stroke="#666666" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                         </svg>
                       </button>
                     </div>
            </div>

          </div>
        </div>
      </section>

      {/* Product Details Section */}
      <section ref={productDetailsSectionRef} className="product-details-section relative" style={{ backgroundColor: '#3d3d3d' }}>
        <div className="padding-global">
          <div className="container-large">
            <div className="product-details-content">
              {/* Описание — на мобилке первым, на десктопе справа */}
              <div ref={pdcRightRef} className="product-details-description">
                {hasProductDescription(currentProduct) ? (
                  <div 
                    className="project-modal-description"
                    dangerouslySetInnerHTML={{ __html: currentProduct.description }}
                  />
                ) : currentProduct ? (
                  <div className="project-modal-description">
                    {plainText(getProductDescription(currentProduct))}
                  </div>
                ) : null}
              </div>

              {/* Боковая колонка: проекты, фото, ссылки */}
              <div ref={pdcLeftRef} className="pdc-aside">
                {/* Реализованные объекты: привязанные + всегда ссылка на /projects */}
                <div className="project-modal-info-item product-details-projects">
                  <p className="project-modal-info-label">
                    {productProjects.length > 0
                      ? 'Реализованные объекты с этой моделью'
                      : 'Реализованные объекты'}
                  </p>
                  {productProjects.length > 0 && (
                    <div className="product-details-projects-list">
                      {productProjects.slice(0, 7).map((project) => (
                        <button
                          key={project.id}
                          type="button"
                          onClick={() => handleOpenProjectModal(project)}
                          className="project-modal-info-value project-modal-link"
                        >
                          {project.name}
                        </button>
                      ))}
                      {productProjects.length > 7 && (
                        <Link
                          to="/projects"
                          className="project-modal-info-value project-modal-link"
                        >
                          +{productProjects.length - 7}
                        </Link>
                      )}
                    </div>
                  )}
                  <Link to="/projects" className="product-details-related-link">
                    <span>Все реализованные объекты</span>
                    <img src="/send.svg" alt="" className="send-icon" />
                  </Link>
                </div>

                {/* Галерея: фото товара + изображения из привязанных проектов */}
                {galleryImages.length > 0 && (
                  <div className="project-imgs-wrapper product-details-gallery">
                    {galleryImages.slice(0, 6).map((image, index) => {
                      const isLastVisible = index === 5 && galleryImages.length > 6
                      const remainingCount = galleryImages.length - 6
                      
                      return (
                        <div
                          key={`${image}-${index}`}
                          className="project-modal-image-container"
                          onClick={() => handleOpenImageViewer(galleryImages, index)}
                        >
                          <img
                            src={image}
                            alt={`${currentProduct?.name || 'Товар'} - изображение ${index + 1}`}
                            className="project-modal-image"
                            onError={(e) => {
                              e.target.style.display = 'none'
                            }}
                          />
                          {isLastVisible && (
                            <div className="project-modal-image-overlay">
                              <span className="project-modal-image-count">+{remainingCount}</span>
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}

                {/* Статьи и материалы */}
                {relatedArticles.length > 0 && (
                  <div className="project-modal-info-item product-details-articles">
                    <p className="project-modal-info-label">Статьи и материалы</p>
                    <div className="product-details-articles-list">
                      {relatedArticles.map((article) => (
                        <Link
                          key={article.id}
                          to={`/article/${article.slug}`}
                          className="product-details-article-link"
                        >
                          {article.title}
                        </Link>
                      ))}
                    </div>
                    <Link to="/articles" className="product-details-related-link">
                      <span>Все статьи</span>
                      <img src="/send.svg" alt="" className="send-icon" />
                    </Link>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Просмотр изображений в полноэкранном режиме */}
      {isImageViewerOpen && createPortal(
        <div className="image-viewer-overlay" onClick={handleCloseImageViewer}>
          <button
            className="image-viewer-close"
            onClick={handleCloseImageViewer}
            aria-label="Закрыть"
          >
            <div className="image-viewer-close-icon">
              <span></span>
              <span></span>
            </div>
          </button>
          <div className="image-viewer-content" onClick={(e) => e.stopPropagation()}>
            {viewerImages.length > 1 && (
              <>
                <button
                  className="image-viewer-nav image-viewer-prev"
                  onClick={handlePrevImage}
                  aria-label="Предыдущее изображение"
                >
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                    <path d="M15 18L9 12L15 6" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                  </svg>
                </button>
                <button
                  className="image-viewer-nav image-viewer-next"
                  onClick={handleNextImage}
                  aria-label="Следующее изображение"
                >
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                    <path d="M9 18L15 12L9 6" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                  </svg>
                </button>
              </>
            )}
            <img
              src={viewerImages[currentImageIndex]}
              alt={`Изображение ${currentImageIndex + 1} из ${viewerImages.length}`}
              className="image-viewer-img"
            />
            {viewerImages.length > 1 && (
              <div className="image-viewer-counter">
                {currentImageIndex + 1} / {viewerImages.length}
              </div>
            )}
          </div>
        </div>,
        document.body
      )}

      {/* Модальное окно проекта */}
      {(isProjectModalOpen || isProjectModalClosing) && createPortal(
        <div 
          className={`project-modal-overlay ${isProjectModalClosing ? 'closing' : ''}`}
          onClick={handleCloseProjectModal}
        >
          <div 
            className={`project-modal ${isProjectModalClosing ? 'closing' : ''}`}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              className="project-modal-close"
              onClick={handleCloseProjectModal}
              aria-label="Закрыть"
            >
              <div className="project-modal-close-icon">
                <span></span>
                <span></span>
              </div>
            </button>
            <div className="padding-global">
              <div className="container-large">
                <div className="project-modal-content">
                  {selectedProject && (
                    <>
                      <div className="project-modal-left">
                        {/* Название проекта */}
                        <h2 className="project-modal-title">{selectedProject.name}</h2>
                        
                        {/* Информация о проекте */}
                        <div className="project-modal-info">
                          {/* Кресло */}
                          <div className="project-modal-info-item">
                            <p className="project-modal-info-label">Кресло</p>
                            {currentProduct ? (
                              <p className="project-modal-info-value project-modal-info-value-white">
                                {currentProduct.name}
                              </p>
                            ) : (
                              <p className="project-modal-info-value">не указано</p>
                            )}
                          </div>
                          
                          {/* Количество мест */}
                          <div className="project-modal-info-item">
                            <p className="project-modal-info-label">Количество мест</p>
                            <p className="project-modal-info-value project-modal-info-value-white">
                              {selectedProject.seats_count || 'не указано'}
                            </p>
                          </div>
                          
                          {/* Вариант обивки */}
                          <div className="project-modal-info-item">
                            <p className="project-modal-info-label">Вариант обивки</p>
                            <p className="project-modal-info-value project-modal-info-value-white">
                              {selectedProject.upholstery_variant || 'не указано'}
                            </p>
                          </div>
                        </div>
                        
                        {/* Изображения проекта */}
                        {selectedProject.images && selectedProject.images.length > 0 && (
                          <div className="project-imgs-wrapper">
                            {selectedProject.images.slice(0, 3).map((image, index) => {
                              const isLastVisible = index === 2 && selectedProject.images.length > 3
                              const remainingCount = selectedProject.images.length - 3
                              
                              return (
                                <div
                                  key={index}
                                  className="project-modal-image-container"
                                  onClick={() => handleOpenImageViewer(selectedProject.images, index)}
                                >
                                  <img
                                    src={image}
                                    alt={`${selectedProject.name} - изображение ${index + 1}`}
                                    className="project-modal-image"
                                    onError={(e) => {
                                      e.target.style.display = 'none'
                                    }}
                                  />
                                  {isLastVisible && (
                                    <div className="project-modal-image-overlay">
                                      <span className="project-modal-image-count">+{remainingCount}</span>
                                    </div>
                                  )}
                                </div>
                              )
                            })}
                          </div>
                        )}
                      </div>
                      
                      <div className="project-modal-right">
                        {selectedProject.description && (
                          <div 
                            className="project-modal-description"
                            dangerouslySetInnerHTML={{ __html: selectedProject.description }}
                          />
                        )}
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  )
}

export default Product

