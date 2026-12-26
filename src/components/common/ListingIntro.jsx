import { LISTING_CONTENT } from '@shared/listingContent.js'

export default function ListingIntro({ path }) {
  return <p className="listing-intro">{LISTING_CONTENT[path].intro}</p>
}
