import { useEffect, useRef, useState } from 'react'
import './App.css'

function formatTime(value) {
  if (!Number.isFinite(value)) return '0:00'
  const minutes = Math.floor(value / 60)
  const seconds = Math.floor(value % 60).toString().padStart(2, '0')
  return `${minutes}:${seconds}`
}

function normalizeAudiusTracks(payload) {
  if (Array.isArray(payload.items)) return payload.items
  return (payload.data || [])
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
}

function App() {
  const [tracks, setTracks] = useState([])
  const [currentIndex, setCurrentIndex] = useState(-1)
  const [playing, setPlaying] = useState(false)
  const [progress, setProgress] = useState(0)
  const [duration, setDuration] = useState(0)
  const [query, setQuery] = useState('')
  const [liked, setLiked] = useState(() => JSON.parse(localStorage.getItem('dholl-liked') || '[]'))
  const [playlists, setPlaylists] = useState(() => JSON.parse(localStorage.getItem('dholl-playlists') || '[]'))
  const [activePlaylistId, setActivePlaylistId] = useState(null)
  const [creatingPlaylist, setCreatingPlaylist] = useState(false)
  const [playlistDraft, setPlaylistDraft] = useState('')
  const [view, setView] = useState('home')
  const [shuffle, setShuffle] = useState(false)
  const [repeat, setRepeat] = useState(false)
  const [catalogResults, setCatalogResults] = useState([])
  const [catalogError, setCatalogError] = useState('')
  const [catalogInfo, setCatalogInfo] = useState('')
  const [catalogProvider, setCatalogProvider] = useState('')
  const [catalogLoading, setCatalogLoading] = useState(false)
  const [nextPageToken, setNextPageToken] = useState('')
  const [youtubeCurrent, setYoutubeCurrent] = useState(null)
  const audioRef = useRef(null)
  const inputRef = useRef(null)
  const objectUrlsRef = useRef([])
  const currentTrack = tracks[currentIndex] || null
  const displayTrack = currentTrack

  useEffect(() => {
    if (!currentTrack || !audioRef.current) return
    audioRef.current.src = currentTrack.url
    audioRef.current.load()
    audioRef.current.play().then(() => setPlaying(true)).catch(() => setPlaying(false))
    setProgress(0)
  }, [currentTrack])

  useEffect(() => () => objectUrlsRef.current.forEach((url) => URL.revokeObjectURL(url)), [])
  useEffect(() => localStorage.setItem('dholl-liked', JSON.stringify(liked)), [liked])
  useEffect(() => localStorage.setItem('dholl-playlists', JSON.stringify(playlists)), [playlists])
  function addFiles(fileList) {
    const files = Array.from(fileList || []).filter((file) => file.type.startsWith('audio/'))
    if (!files.length) return
    const newTracks = files.map((file) => {
      const url = URL.createObjectURL(file)
      objectUrlsRef.current.push(url)
      return {
        id: `${file.name}-${file.lastModified}-${file.size}`,
        title: file.name.replace(/\.[^/.]+$/, '').replace(/[_-]/g, ' '),
        artist: 'Your music',
        url,
        size: file,
      }
    })
    setTracks((previous) => {
      const next = [...previous, ...newTracks]
      if (currentIndex === -1) setCurrentIndex(previous.length)
      return next
    })
    setView('home')
    if (inputRef.current) inputRef.current.value = ''
  }

  async function searchCatalog() {
    setView('catalog')
    setCatalogError('')
    setCatalogInfo('')
    setCatalogProvider('')
    setCatalogResults([])
    setNextPageToken('')
    setYoutubeCurrent(null)
    if (!query.trim()) {
      setCatalogError('Pehle search box mein gaane ya artist ka naam likho.')
      return
    }
    setCatalogLoading(true)
    try {
      const response = await fetch(`/api/youtube/search?q=${encodeURIComponent(query.trim())}`)
      let payload = {}
      try {
        payload = await response.json()
      } catch {
        payload = {}
      }
      const videos = response.ok ? (payload.items || []).filter((item) => item.id?.videoId && item.snippet) : []
      if (videos.length) {
        setCatalogProvider('youtube')
        setCatalogResults(videos)
        setNextPageToken(payload.nextPageToken || '')
        return
      }

      const fallback = await fetch(`/api/audius/search?query=${encodeURIComponent(query.trim())}`)
      let audiusPayload = {}
      try {
        audiusPayload = await fallback.json()
      } catch {
        throw new Error('Music search server ne valid result nahi diya. Page refresh karke dobara search karo.')
      }
      if (!fallback.ok) throw new Error(audiusPayload.error || payload.error || 'Music search abhi nahi chal paaya.')
      const audiusTracks = normalizeAudiusTracks(audiusPayload).filter((track) => track.id && track.streamUrl)
      setCatalogProvider('audius')
      setCatalogResults(audiusTracks)
      setNextPageToken('')
      if (audiusTracks.length) {
        setCatalogInfo('Showing playable tracks from Audius open music catalog. YouTube search key is not set.')
      } else {
        setCatalogError('Is naam ka playable track Audius par nahi mila. YouTube search ke liye server par YOUTUBE_API_KEY set karni hogi.')
      }
    } catch (error) {
      setCatalogError(error.message || 'YouTube song search nahi chal paaya. Internet check karke dobara try karo.')
    } finally {
      setCatalogLoading(false)
    }
  }

  async function loadMoreResults() {
    if (catalogProvider !== 'youtube' || !nextPageToken || !query.trim() || catalogLoading) return
    setCatalogLoading(true)
    setCatalogError('')
    try {
      const params = new URLSearchParams({ q: query.trim(), pageToken: nextPageToken })
      const response = await fetch(`/api/youtube/search?${params}`)
      const payload = await response.json()
      if (!response.ok) throw new Error(payload.error || 'Agla results page load nahi hua.')
      const videos = (payload.items || []).filter((item) => item.id?.videoId && item.snippet)
      setCatalogResults((items) => [...items, ...videos])
      setNextPageToken(payload.nextPageToken || '')
    } catch (error) {
      setCatalogError(error.message || 'Agla results page load nahi hua.')
    } finally {
      setCatalogLoading(false)
    }
  }

  function playYoutubeVideo(video) {
    if (!video?.id?.videoId) return
    if (audioRef.current) audioRef.current.pause()
    setYoutubeCurrent(video)
    setPlaying(false)
    setProgress(0)
    setDuration(0)
  }

  function playAudiusTrack(track) {
    if (!track?.id || !track.streamUrl) return
    if (audioRef.current) audioRef.current.pause()
    setYoutubeCurrent(null)
    const id = `audius-${track.id}`
    const existingIndex = tracks.findIndex((item) => item.id === id)
    if (existingIndex >= 0 && existingIndex === currentIndex && audioRef.current) {
      audioRef.current.currentTime = 0
      audioRef.current.play().then(() => setPlaying(true)).catch(() => setPlaying(false))
      return
    }
    if (existingIndex >= 0) {
      setCurrentIndex(existingIndex)
      return
    }
    const playableTrack = {
      id,
      title: track.title,
      artist: track.artist,
      url: track.streamUrl,
      duration: track.duration,
      artwork: track.artwork,
      source: 'AUDIUS',
    }
    setTracks((items) => [...items, playableTrack])
    setCurrentIndex(tracks.length)
  }

  function stopYoutubeVideo() {
    if (!youtubeCurrent) return
    setYoutubeCurrent(null)
  }

  function playTrack(index) {
    if (index < 0 || index >= tracks.length) return
    stopYoutubeVideo()
    if (index === currentIndex && audioRef.current) {
      audioRef.current.play().then(() => setPlaying(true)).catch(() => setPlaying(false))
    } else {
      setCurrentIndex(index)
    }
  }

  function togglePlay() {
    if (!currentTrack) {
      inputRef.current?.click()
      return
    }
    if (playing) {
      audioRef.current.pause()
      setPlaying(false)
    } else {
      audioRef.current.play().then(() => setPlaying(true)).catch(() => setPlaying(false))
    }
  }

  function skip(direction) {
    if (!tracks.length) return
    if (shuffle && direction > 0 && tracks.length > 1) {
      let next = currentIndex
      while (next === currentIndex) next = Math.floor(Math.random() * tracks.length)
      setCurrentIndex(next)
      return
    }
    const next = currentIndex + direction
    if (next >= 0 && next < tracks.length) setCurrentIndex(next)
    else if (repeat) setCurrentIndex(direction > 0 ? 0 : tracks.length - 1)
    else if (direction > 0) setPlaying(false)
  }

  function seekTo(value) {
    if (audioRef.current) audioRef.current.currentTime = value
    setProgress(value)
  }

  function setPlaybackVolume(value) {
    if (audioRef.current) audioRef.current.volume = value
  }

  function createPlaylist(event) {
    event.preventDefault()
    const name = playlistDraft.trim()
    if (!name) return
    const playlist = { id: `${Date.now()}-${Math.random()}`, name, trackIds: [] }
    setPlaylists((items) => [...items, playlist])
    setActivePlaylistId(playlist.id)
    setPlaylistDraft('')
    setCreatingPlaylist(false)
    setView('playlist')
  }

  function togglePlaylistTrack(trackId, playlistId) {
    setPlaylists((items) => items.map((playlist) => playlist.id !== playlistId ? playlist : {
      ...playlist,
      trackIds: playlist.trackIds.includes(trackId) ? playlist.trackIds.filter((id) => id !== trackId) : [...playlist.trackIds, trackId],
    }))
  }

  function toggleLike(id) {
    setLiked((items) => items.includes(id) ? items.filter((item) => item !== id) : [...items, id])
  }

  const activePlaylist = playlists.find((playlist) => playlist.id === activePlaylistId)
  const visibleTracks = tracks.filter((track) => {
    const matchesSearch = `${track.title} ${track.artist}`.toLowerCase().includes(query.toLowerCase())
    const matchesLiked = view !== 'liked' || liked.includes(track.id)
    const matchesPlaylist = view !== 'playlist' || activePlaylist?.trackIds.includes(track.id)
    return matchesSearch && matchesLiked && matchesPlaylist
  })

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#home" onClick={() => setView('home')} aria-label="Dholl home">
          <span className="brand-mark"><span></span><span></span><span></span></span>
          <span>dholl<span className="brand-dot">.</span></span>
        </a>
        <div className="nav-group">
          <p className="nav-label">MENU</p>
          <button className={`nav-link ${view === 'home' ? 'active' : ''}`} onClick={() => setView('home')}><span className="nav-icon">⌂</span> Home</button>
          <button className="nav-link" onClick={() => inputRef.current?.click()}><span className="nav-icon">＋</span> Add music</button>
          <button className={`nav-link ${view === 'liked' ? 'active' : ''}`} onClick={() => setView('liked')}><span className="nav-icon">♡</span> Liked songs</button>
          <button className={`nav-link ${view === 'catalog' ? 'active' : ''}`} onClick={() => setView('catalog')}><span className="nav-icon">◉</span> Explore music</button>
          <button className="nav-link" onClick={() => setCreatingPlaylist(true)}><span className="nav-icon">＋</span> Create playlist</button>
          {playlists.map((playlist) => <button key={playlist.id} className={`nav-link playlist-nav ${view === 'playlist' && activePlaylistId === playlist.id ? 'active' : ''}`} onClick={() => { setActivePlaylistId(playlist.id); setView('playlist') }}><span className="nav-icon">▤</span> {playlist.name}</button>)}

        </div>
        <div className="sidebar-note">
          <div className="note-icon">♫</div>
          <strong>Your music, your way</strong>
          <p>Add songs from your device and make this space yours.</p>
          <button className="text-button" onClick={() => inputRef.current?.click()}>Choose songs <span>↗</span></button>
        </div>
        <div className="sidebar-bottom"><span className="online-dot"></span> Made for your moments</div>
      </aside>

      <main className="main-area">
        <header className="topbar">

          <label className="search-box"><span>⌕</span><input value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => event.key === 'Enter' && searchCatalog()} placeholder="Search songs or artists" aria-label="Search songs or artists" /></label>
          <button className="catalog-search-button" onClick={searchCatalog} disabled={catalogLoading}>{catalogLoading ? 'Searching…' : 'Search music'}</button>
          <button className="top-add" onClick={() => inputRef.current?.click()}><span>＋</span> Add songs</button>
          <input ref={inputRef} className="file-input" type="file" accept="audio/*" multiple onChange={(event) => addFiles(event.target.files)} />
        </header>

        <div className="content">
          <section className="hero">
            <div className="hero-copy">
              <div className="eyebrow"><span className="eyebrow-line"></span> YOUR PERSONAL MUSIC SPACE</div>
              <h1>Feel every<br /><span>Dholl beat.</span></h1>
              <p>{view === 'catalog' ? <>Search songs and play results<br />from YouTube or Audius.</> : <>Your songs. Your mood. Your moment.<br />Bring your music and press play.</>}</p>
              <button className="hero-button" onClick={() => view === 'catalog' ? searchCatalog() : displayTrack ? togglePlay() : inputRef.current?.click()}><span>{view === 'catalog' ? '⌕' : playing ? 'Ⅱ' : '▶'}</span>{view === 'catalog' ? 'Search music' : displayTrack ? playing ? 'Pause music' : 'Play music' : 'Add your first song'}</button>
            </div>
            <div className="hero-art" aria-hidden="true">
              <div className="art-glow"></div><div className="art-ring ring-one"></div><div className="art-ring ring-two"></div>
              <div className="record"><div className="record-label"><span className="record-bars"><i></i><i></i><i></i><i></i><i></i></span></div></div>
              <div className="floating-note note-one">♫</div><div className="floating-note note-two">♪</div>
              <div className="art-caption"><span className="caption-dot"></span> YOUR NEXT FAVORITE MOMENT</div>
            </div>
            <div className="hero-bottom"><span>01</span><span className="hero-divider"></span><span>TURN IT UP</span></div>
          </section>

          {view === 'catalog' && <section className="catalog-section">
            <div className="catalog-heading"><div><p className="section-kicker">MUSIC SEARCH</p><h2>Find your next song</h2><p className="catalog-subtitle">Search songs and play available tracks in Dholl.</p></div></div>
            {catalogInfo && <p className="catalog-info" role="status">{catalogInfo}</p>}
            {catalogError && <p className="catalog-message" role="status">{catalogError}</p>}
            {catalogLoading && <div className="catalog-empty">Searching music…</div>}
            {youtubeCurrent && <div className="youtube-player-shell">
              <iframe className="youtube-player-frame" src={`https://www.youtube.com/embed/${encodeURIComponent(youtubeCurrent.id.videoId)}?autoplay=1&controls=1&playsinline=1`} title={youtubeCurrent.snippet.title} allow="autoplay; encrypted-media; picture-in-picture; web-share" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen></iframe>
              <div className="youtube-player-meta"><strong>{youtubeCurrent.snippet.title}</strong><span>{youtubeCurrent.snippet.channelTitle}</span><a href={`https://www.youtube.com/watch?v=${encodeURIComponent(youtubeCurrent.id.videoId)}`} target="_blank" rel="noreferrer">Open on YouTube ↗</a></div>
            </div>}
            {!catalogLoading && catalogResults.length > 0 && catalogProvider === 'audius' && <div className="apple-results">{catalogResults.map((track) => {
              const isSelected = currentTrack?.id === `audius-${track.id}`
              return <article className={'apple-track ' + (isSelected ? 'selected' : '')} key={track.id}>
                <button className="apple-track-play" onClick={() => playAudiusTrack(track)} aria-label={'Play ' + track.title}><span className="apple-artwork">{track.artwork ? <img src={track.artwork} alt="" /> : '♫'}</span><span className="apple-track-copy"><strong>{track.title}</strong><small>{track.artist} · Audius</small></span><span className="apple-play-symbol">{isSelected && playing ? 'Ⅱ' : '▶'}</span></button>
                {track.permalink && <a className="apple-track-link" href={track.permalink} target="_blank" rel="noreferrer">Audius ↗</a>}
              </article>
            })}</div>}
            {!catalogLoading && catalogResults.length > 0 && catalogProvider === 'youtube' && <div className="apple-results">{catalogResults.map((video) => {
              const thumbnail = video.snippet.thumbnails?.medium?.url || video.snippet.thumbnails?.default?.url
              const isSelected = youtubeCurrent?.id?.videoId === video.id.videoId
              return <article className={'apple-track ' + (isSelected ? 'selected' : '')} key={video.id.videoId}>
                <button className="apple-track-play" onClick={() => playYoutubeVideo(video)} aria-label={'Play ' + video.snippet.title}><span className="apple-artwork">{thumbnail ? <img src={thumbnail} alt="" /> : '▶'}</span><span className="apple-track-copy"><strong>{video.snippet.title}</strong><small>{video.snippet.channelTitle} · YouTube</small></span><span className="apple-play-symbol">{isSelected ? '▶' : '▶'}</span></button>
                <a className="apple-track-link" href={`https://www.youtube.com/watch?v=${encodeURIComponent(video.id.videoId)}`} target="_blank" rel="noreferrer">YouTube ↗</a>
              </article>
            })}</div>}
            {!catalogLoading && !catalogResults.length && !catalogError && <div className="catalog-empty">Type a song or artist above and search music.</div>}
            {catalogProvider === 'youtube' && nextPageToken && !catalogLoading && <button className="load-more-button" onClick={loadMoreResults}>Load more YouTube results</button>}
            <p className="catalog-footnote">YouTube results play in YouTube. When YouTube search is unavailable, Dholl searches playable Audius tracks.</p>
          </section>}

          {view !== 'catalog' && <section className="library-section">
            <div className="section-heading">
              <div><p className="section-kicker">YOUR COLLECTION</p><h2>{view === 'liked' ? 'Liked songs' : view === 'playlist' ? activePlaylist?.name || 'Playlist' : 'Your library'} <span className="count">{visibleTracks.length}</span></h2></div>
              {tracks.length > 0 && <button className="add-inline" onClick={() => inputRef.current?.click()}>＋ <span>Add songs</span></button>}
            </div>
            {visibleTracks.length === 0 ? (
              <div className="empty-state">
                <div className="empty-art"><span>♫</span><i></i><b></b></div>
                <div><h3>{view === 'liked' ? 'Your favorites will live here' : view === 'playlist' ? 'This playlist is ready for songs' : 'Your library is ready for a soundtrack'}</h3><p>{view === 'liked' ? 'Tap the heart on a song to save it here.' : view === 'playlist' ? 'Add songs to this playlist from your library.' : 'Pick audio files from your device to start listening.'}</p></div>
                {view === 'home' && <button className="empty-button" onClick={() => inputRef.current?.click()}>Choose audio files <span>↗</span></button>}
              </div>
            ) : (
              <div className="track-list">
                <div className="track-header"><span>#</span><span>TITLE</span><span>ARTIST</span><span className="duration-heading">TIME</span><span>ADD TO</span><span></span></div>
                {visibleTracks.map((track, index) => {
                  const realIndex = tracks.findIndex((item) => item.id === track.id)
                  const isCurrent = realIndex === currentIndex
                  return <div className={`track-row ${isCurrent ? 'selected' : ''}`} key={track.id} onDoubleClick={() => playTrack(realIndex)}>
                    <button className="row-number" onClick={() => playTrack(realIndex)} aria-label={`Play ${track.title}`}>{isCurrent && playing ? <span className="playing-bars">▮▮</span> : <>{String(index + 1).padStart(2, '0')}<span className="row-play">▶</span></>}</button>
                    <button className="track-title" onClick={() => playTrack(realIndex)}><span className={`cover cover-${index % 4}`}>{track.artwork ? <img src={track.artwork} alt="" /> : <span>♫</span>}</span><span className="title-copy"><strong>{track.title}</strong><small>{isCurrent ? 'NOW PLAYING' : track.source || 'LOCAL FILE'}</small></span></button>
                    <span className="track-artist">{track.artist}</span>
                    <span className="track-time">{track.duration ? formatTime(track.duration) : track.size ? '♫' : '—'}</span>
                    <select className="playlist-select" defaultValue="" aria-label={'Add ' + track.title + ' to a playlist'} onChange={(event) => { if (event.currentTarget.value) togglePlaylistTrack(track.id, event.currentTarget.value); event.currentTarget.value = '' }}><option value="">＋ list</option>{playlists.map((playlist) => <option value={playlist.id} key={playlist.id}>{playlist.trackIds.includes(track.id) ? '✓ ' : '＋ '}{playlist.name}</option>)}</select>
                    <button className={`like-button ${liked.includes(track.id) ? 'liked' : ''}`} onClick={() => toggleLike(track.id)} aria-label={liked.includes(track.id) ? 'Remove from liked songs' : 'Add to liked songs'}>{liked.includes(track.id) ? '♥' : '♡'}</button>
                  </div>
                })}
              </div>
            )}
          </section>}
          <footer className="footer"><span>dholl<span className="brand-dot">.</span></span><span>GOOD MUSIC, GOOD MOOD.</span><span>YOUR SPACE TO LISTEN</span></footer>
        </div>
      </main>

      <section className={`player ${youtubeCurrent ? 'youtube-active' : ''}`} aria-label="Music player">
        {youtubeCurrent ? <div className="youtube-player-notice"><strong>{youtubeCurrent.snippet.title}</strong><span>Use the YouTube player above for play, pause, and seek controls.</span></div> : <>
          <div className="now-playing">
            <div className={`mini-cover ${displayTrack ? 'has-track' : ''}`}>{displayTrack ? '♫' : <span className="mini-bars"><i></i><i></i><i></i><i></i></span>}</div>
            <div className="now-copy"><strong>{currentTrack?.title || 'Nothing playing yet'}</strong><span>{currentTrack?.artist || 'Search music or add local audio'}</span></div>
            {currentTrack && <button className={`like-button player-like ${liked.includes(currentTrack.id) ? 'liked' : ''}`} onClick={() => toggleLike(currentTrack.id)} aria-label="Like current song">{liked.includes(currentTrack.id) ? '♥' : '♡'}</button>}
          </div>
          <div className="player-center">
            <div className="player-controls">
              <button className={`utility-control ${shuffle ? 'on' : ''}`} onClick={() => setShuffle(!shuffle)} aria-label="Shuffle">⤨</button>
              <button className="skip-control" onClick={() => skip(-1)} aria-label="Previous song">|‹</button>
              <button className="play-control" onClick={togglePlay} aria-label={playing ? 'Pause' : 'Play'}>{playing ? 'Ⅱ' : '▶'}</button>
              <button className="skip-control" onClick={() => skip(1)} aria-label="Next song">›|</button>
              <button className={`utility-control ${repeat ? 'on' : ''}`} onClick={() => setRepeat(!repeat)} aria-label="Repeat">⟳</button>
            </div>
            <div className="timeline"><span>{formatTime(progress)}</span><input type="range" min="0" max={duration || 100} value={Math.min(progress, duration || 100)} onChange={(event) => seekTo(Number(event.target.value))} aria-label="Song progress" /><span>{formatTime(duration)}</span></div>
          </div>
          <div className="player-extra"><span className="sound-icon">◖</span><input type="range" min="0" max="1" step="0.01" defaultValue="0.75" onChange={(event) => setPlaybackVolume(Number(event.target.value))} aria-label="Volume" /></div>
          <audio ref={audioRef} onTimeUpdate={(event) => setProgress(event.currentTarget.currentTime)} onLoadedMetadata={(event) => setDuration(event.currentTarget.duration)} onEnded={() => repeat ? (audioRef.current.currentTime = 0, audioRef.current.play()) : skip(1)} onPause={() => setPlaying(false)} onPlay={() => setPlaying(true)} />
        </>}
      </section>
      {creatingPlaylist && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setCreatingPlaylist(false)}><form className="playlist-modal" onSubmit={createPlaylist}><button type="button" className="modal-close" onClick={() => setCreatingPlaylist(false)} aria-label="Close">×</button><p className="section-kicker">NEW PLAYLIST</p><h2>Give it a name</h2><input autoFocus value={playlistDraft} onChange={(event) => setPlaylistDraft(event.target.value)} placeholder="Late night, road trip…" maxLength="50" /><button className="hero-button" type="submit">Create playlist</button></form></div>}
    </div>
  )
}

export default App
