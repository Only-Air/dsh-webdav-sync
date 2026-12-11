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
import { configFile, loadConfig, publicConfig, runAction, workspaceInfo } from './core.js'

const API_BASE = '/plugins/dsh-webdav-sync/api'
const GUARD_HEADER = 'x-dsh-webdav-sync'
const MAX_BODY_BYTES = 1024 * 1024
const ACTION_TIMEOUT_MS = 10 * 60 * 1000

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
  }
  try {
    body.workspace = await workspaceInfo(ctx, config, undefined)
  } catch (error) {
    body.workspaceError = errorMessage(error)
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

/**
 * Register the settings-page routes on the web server.
 * Returns the route disposers.
 */
export function registerApi(ctx, rowConfig) {
  const disposers = [
    ctx.webServer.register({
      kind: 'exact',
      path: `${API_BASE}/state`,
      handler: (req, res) => handleState(ctx, rowConfig, req, res),
    }),
    ctx.webServer.register({
      kind: 'exact',
      path: `${API_BASE}/action`,
      handler: (req, res) => handleAction(ctx, rowConfig, req, res),
    }),
  ]
  return disposers
}
