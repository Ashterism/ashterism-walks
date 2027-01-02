import { BOOK_ROUTE_LINK, bookGeoJson, latestBookRoutes, privatePolicy } from './book-routes.js'
import { routeDocument, routeSha256 } from './book-route-geometry.js'
import { MEDIA_API_BASE_URL } from './media-publication.js'
import { mediaRequestUrl } from './walk-photos.js'

const CATALOGUE_ID = BOOK_ROUTE_LINK.objectId
const mediaApiUrl = path => mediaRequestUrl(path, globalThis.window?.location ?? { hostname: '' })

async function mediaResponse(response, action) {
  if (response.status === 401) throw new Error('Your sign-in expired. Sign out and back in before ' + action + '.')
  if (response.status === 403) throw new Error('Your Media role does not allow ' + action + '.')
  if (!response.ok) throw new Error('Media could not complete ' + action + ' (HTTP ' + response.status + ').')
  return response
}

export async function readBookRouteContext(token, fetcher = globalThis.fetch) {
  if (!token) throw new Error('Sign in to access the private book routes.')
  const get = path => fetcher(mediaApiUrl(path), {
    headers: {Authorization: 'Bearer ' + token}, cache:'no-store'
  }).then(r=>mediaResponse(r,'reading book routes')).then(r=>r.json())
  const [catalogue, listing] = await Promise.all([
    get('/v1/assets/' + CATALOGUE_ID),
    get('/v1/assets?' + new URLSearchParams(BOOK_ROUTE_LINK))
  ])
  const policy = privatePolicy(catalogue)
  return {policy, latest:latestBookRoutes(listing,policy)}
}

export async function readSavedBookRoute(asset, key, token, fetcher = globalThis.fetch) {
  if (!asset?.id) return null
  const response = await fetcher(mediaApiUrl('/v1/assets/' + encodeURIComponent(asset.id) + '/content'),{
    headers:{Authorization:'Bearer '+token},cache:'no-store'
  })
  await mediaResponse(response,'loading this route')
  const doc = await response.json()
  // The existing Walks validation checks the stable identifier and geometry.
  return bookGeoJson(doc,key).geometry.coordinates
}

export async function saveBookRoute({book,walk,key,parts,source,policy,existing,token,
  fetcher=globalThis.fetch,subtle=globalThis.crypto?.subtle}) {
  if (!token) throw new Error('Sign in before saving routes.')
  if (!['drawn','imported'].includes(source)) throw new Error('Choose a drawn or imported route.')
  const document=routeDocument(key,parts)
  const payload=JSON.stringify(document)
  const digest=await routeSha256(document,subtle)
  if (existing?.custom?.sha256===digest) return existing
  if (existing?.id) {
    // Moorbox serialises JSON with Python (e.g. -4.0); JS may serialise the
    // same numerical geometry as -4. Avoid duplicate versions on a no-op save.
    const previous=await readSavedBookRoute(existing,key,token,fetcher)
    if (JSON.stringify(previous)===JSON.stringify(document.parts)) return existing
  }
  const form=new FormData()
  form.append('metadata',JSON.stringify({
    title:`Book walk ${walk.number} route`,
    visibility:'authenticated',
    requiredRoles:[...policy.requiredRoles],
    links:[BOOK_ROUTE_LINK],
    custom:{schemaVersion:1,bookWalkKey:key,source,sha256:digest}
  }))
  form.append('file',new Blob([payload],{type:'application/json'}),'book-route.json')
  const response=await fetcher(mediaApiUrl('/v1/collections/'+encodeURIComponent(policy.collectionId)+'/assets'),{
    method:'POST',headers:{Authorization:'Bearer '+token},body:form
  })
  await mediaResponse(response,'saving the private route')
  const asset=await response.json()
  const checked=latestBookRoutes({assets:[asset]},policy).get(key)
  if (!checked || checked.id!==asset.id) throw new Error('Route uploaded but could not be verified. Refresh before saving again.')
  return checked
}
