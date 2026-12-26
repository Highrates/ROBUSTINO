import { useEffect } from 'react'
import usePresentationStore from '@store/presentationStore'

const Footer = () => {
  const { presentation, fetchPresentation } = usePresentationStore()

  useEffect(() => {
    fetchPresentation()
  }, [fetchPresentation])

  return (
    <footer>
      <div className="padding-global">
        <div className="container-large">
          <div className="footer-wrap">
            {presentation && presentation.document_url && (
              <a
                href={presentation.document_url}
                target="_blank"
                rel="noopener noreferrer"
                className="footer-link"
              >
                <span className="footer-link-bracket">[ </span>
                <span className="footer-link-text">Презентация PDF</span>
                <span className="footer-link-bracket"> ]</span>
              </a>
            )}

            <div className="footer-company">
              <span className="footer-brand">
                ROBUSTINO — бренд фабрики{' '}
                <a href="https://ratco.ru/">РАТКО</a>
              </span>
              <a className="footer-brand footer-contact" href="mailto:info@ratco.ru">
                info@ratco.ru
              </a>
            </div>
          </div>
        </div>
      </div>
    </footer>
  )
}

export default Footer
