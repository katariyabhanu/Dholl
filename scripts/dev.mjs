import { spawn } from 'node:child_process'
import { createServer } from 'node:net'

function reservePort(port) {
  return new Promise((resolve, reject) => {
    const probe = createServer()
    probe.once('error', (error) => {
      if (error.code !== 'EADDRINUSE') return reject(error)
      const fallback = createServer()
      fallback.once('error', reject)
      fallback.listen(0, '127.0.0.1', () => {
        const selectedPort = fallback.address().port
        fallback.close((closeError) => closeError ? reject(closeError) : resolve(selectedPort))
      })
    })
    probe.listen(port, '127.0.0.1', () => {
      probe.close((error) => error ? reject(error) : resolve(port))
    })
  })
}

const apiPort = await reservePort(Number(process.env.DHOLL_API_PORT || 3001))
const childEnv = { ...process.env, DHOLL_API_PORT: String(apiPort) }
const api = spawn(process.execPath, ['--env-file-if-exists=.env.local', 'server.mjs'], { stdio: 'inherit', env: childEnv })
const web = spawn(process.execPath, ['node_modules/vite/bin/vite.js'], { stdio: 'inherit', env: childEnv })
let closing = false
function stopAll() {
  if (closing) return
  closing = true
  api.kill()
  web.kill()
}
api.on('exit', (code) => { if (!closing && code !== 0) stopAll() })
web.on('exit', (code) => { if (!closing && code !== 0) stopAll() })
process.on('SIGINT', stopAll)
process.on('SIGTERM', stopAll)
