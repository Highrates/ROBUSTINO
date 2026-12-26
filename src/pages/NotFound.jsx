import { Link, useLocation } from 'react-router-dom'
import Navbar from '@components/product/Navbar'
import Footer from '@components/common/Footer'
import SeoHead from '@components/common/SeoHead'

export default function NotFound() {
  const location = useLocation()
  return (
    <div className="relative bg-main-bg">
      <SeoHead
        title="Страница не найдена — ROBUSTINO"
        description="Такой страницы нет или она была удалена."
        path={location.pathname}
        noindex
      />
      <Navbar />
      <main className="padding-global" style={{ minHeight: '60vh', paddingTop: 'calc(var(--navbar-height) + 3.5rem)' }}>
        <div className="container-large">
          <h1 className="text-[24px] text-main-text uppercase mb-4">Страница не найдена</h1>
          <p className="text-second-text mb-6">Такой страницы нет или она была удалена.</p>
          <nav aria-label="Навигация" className="flex flex-wrap gap-6">
            <Link to="/" className="text-main-text hover:text-second-text">Главная</Link>
            <Link to="/products" className="text-main-text hover:text-second-text">Каталог</Link>
            <Link to="/projects" className="text-main-text hover:text-second-text">Реализованные объекты</Link>
            <Link to="/articles" className="text-main-text hover:text-second-text">Статьи</Link>
          </nav>
        </div>
      </main>
      <Footer />
    </div>
  )
}
