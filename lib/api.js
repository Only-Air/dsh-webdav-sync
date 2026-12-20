/**
 * dsh-webdav-sync — settings-page JSON API.
 *
 * The client half (lib/client.js) is served from this plugin's own origin, so it
 * talks to a few same-origin JSON routes. They are deliberately narrow:
 * - only POST + a custom header (browsers cannot send custom headers cross-origin
 *   without a CORS preflight, and no CORS is answered here),
 * - the Origin header, when present, must match the request Host,
 * - the password is never returned (only a mask + hasPassword).
 */
import {
  actionSetPluginMode,
  actionSetSessionMode,
  autoSyncStatus,
  configFile,
  loadConfig,
  pluginState,
  publicConfig,
  remotePluginList,
  readSessionModes,
  runAction,
  sessionModeInfo,
  syncableSessions,
  workspaceInfo,
} from './core.js'

const API_BASE = '/plugins/dsh-webdav-sync/api'
const GUARD_HEADER = 'x-dsh-webdav-sync'
const MAX_BODY_BYTES = 1024 * 1024
// Importing many plugins can run pnpm/git installs one after another; give it plenty of time.
const ACTION_TIMEOUT_MS = 30 * 60 * 1000

function sendJson(res, status, body) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  res.end(JSON.stringify(body))
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}

function originMatchesHost(req) {
  const origin = req.headers.origin
  if (typeof origin !== 'string' || origin === '') return true
  try {
    return new URL(origin).host === req.headers.host
  } catch {
    return false
  }
}

function guard(req) {
  if (req.headers[GUARD_HEADER] !== '1') return 'forbidden'
  if (!originMatchesHost(req)) return 'forbidden'
  return undefined
}

async function readJsonBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) throw new Error('请求体过大')
    chunks.push(chunk)
  }
  const text = Buffer.concat(chunks).toString('utf8').trim()
  if (text === '') return {}
  try {
    return JSON.parse(text)
  } catch {
    throw new Error('请求体不是合法 JSON')
  }
}

async function handleState(ctx, rowConfig, req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
  if (guard(req) !== undefined) return sendJson(res, 403, { ok: false, error: 'forbidden' })
  const config = await loadConfig(rowConfig)
  const body = {
    ok: true,
    config: publicConfig(config),
    configFile: configFile(),
    workspace: null,
    workspaceError: null,
    modes: {},
    autoSync: null,
    plugins: [],
    pluginsError: null,
  }
  try {
    body.workspace = await workspaceInfo(ctx, config, undefined)
  } catch (error) {
    body.workspaceError = errorMessage(error)
  }
  try {
    body.modes = await readSessionModes()
  } catch {
    body.modes = {}
  }
  try {
    body.autoSync = await autoSyncStatus(config)
  } catch {
    body.autoSync = null
  }
  try {
    const plugins = await pluginState(ctx)
    body.plugins = plugins.plugins
    body.pluginsError = plugins.pluginsError
  } catch (error) {
    body.pluginsError = errorMessage(error)
  }
  sendJson(res, 200, body)
}

async function handleAction(ctx, rowConfig, req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
  if (guard(req) !== undefined) return sendJson(res, 403, { ok: false, error: 'forbidden' })
  let args
  try {
    args = await readJsonBody(req)
  } catch (error) {
    return sendJson(res, 400, { ok: false, error: errorMessage(error) })
  }
  const action = typeof args?.action === 'string' ? args.action : ''
  if (action === '') return sendJson(res, 400, { ok: false, error: '缺少 action' })
  try {
    const config = await loadConfig(rowConfig)
    const result = await runAction(ctx, config, args, AbortSignal.timeout(ACTION_TIMEOUT_MS), undefined)
    const reloaded = await loadConfig(rowConfig)
    sendJson(res, 200, { ok: true, text: result.text, config: publicConfig(reloaded) })
  } catch (error) {
    sendJson(res, 200, { ok: false, error: errorMessage(error) })
  }
}

/** GET /sessions → sync-workspace conversations with titles and current sync modes. */
async function handleSessions(ctx, rowConfig, req, res) {
  if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
  if (guard(req) !== undefined) return sendJson(res, 403, { ok: false, error: 'forbidden' })
  try {
    const config = await loadConfig(rowConfig)
    const sessions = await syncableSessions(ctx, config)
    sendJson(res, 200, { ok: true, sessions })
  } catch (error) {
    sendJson(res, 200, { ok: false, error: errorMessage(error), sessions: [] })
  }
}

/** GET /session-mode?sessionId=... → { ok, sessionId, allowed, mode, workspace } */
async function handleSessionModeGet(ctx, rowConfig, req, res) {
  if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
  if (guard(req) !== undefined) return sendJson(res, 403, { ok: false, error: 'forbidden' })
  let sessionId = ''
  try {
    sessionId = new URL(req.url ?? '/', 'http://localhost').searchParams.get('sessionId') ?? ''
  } catch {
    sessionId = ''
  }
  if (sessionId.trim() === '') return sendJson(res, 400, { ok: false, error: '缺少 sessionId' })
  try {
    const config = await loadConfig(rowConfig)
    const info = await sessionModeInfo(ctx, config, sessionId)
    sendJson(res, 200, { ok: true, ...info })
  } catch (error) {
    sendJson(res, 200, { ok: false, error: errorMessage(error) })
  }
}

/** POST /session-mode { sessionId, mode: 'off'|'content'|'files' } */
async function handleSessionModeSet(ctx, rowConfig, req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
  if (guard(req) !== undefined) return sendJson(res, 403, { ok: false, error: 'forbidden' })
  let args
  try {
    args = await readJsonBody(req)
  } catch (error) {
    return sendJson(res, 400, { ok: false, error: errorMessage(error) })
  }
  const sessionId = typeof args?.sessionId === 'string' ? args.sessionId.trim() : ''
  const mode = typeof args?.mode === 'string' ? args.mode : ''
  if (sessionId === '') return sendJson(res, 400, { ok: false, error: '缺少 sessionId' })
  if (!['off', 'content', 'files'].includes(mode)) return sendJson(res, 400, { ok: false, error: 'mode 只能是 off | content | files' })
  try {
    const config = await loadConfig(rowConfig)
    const result = await actionSetSessionMode(ctx, config, sessionId, mode)
    sendJson(res, 200, { ok: true, ...result })
  } catch (error) {
    const message = errorMessage(error)
    const status = message.includes('只有默认工作区') ? 403 : 400
    sendJson(res, status, { ok: false, error: message })
  }
}

/** POST /plugin-mode { name, enabled } → toggles one installed plugin's "allow sync" switch. */
async function handlePluginModeSet(ctx, rowConfig, req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
  if (guard(req) !== undefined) return sendJson(res, 403, { ok: false, error: 'forbidden' })
  let args
  try {
    args = await readJsonBody(req)
  } catch (error) {
    return sendJson(res, 400, { ok: false, error: errorMessage(error) })
  }
  const name = typeof args?.name === 'string' ? args.name.trim() : ''
  if (name === '') return sendJson(res, 400, { ok: false, error: '缺少插件名' })
  try {
    const result = await actionSetPluginMode(ctx, name, args?.enabled === true)
    sendJson(res, 200, { ok: true, ...result })
  } catch (error) {
    sendJson(res, 400, { ok: false, error: errorMessage(error) })
  }
}

/** GET /remote-plugins → plugins other devices offer, with local install state. Read-only. */
async function handleRemotePlugins(ctx, rowConfig, req, res) {
  if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
  if (guard(req) !== undefined) return sendJson(res, 403, { ok: false, error: 'forbidden' })
  try {
    const config = await loadConfig(rowConfig)
    if (!config.url) return sendJson(res, 200, { ok: false, error: '尚未配置 WebDAV 地址，请先在设置页填写地址', plugins: [] })
    const result = await remotePluginList(ctx, config, AbortSignal.timeout(60_000))
    sendJson(res, 200, { ok: true, ...result })
  } catch (error) {
    sendJson(res, 200, { ok: false, error: errorMessage(error), plugins: [] })
  }
}

/**
 * Register the settings-page routes on the web server.
 * Returns the route disposers.
 */
export function registerApi(ctx, rowConfig) {
  const wrap = (handler) => async (req, res) => {
    try {
      await handler(req, res)
    } catch (error) {
      try {
        sendJson(res, 500, { ok: false, error: errorMessage(error) })
      } catch {
        // Response already started; nothing more to send.
      }
    }
  }
  const disposers = [
    ctx.webServer.register({
      kind: 'exact',
      path: `${API_BASE}/state`,
      handler: wrap((req, res) => handleState(ctx, rowConfig, req, res)),
    }),
    ctx.webServer.register({
      kind: 'exact',
      path: `${API_BASE}/action`,
      handler: wrap((req, res) => handleAction(ctx, rowConfig, req, res)),
    }),
    ctx.webServer.register({
      kind: 'exact',
      path: `${API_BASE}/sessions`,
      handler: wrap((req, res) => handleSessions(ctx, rowConfig, req, res)),
    }),
    ctx.webServer.register({
      kind: 'exact',
      path: `${API_BASE}/session-mode`,
      handler: wrap((req, res) => (req.method === 'POST' ? handleSessionModeSet(ctx, rowConfig, req, res) : handleSessionModeGet(ctx, rowConfig, req, res))),
    }),
    ctx.webServer.register({
      kind: 'exact',
      path: `${API_BASE}/plugin-mode`,
      handler: wrap((req, res) => handlePluginModeSet(ctx, rowConfig, req, res)),
    }),
    ctx.webServer.register({
      kind: 'exact',
      path: `${API_BASE}/remote-plugins`,
      handler: wrap((req, res) => handleRemotePlugins(ctx, rowConfig, req, res)),
    }),
  ]
  return disposers
}
