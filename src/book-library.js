import { BOOK_CATALOGUE_ASSET_ID, bookRouteListingPath, bookWalkKey, privatePolicy, latestBookRoutes, bookGeoJson } from './book-routes.js'
import { mountBookRouteEditor } from './book-route-editor.js'
import { mediaRequestUrl } from './walk-photos.js'
export { BOOK_CATALOGUE_ASSET_ID } from './book-routes.js'
export const MEDIA_API_BASE_URL = 'https://media.ashterism.com'

const cataloguePath = `/v1/assets/${BOOK_CATALOGUE_ASSET_ID}/content`

export const mediaUrl = (path, baseUrl = MEDIA_API_BASE_URL) => {
  if (!path?.startsWith('/')) throw new Error('Private media paths must be absolute API paths')
  return baseUrl === MEDIA_API_BASE_URL
    ? mediaRequestUrl(path, globalThis.window?.location ?? { hostname: '' })
    : new URL(path, `${baseUrl}/`).toString()
}

const fetchPrivate = async (path, token) => {
  if (!token) throw new Error('Sign in again to open the private library.')
  const response = await fetch(mediaUrl(path), {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  })

  if (response.status === 401) throw new Error('Your session has expired. Sign out and back in.')
  if (response.status === 403) throw new Error('Your account does not have access to this book.')
  if (!response.ok) throw new Error('The private library could not be loaded.')
  return response
}

const element = (tag, className, text) => {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text) node.textContent = text
  return node
}

export const setupBookLibrary = ({ root, getAccessToken, maplibre }) => {
  if (!root) return { load: async () => {} }

  const status = root.querySelector('#book-library-status')
  const browser = root.querySelector('#book-browser')
  const pageViewer = root.querySelector('#book-page-viewer')
  const pageViewerTitle = root.querySelector('#book-page-viewer-title')
  const pageViewerStatus = root.querySelector('#book-page-viewer-status')
  const pageViewerImage = root.querySelector('#book-page-viewer-image')
  const pageViewerClose = root.querySelector('#book-page-viewer-close')
  let loaded = false
  let coverObjectUrls = []
  let overviewObjectUrls = []
  let walkObjectUrls = []
  let fullSizeUrl = null
  let viewerRequest = 0
  let routeRequest = 0
  let routeEditor = null
  let catalogueRows = []

  const closePageViewer = () => {
    viewerRequest += 1
    if (pageViewer?.open) pageViewer.close()
    if (fullSizeUrl) URL.revokeObjectURL(fullSizeUrl)
    fullSizeUrl = null
    pageViewerImage.removeAttribute('src')
    pageViewerImage.hidden = true
  }

  const openPageViewer = async (page, alt) => {
    closePageViewer()
    const request = ++viewerRequest
    pageViewerTitle.textContent = page.label || 'Book page'
    pageViewerStatus.textContent = 'Loading full-size page…'
    pageViewerStatus.hidden = false
    pageViewer.showModal()

    try {
      const response = await fetchPrivate(page.contentPath, getAccessToken())
      const url = URL.createObjectURL(await response.blob())
      if (request !== viewerRequest) {
        URL.revokeObjectURL(url)
        return
      }
      fullSizeUrl = url
      pageViewerImage.src = fullSizeUrl
      pageViewerImage.alt = alt
      pageViewerImage.hidden = false
      pageViewerStatus.hidden = true
    } catch (error) {
      pageViewerStatus.textContent = error.message
    }
  }

  pageViewerClose?.addEventListener('click', closePageViewer)
  pageViewer?.addEventListener('close', closePageViewer)
  pageViewer?.addEventListener('click', (event) => {
    if (event.target === pageViewer) closePageViewer()
  })

  const clearObjectUrls = () => {
    routeRequest++
    routeEditor?.dispose()
    routeEditor = null
    closePageViewer()
    coverObjectUrls.forEach((url) => URL.revokeObjectURL(url))
    overviewObjectUrls.forEach((url) => URL.revokeObjectURL(url))
    walkObjectUrls.forEach((url) => URL.revokeObjectURL(url))
    coverObjectUrls = []
    overviewObjectUrls = []
    walkObjectUrls = []
  }

  const loadPageFigure = async (page, alt, urlGroup) => {
    const response = await fetchPrivate(page.displayPath, getAccessToken())
    const url = URL.createObjectURL(await response.blob())
    urlGroup.push(url)
    const figure = element('figure', '')
    const button = element('button', 'book-page-button')
    button.type = 'button'
    button.setAttribute('aria-label', `Open ${page.label || 'book page'} full size`)
    const image = element('img', '')
    image.src = url
    image.alt = alt
    image.loading = 'lazy'
    button.append(image, element('span', 'book-page-button__hint', 'View full size'))
    button.addEventListener('click', () => openPageViewer(page, alt))
    figure.append(button, element('figcaption', '', page.label))
    return figure
  }

  const showError = (message) => {
    status.textContent = message
    status.hidden = false
    browser.hidden = true
  }

  const selectSection = (buttons, section) => {
    buttons.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.bookSection === section)))
  }

  const clearPagePreviews = () => {
    routeRequest++
    routeEditor?.dispose()
    routeEditor = null
    closePageViewer()
    overviewObjectUrls.forEach((url) => URL.revokeObjectURL(url))
    walkObjectUrls.forEach((url) => URL.revokeObjectURL(url))
    overviewObjectUrls = []
    walkObjectUrls = []
  }

  const routeListing = async () => {
    const token = getAccessToken()
    const [meta, listing] = await Promise.all([
      fetchPrivate('/v1/assets/' + BOOK_CATALOGUE_ASSET_ID, token).then(r => r.json()),
      fetchPrivate(bookRouteListingPath, token).then(r => r.json()),
    ])
    const policy = privatePolicy(meta)
    return { policy, latest: latestBookRoutes(listing, policy) }
  }

  const refreshCatalogueRoutes = async () => {
    try {
      const { latest } = await routeListing()
      await Promise.all(catalogueRows.map(async ({book,walk,state}) => {
        const key = await bookWalkKey(book,walk)
        state.textContent = latest.has(key) ? 'Mapped route' : 'Not mapped'
      }))
    } catch {
      catalogueRows.forEach(({state}) => { state.textContent = 'Route status unavailable' })
    }
  }

  const renderRouteTools = async (book, walk, copy) => {
    const request = routeRequest
    const tools = element('div', 'book-route-tools')
    const state = element('p', 'book-library__loading', 'Checking saved route…')
    const open = element('a', 'book-route-link', 'Plan in Moorbox')
    const refresh = element('button', 'book-route-action', 'Refresh route')
    const download = element('button', 'book-route-action', 'Download GeoJSON')
    const editorHost = element('section', 'book-route-editor')
    refresh.type = download.type = 'button'
    download.hidden = true
    tools.append(state, refresh)
    copy.append(tools, editorHost)

    try {
      const key = await bookWalkKey(book, walk)
      if (request !== routeRequest) return
      open.href = 'https://moorbox.ashterix.com/auth/login?books=1&bookWalk=' + encodeURIComponent(key)
      open.target = '_blank'; open.rel = 'noopener noreferrer'
      tools.append(open, download)
      let current = null
      let context = null
      const update = async () => {
        refresh.disabled = true; download.hidden = true
        state.textContent = 'Checking saved route…'
        try {
          context = await routeListing()
          if (request !== routeRequest) return
          current = context.latest.get(key) || null
          state.textContent = current ? 'Mapped route · ' + (current.custom.source === 'drawn' ? 'drawn' : 'imported') : 'No route mapped yet.'
          download.hidden = !current
          routeEditor?.dispose()
          routeEditor = mountBookRouteEditor({
            host: editorHost, book, walk, key, policy: context.policy, initialAsset: current, maplibre,
            getAccessToken,
            onSaved: asset => {
              if (request !== routeRequest) return
              current = asset
              state.textContent = 'Mapped route · ' + (asset.custom.source === 'drawn' ? 'drawn' : 'imported')
              download.hidden = false
              const row = catalogueRows.find(entry => entry.book === book && entry.walk === walk)
              if (row) row.state.textContent = 'Mapped route'
            }
          })
        } catch (error) {
          if (request === routeRequest) {
            current = null
            state.textContent = error.message || 'Shared route status unavailable.'
          }
        } finally { refresh.disabled = false }
      }
      refresh.onclick = () => { if (request === routeRequest && (!routeEditor?.mayDiscard || routeEditor.mayDiscard())) void update() }
      download.onclick = async () => {
        if (!current || request !== routeRequest) return
        download.disabled = true
        try {
          const doc = await fetchPrivate('/v1/assets/' + current.id + '/content', getAccessToken()).then(r => r.json())
          const url = URL.createObjectURL(new Blob([JSON.stringify(bookGeoJson(doc, key))], {type:'application/geo+json'}))
          const a = element('a', '')
          a.href = url; a.download = 'book-walk-' + String(walk.number).replace(/[^a-z0-9_-]/gi, '-') + '.geojson'
          a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
        } catch (error) { state.textContent = 'Could not download route. Refresh and try again.' }
        finally { download.disabled = false }
      }
      await update()
    } catch (error) { if (request === routeRequest) { state.textContent = error.message; refresh.hidden = true } }
  }

  const renderWalk = async (book, walk, detail, buttons) => {
    if (routeEditor?.mayDiscard && !routeEditor.mayDiscard()) return
    selectSection(buttons, `walk-${walk.number}`)
    clearPagePreviews()
    detail.replaceChildren()

    const copy = element('div', 'book-walk-preview__copy')
    copy.append(element('p', 'detail-card__eyebrow', `Walk ${walk.number}`))
    copy.append(element('h3', '', walk.title))

    const facts = element('dl', '')
    for (const [label, value] of [
      ['Distance', walk.distance],
      ['Start', walk.start],
      ['Grid reference', walk.gridReference],
      ['Ascent', walk.ascent],
      ['Time', walk.time],
    ]) {
      const row = element('div', '')
      row.append(element('dt', '', label), element('dd', '', value))
      facts.append(row)
    }
    copy.append(facts)
    void renderRouteTools(book, walk, copy)

    const pages = element('div', 'book-walk-preview__pages')
    pages.setAttribute('aria-live', 'polite')
    pages.append(element('p', 'book-library__loading', 'Loading photographed pages…'))
    detail.append(copy, pages)

    try {
      const pageImages = await Promise.all(walk.pages.map((page) => loadPageFigure(page, `${walk.title}, ${page.label}`, walkObjectUrls)))
      pages.replaceChildren(...pageImages)
    } catch (error) {
      pages.replaceChildren(element('p', 'book-library__error', error.message))
    }
  }

  const renderFrontMatter = async (book, detail, buttons) => {
    if (routeEditor?.mayDiscard && !routeEditor.mayDiscard()) return
    selectSection(buttons, 'maps-index')
    clearPagePreviews()
    detail.replaceChildren()

    const frontPages = book.frontMatter?.slice(0, 2) || []
    if (!frontPages.length) {
      detail.append(element('p', 'book-library__error', 'The book maps are not available yet.'))
      return
    }

    const copy = element('div', 'book-walk-preview__copy')
    copy.append(element('p', 'detail-card__eyebrow', 'Front of the book'))
    copy.append(element('h3', '', 'Book maps & index'))
    copy.append(element('p', 'book-section-intro', 'The walk index and the overview map showing all 28 routes.'))
    const pages = element('div', 'book-walk-preview__pages')
    pages.setAttribute('aria-live', 'polite')
    pages.append(element('p', 'book-library__loading', 'Loading the book maps…'))
    detail.append(copy, pages)

    try {
      const figures = await Promise.all(frontPages.map((page) => loadPageFigure(page, `${book.title}, ${page.label}`, overviewObjectUrls)))
      pages.replaceChildren(...figures)
    } catch (error) {
      pages.replaceChildren(element('p', 'book-library__error', error.message))
    }
  }

  const loadCover = async (book, container) => {
    if (!book.cover) return
    try {
      const path = book.cover.thumbPath || book.cover.displayPath || book.cover.contentPath
      const response = await fetchPrivate(path, getAccessToken())
      const url = URL.createObjectURL(await response.blob())
      coverObjectUrls.push(url)
      const image = element('img', 'book-cover')
      image.src = url
      image.alt = `Cover of ${book.title}`
      container.replaceChildren(image)
    } catch {
      // The title and walks remain usable if a cover cannot be loaded.
    }
  }

  const render = (catalogue) => {
    const books = catalogue.books || []
    if (!books.length) throw new Error('No walk book is available yet.')

    const bookList = element('div', 'book-list')
    const detail = element('section', 'book-walk-preview')
    detail.setAttribute('aria-label', 'Selected book section')

    catalogueRows = []
    books.forEach((book, bookIndex) => {
      const bookEntry = element('details', 'book-entry')
      bookEntry.open = bookIndex === 0
      const summary = element('summary', '')
      const cover = element('span', 'book-cover-placeholder', book.cover ? 'Loading cover' : 'Cover coming soon')
      summary.append(cover)
      const summaryCopy = element('span', 'book-entry__summary-copy')
      summaryCopy.append(element('strong', '', book.title), element('small', '', `${book.walks.length} walks + maps & index`))
      summary.append(summaryCopy)

      const list = element('div', 'book-entry__walks')
      const buttons = []
      const frontMatterButton = element('button', 'book-entry__front-matter')
      frontMatterButton.type = 'button'
      frontMatterButton.dataset.bookSection = 'maps-index'
      frontMatterButton.append(element('strong', '', 'Book maps & index'), element('span', '', 'Contents · All walks overview'))
      frontMatterButton.addEventListener('click', () => renderFrontMatter(book, detail, buttons))
      list.append(frontMatterButton)
      buttons.push(frontMatterButton)

      book.walks.forEach((walk) => {
        const button = element('button', '')
        button.type = 'button'
        button.dataset.bookSection = `walk-${walk.number}`
        const routeStatus = element('small', 'book-entry__route-status', 'Checking route…')
        button.append(element('strong', '', `${walk.number}. ${walk.title}`), element('span', '', `${walk.distance} · ${walk.start}`), routeStatus)
        catalogueRows.push({book,walk,state:routeStatus})
        button.addEventListener('click', () => renderWalk(book, walk, detail, buttons))
        list.append(button)
        buttons.push(button)
      })

      bookEntry.addEventListener('toggle', () => {
        if (!bookEntry.open) return
        bookList.querySelectorAll('.book-entry').forEach((entry) => {
          if (entry !== bookEntry) entry.open = false
        })
        renderFrontMatter(book, detail, buttons)
      })
      bookEntry.append(summary, list)
      bookList.append(bookEntry)
      loadCover(book, cover)

      if (bookIndex === 0) renderFrontMatter(book, detail, buttons)
    })

    browser.replaceChildren(bookList, detail)
    browser.hidden = false
    status.hidden = true
    void refreshCatalogueRoutes()
  }

  const load = async () => {
    if (loaded) return
    status.textContent = 'Loading your private walk books…'
    status.hidden = false
    browser.hidden = true
    try {
      const response = await fetchPrivate(cataloguePath, getAccessToken())
      render(await response.json())
      loaded = true
    } catch (error) {
      showError(error.message)
    }
  }

  return { load, clearObjectUrls, canLeave: () => !routeEditor?.mayDiscard || routeEditor.mayDiscard() }
}
