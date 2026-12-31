// Shared private Media route association. The catalogue remains read-only.
export const BOOK_CATALOGUE_ASSET_ID = '0e1d6348-cf2a-48b9-b615-3bf44e45d85c'
export const BOOK_ROUTE_LINK = { siteId: 'ashterism-walks', objectType: 'book-walk-route', objectId: BOOK_CATALOGUE_ASSET_ID }
export const bookRouteListingPath = '/v1/assets?' + new URLSearchParams(BOOK_ROUTE_LINK)
export const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i

export async function bookWalkKey(book, walk, subtle = globalThis.crypto.subtle) {
  const identity = book.id || book.cover?.contentPath || book.cover?.displayPath || book.title
  if (!identity || !['string', 'number'].includes(typeof identity) ||
      !['string', 'number'].includes(typeof walk.number)) throw new Error('Book walk has no stable identifier.')
  const encoded = new TextEncoder().encode(JSON.stringify([String(identity), String(walk.number)]))
  const digest = await subtle.digest('SHA-256', encoded)
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

export function privatePolicy(meta) {
  if (meta?.id !== BOOK_CATALOGUE_ASSET_ID || meta.visibility !== 'authenticated' ||
      !uuid.test(meta.collectionId) || !Array.isArray(meta.requiredRoles) ||
      meta.requiredRoles.some(role => typeof role !== 'string')) throw new Error('Private route access policy unavailable.')
  return meta
}

export function latestBookRoutes(listing, policy) {
  if (!Array.isArray(listing?.assets)) throw new Error('Shared route listing unavailable.')
  const latest = new Map()
  for (const asset of listing.assets) {
    if (asset?.visibility !== 'authenticated' || !uuid.test(asset.id) || asset.collectionId !== policy.collectionId ||
        !Array.isArray(asset.requiredRoles) ||
        JSON.stringify([...asset.requiredRoles].sort()) !== JSON.stringify([...policy.requiredRoles].sort()) ||
        !Array.isArray(asset.links) || !asset.links.some(link => Object.entries(BOOK_ROUTE_LINK).every(([k, v]) => link?.[k] === v)) ||
        asset.custom?.schemaVersion !== 1 || !/^[a-f0-9]{64}$/.test(asset.custom?.bookWalkKey || '') ||
        typeof asset.createdAt !== 'string') continue
    const key = asset.custom.bookWalkKey, old = latest.get(key)
    if (!old || asset.createdAt > old.createdAt || (asset.createdAt === old.createdAt && asset.id > old.id)) latest.set(key, asset)
  }
  return latest
}

export function bookGeoJson(doc, key) {
  if (doc?.schemaVersion !== 1 || doc.walkKey !== key || !Array.isArray(doc.parts) || !doc.parts.length)
    throw new Error('Invalid book route.')
  let count = 0
  for (const part of doc.parts) {
    if (!Array.isArray(part) || part.length < 2) throw new Error('Invalid route line.')
    for (const p of part) {
      if (++count > 25000 || !Array.isArray(p) || p.length !== 2 ||
          !p.every(Number.isFinite) || p[0] < -9 || p[0] > 3 || p[1] < 49 || p[1] > 61)
        throw new Error('Invalid route coordinates.')
    }
  }
  return {type: 'Feature', properties: {}, geometry: {type: 'MultiLineString', coordinates: doc.parts}}
}
