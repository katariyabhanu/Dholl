import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('.', import.meta.url))
const dist = resolve(root, 'dist')
const port = Number(process.env.PORT || process.env.DHOLL_API_PORT || 3001)
const host = process.env.RENDER ? '0.0.0.0' : '127.0.0.1'
const youtubeApiKey = process.env.YOUTUBE_API_KEY?.trim()
const mimeTypes = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
}

function sendJson(response, status, payload) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  response.end(JSON.stringify(payload))
}

async function searchYoutube(requestUrl, response) {
  if (!youtubeApiKey) {
    sendJson(response, 503, { error: 'YouTube API key is missing. Add YOUTUBE_API_KEY to the server environment, then restart the server.' })
    return
  }

  const query = requestUrl.searchParams.get('q')?.trim()
  if (!query || query.length > 120) {
    sendJson(response, 400, { error: 'Song or artist name required (up to 120 characters).' })
    return
  }

  const youtubeUrl = new URL('https://youtube.googleapis.com/youtube/v3/search')
  youtubeUrl.searchParams.set('part', 'snippet')
  youtubeUrl.searchParams.set('type', 'video')
  youtubeUrl.searchParams.set('videoEmbeddable', 'true')
  youtubeUrl.searchParams.set('maxResults', '50')
  youtubeUrl.searchParams.set('regionCode', 'IN')
  youtubeUrl.searchParams.set('q', query)
  const pageToken = requestUrl.searchParams.get('pageToken')?.trim()
  if (pageToken) youtubeUrl.searchParams.set('pageToken', pageToken)
  youtubeUrl.searchParams.set('key', youtubeApiKey)

  try {
    const upstream = await fetch(youtubeUrl, { headers: { Accept: 'application/json' } })
    const payload = await upstream.json()
    if (!upstream.ok) {
      sendJson(response, upstream.status, { error: payload.error?.message || `YouTube API returned HTTP ${upstream.status}.` })
      return
    }
    sendJson(response, 200, payload)
  } catch (error) {
    sendJson(response, 502, { error: `YouTube search failed: ${error.message || 'network error'}` })
  }
}

async function searchAudius(requestUrl, response) {
  const query = (requestUrl.searchParams.get('q') || requestUrl.searchParams.get('query'))?.trim()
  if (!query || query.length > 120) {
    sendJson(response, 400, { error: 'Song or artist name required (up to 120 characters).' })
    return
  }

  try {
    const audiusUrl = new URL('https://discoveryprovider.audius.co/v1/tracks/search')
    audiusUrl.searchParams.set('query', query)
    audiusUrl.searchParams.set('app_name', 'Dholl')
    audiusUrl.searchParams.set('limit', '50')
    const upstream = await fetch(audiusUrl, { headers: { Accept: 'application/json' } })
    const payload = await upstream.json()
    if (!upstream.ok) {
      sendJson(response, upstream.status, { error: payload.message || `Audius search returned HTTP ${upstream.status}.` })
      return
    }
    const tracks = (payload.data || [])
      .filter((track) => track.id && track.title && track.streamable !== false)
      .map((track) => ({
        id: String(track.id),
        title: track.title,
        artist: track.user?.name || 'Audius artist',
        duration: track.duration || 0,
        artwork: track.artwork?.['480x480'] || track.artwork?.['150x150'] || '',
        streamUrl: `https://discoveryprovider.audius.co/v1/tracks/${encodeURIComponent(track.id)}/stream?app_name=Dholl`,
        permalink: track.permalink || '',
      }))
    sendJson(response, 200, { provider: 'audius', items: tracks })
  } catch (error) {
    sendJson(response, 502, { error: `Audius search failed: ${error.message || 'network error'}` })
  }
}

function serveFile(filePath, response) {
  const contentType = mimeTypes[extname(filePath).toLowerCase()] || 'application/octet-stream'
  response.writeHead(200, {
    'Content-Type': contentType,
    'Cache-Control': filePath.includes(`${sep}assets${sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
    'X-Content-Type-Options': 'nosniff',
  })
  createReadStream(filePath).pipe(response)
}

createServer(async (request, response) => {
  const requestUrl = new URL(request.url, 'http://localhost')
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end()
    return
  }

  if (requestUrl.pathname === '/healthz') {
    response.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }).end('ok')
    return
  }

  if (requestUrl.pathname === '/api/youtube/search') {
    if (request.method === 'HEAD') {
      response.writeHead(405, { Allow: 'GET' }).end()
      return
    }
    await searchYoutube(requestUrl, response)
    return
  }

  if (requestUrl.pathname === '/api/audius/search') {
    if (request.method === 'HEAD') {
      response.writeHead(405, { Allow: 'GET' }).end()
      return
    }
    await searchAudius(requestUrl, response)
    return
  }

  if (!existsSync(dist)) {
    sendJson(response, 503, { error: 'Website has not been built yet. Run npm run build.' })
    return
  }

  let requestedPath
  try {
    requestedPath = decodeURIComponent(requestUrl.pathname)
  } catch {
    response.writeHead(400).end('Bad request')
    return
  }
  const candidate = resolve(dist, `.${requestedPath}`)
  if (candidate !== dist && !candidate.startsWith(`${dist}${sep}`)) {
    response.writeHead(403).end('Forbidden')
    return
  }
  if (existsSync(candidate) && statSync(candidate).isFile()) {
    serveFile(candidate, response)
    return
  }
  if (requestedPath.startsWith('/assets/')) {
    response.writeHead(404).end('Not found')
    return
  }
  serveFile(resolve(dist, 'index.html'), response)
}).listen(port, host, () => {
  console.log(`Dholl is listening on http://${host}:${port}`)
})
