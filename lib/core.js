/**
 * dsh-webdav-sync — shared sync core
 *
 * Host-side logic used by both faces of the plugin:
 * - the `webdav_sync` agent tool (lib/index.js)
 * - the JSON HTTP API behind the settings page (lib/api.js)
 *
 * Sync scope is the default workspace (overridable with config.workspacePath).
 * Every conversation defaults to text-only ("content") sync; an explicit "off"
 * override in Settings → 同步 → 对话同步 (or the session "..." menu) opts it out.
 * Sessions explicitly set to "files" sync text plus attachments too.
 * In content mode image and file attachments are replaced with a placeholder
 * block on the remote copy; in files mode the attachment bytes travel in a
 * content-addressed remote folder (<remoteRoot>/attachments/<xx>/<sha256>).
 *
 * Design notes:
 * - writes are per-device namespaces: <remoteRoot>/devices/<deviceId>/...
 *   so two devices never PUT the same key concurrently.
 * - remote sessions are only ever *read* from other devices' namespaces; a
 *   conflict (divergent event logs) is reported, never resolved by writing.
 * - import appends only a strictly-longer remote log whose prefix matches the
 *   local log, and refuses to touch a session that is currently live.
 * - connection config lives in <DSH_HOME>/webdav-sync/config.json; per-session
 *   sync modes in <DSH_HOME>/webdav-sync/sessions.json; auto-sync status in
 *   <DSH_HOME>/webdav-sync/state.json.
 * - plugins sync opt-in too (all off by default, in <DSH_HOME>/webdav-sync/plugins.json):
 *   a plugin that declares a repository contributes its repository URL + version;
 *   a private plugin without one uploads its package body under the device folder.
 * - the sync workspace is pinned by path in config.workspacePath the first time it is
 *   resolved, so renaming its title later cannot break session sync.
 */
import { createHash, randomUUID } from 'node:crypto'
import { access, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { hostname, homedir } from 'node:os'
import { dirname, join, resolve as resolvePath } from 'node:path'

const FORMAT = 2
const SUPPORTED_FORMATS = new Set([1, 2])
const SESSION_FORMAT_VERSION = 4
const DEFAULT_TIMEOUT_MS = 20_000
const TRANSFER_TIMEOUT_MS = 5 * 60 * 1000
const DEFAULT_REMOTE_ROOT = '/dsh-sync'
const AUTO_SYNC_DEFAULT_MINUTES = 60
const AUTO_SYNC_TIMEOUT_MS = 30 * 60 * 1000
const SESSION_MODES = new Set(['off', 'content', 'files'])
const ATTACHMENT_PREFIX = 'attachments'
const PLUGIN_FORMAT = 1
const PLUGIN_MANIFEST_KIND = 'dsh-webdav-sync/plugins'
const PLUGIN_PREFIX = 'plugins'
const PLUGIN_IMPORT_DIR = 'imported-plugins'
const PLUGIN_MAX_FILES = 500
const PLUGIN_MAX_BYTES = 50 * 1024 * 1024
const IMAGE_PLACEHOLDER = '[图片未同步]'
const FILE_PLACEHOLDER = '[附件未同步]'

export const DEFAULTS = {
  url: '',
  username: '',
  password: '',
  remoteRoot: DEFAULT_REMOTE_ROOT,
  timeoutMs: DEFAULT_TIMEOUT_MS,
  workspacePath: '',
  deviceId: '',
  deviceName: '',
  autoSyncIntervalMinutes: AUTO_SYNC_DEFAULT_MINUTES,
}

function dshHome() {
  const fromEnv = process.env.DSH_HOME
  return fromEnv && fromEnv.trim() !== '' ? fromEnv : join(homedir(), '.dsh')
}

export function configFile() {
  return join(dshHome(), 'webdav-sync', 'config.json')
}

export function sessionModesFile() {
  return join(dshHome(), 'webdav-sync', 'sessions.json')
}

export function syncStateFile() {
  return join(dshHome(), 'webdav-sync', 'state.json')
}

function normalizeIntervalMinutes(value) {
  const numeric = typeof value === 'string' && value.trim() !== '' ? Number(value) : value
  if (typeof numeric !== 'number' || !Number.isFinite(numeric) || numeric < 0) return AUTO_SYNC_DEFAULT_MINUTES
  return Math.round(numeric)
}

async function readJsonFile(path) {
  try {
    return JSON.parse((await readFile(path, 'utf8')).replace(/^\uFEFF/, ''))
  } catch {
    return undefined
  }
}

async function writeJsonFile(path, value) {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
}

/** Explicit session overrides ('off' | 'content' | 'files'); absent sessions default to content. */
export async function readSessionModes() {
  const raw = await readJsonFile(sessionModesFile())
  const map = {}
  const source = raw?.sessions !== undefined ? raw.sessions : raw
  if (source && typeof source === 'object' && !Array.isArray(source)) {
    for (const [id, mode] of Object.entries(source)) {
      if (typeof id === 'string' && SESSION_MODES.has(mode)) map[id] = mode
    }
  }
  return map
}

/** Effective mode for a session: every conversation is synced (text only) unless explicitly turned off. */
export function effectiveSessionMode(modes, sessionId) {
  const stored = modes?.[sessionId]
  if (stored === 'off') return 'off'
  return stored === 'files' ? 'files' : 'content'
}

async function writeSessionModes(map) {
  await writeJsonFile(sessionModesFile(), { format: 1, sessions: map })
}

export async function writeSessionMode(sessionId, mode) {
  const normalized = String(mode)
  if (!SESSION_MODES.has(normalized)) throw new Error(`未知同步模式: ${normalized}`)
  const map = await readSessionModes()
  map[sessionId] = normalized
  await writeSessionModes(map)
  return normalized
}

async function readSyncState() {
  const raw = await readJsonFile(syncStateFile())
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
}

async function writeSyncState(value) {
  await writeJsonFile(syncStateFile(), { format: 1, ...value })
}

function definedOnly(source) {
  const out = {}
  for (const [key, value] of Object.entries(source ?? {})) {
    if (value !== undefined && value !== null) out[key] = value
  }
  return out
}

async function readConfigFile() {
  try {
    // Strip a UTF-8 BOM: config is often hand-edited on Windows (Notepad adds one).
    const text = (await readFile(configFile(), 'utf8')).replace(/^\uFEFF/, '')
    return JSON.parse(text)
  } catch {
    return {}
  }
}

async function writeConfigFile(value) {
  await mkdir(dirname(configFile()), { recursive: true })
  await writeFile(configFile(), `${JSON.stringify(value, null, 2)}\n`, 'utf8')
}

export async function loadConfig(rowConfig) {
  const file = await readConfigFile()
  const config = { ...DEFAULTS, ...definedOnly(rowConfig), ...definedOnly(file) }
  if (typeof config.timeoutMs !== 'number' || config.timeoutMs <= 0) config.timeoutMs = DEFAULT_TIMEOUT_MS
  config.autoSyncIntervalMinutes = normalizeIntervalMinutes(config.autoSyncIntervalMinutes)
  if (!config.deviceName) config.deviceName = hostname()
  if (!config.deviceId) {
    config.deviceId = randomUUID()
    await writeConfigFile({ ...file, deviceId: config.deviceId })
  }
  return config
}

function maskSecret(value) {
  if (!value) return '(未设置)'
  return value.length <= 2 ? '**' : `${value[0]}***${value.slice(-1)}`
}

/** Serialisable connection view for the settings page: never contains the password. */
export function publicConfig(config) {
  return {
    url: config.url,
    username: config.username,
    remoteRoot: config.remoteRoot,
    timeoutMs: config.timeoutMs,
    workspacePath: config.workspacePath,
    deviceName: config.deviceName,
    deviceId: config.deviceId,
    autoSyncIntervalMinutes: config.autoSyncIntervalMinutes,
    hasPassword: Boolean(config.password),
    passwordMask: config.password ? maskSecret(config.password) : '',
  }
}

// ---------------------------------------------------------------------------
// WebDAV
// ---------------------------------------------------------------------------

function decodeXml(text) {
  return text
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
}

export function parseDavEntries(xml, basePath) {
  const entries = []
  const responsePattern = /<(?:[A-Za-z0-9_.-]+:)?response\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9_.-]+:)?response>/gi
  let responseMatch
  while ((responseMatch = responsePattern.exec(xml)) !== null) {
    const block = responseMatch[1]
    const hrefMatch = /<(?:[A-Za-z0-9_.-]+:)?href\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9_.-]+:)?href>/i.exec(block)
    if (hrefMatch === null) continue
    const href = decodeXml(hrefMatch[1].trim())
    const rawPath = href.startsWith('http') ? new URL(href).pathname : href
    let decoded
    try {
      decoded = decodeURIComponent(rawPath)
    } catch {
      decoded = rawPath
    }
    const resourceType = /<(?:[A-Za-z0-9_.-]+:)?resourcetype\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9_.-]+:)?resourcetype>/i.exec(block)
    // Koofr (and some other DAV servers) omit the trailing slash on collection hrefs;
    // resourcetype is authoritative, href slash is only the fallback.
    const isDir = decoded.endsWith('/') || (resourceType !== null && /<(?:[A-Za-z0-9_.-]+:)?collection(?:\s|\/|>)/i.test(resourceType[1]))
    const relative = decoded.replace(/\/+$/, '').slice(basePath.length).replace(/^\/+/, '')
    if (relative === '') continue
    const name = relative.slice(relative.lastIndexOf('/') + 1)
    entries.push({ name, path: relative, isDir })
  }
  return entries
}

function pathSegments(relPath) {
  return String(relPath).split('/').filter((segment) => segment !== '')
}

class WebDav {
  constructor(config, signal) {
    this.config = config
    this.baseUrl = joinUrl(config.url, config.remoteRoot)
    this.basePath = new URL(this.baseUrl).pathname.replace(/\/+$/, '')
    this.signal = signal
    this.ensured = new Set()
  }

  absolute(relPath) {
    const segments = pathSegments(relPath).map(encodeURIComponent)
    return segments.length === 0 ? `${this.baseUrl}/` : `${this.baseUrl}/${segments.join('/')}`
  }

  timeoutMsFor(method) {
    // Session logs and private plugin bodies can be many MiB on slow DAV hosts (e.g. Koofr).
    // Keep short metadata probes bounded by timeoutMs, but give body transfers time to finish.
    return method === 'GET' || method === 'PUT'
      ? Math.max(this.config.timeoutMs, TRANSFER_TIMEOUT_MS)
      : this.config.timeoutMs
  }

  timeoutSignal(method) {
    const timeout = AbortSignal.timeout(this.timeoutMsFor(method))
    return this.signal === undefined ? timeout : AbortSignal.any([this.signal, timeout])
  }

  async request(method, relPath, options = {}) {
    const headers = {
      Authorization: `Basic ${Buffer.from(`${this.config.username}:${this.config.password}`).toString('base64')}`,
      ...options.headers,
    }
    try {
      return await fetch(this.absolute(relPath), {
        method,
        headers,
        body: options.body,
        signal: this.timeoutSignal(method),
      })
    } catch (error) {
      if (error?.name === 'TimeoutError') {
        throw new Error(`WebDAV 请求超时（${this.timeoutMsFor(method)}ms）：${method} ${relPath}`)
      }
      if (error?.name === 'AbortError') throw error
      throw new Error(`WebDAV 请求失败：${method} ${relPath} — ${error?.message ?? error}`)
    }
  }

  statusText(response) {
    if (response.status === 401) return '认证失败(401)，请检查用户名/密码'
    if (response.status === 403) return '无权访问(403)，请检查 remoteRoot 或账号权限'
    if (response.status === 404) return '路径不存在(404)'
    return `HTTP ${response.status}`
  }

  async ensureCollection(relPath) {
    // Create remoteRoot itself first: MKCOL on a nested path fails with 409 when its
    // parent collection (the remoteRoot) does not exist yet.
    if (!this.ensured.has('')) {
      const rootResponse = await this.request('MKCOL', '')
      if (![200, 201, 204, 405].includes(rootResponse.status)) {
        throw new Error(`创建远端目录失败 ${this.config.remoteRoot}：${this.statusText(rootResponse)}`)
      }
      this.ensured.add('')
    }
    const segments = pathSegments(relPath)
    for (let index = 0; index < segments.length; index += 1) {
      const partial = segments.slice(0, index + 1).join('/')
      if (this.ensured.has(partial)) continue
      const response = await this.request('MKCOL', partial)
      if (![200, 201, 204, 405].includes(response.status)) {
        throw new Error(`创建远端目录失败 ${partial}：${this.statusText(response)}`)
      }
      this.ensured.add(partial)
    }
  }

  async list(relPath) {
    const response = await this.request('PROPFIND', relPath, {
      headers: { Depth: '1', 'Content-Type': 'application/xml; charset=utf-8' },
      body: '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/></d:prop></d:propfind>',
    })
    if (response.status === 404) return []
    if (response.status === 401 || response.status === 403) {
      throw new Error(`列目录失败 ${relPath}：${this.statusText(response)}`)
    }
    if (response.status !== 207 && !response.ok) {
      throw new Error(`列目录失败 ${relPath}：${this.statusText(response)}`)
    }
    return parseDavEntries(await response.text(), this.basePath)
  }

  async readBody(response, relPath, kind) {
    try {
      return await response[kind]()
    } catch (error) {
      if (error?.name === 'TimeoutError') {
        throw new Error(`WebDAV 下载超时（${this.timeoutMsFor('GET')}ms）：${relPath}`)
      }
      if (error?.name === 'AbortError') throw error
      throw new Error(`WebDAV 下载失败：${relPath} — ${error?.message ?? error}`)
    }
  }

  async getText(relPath) {
    const response = await this.request('GET', relPath)
    if (!response.ok) throw new Error(`下载失败 ${relPath}：${this.statusText(response)}`)
    return this.readBody(response, relPath, 'text')
  }

  async putText(relPath, text, contentType = 'application/octet-stream') {
    const response = await this.request('PUT', relPath, {
      headers: { 'Content-Type': contentType },
      body: text,
    })
    if (![200, 201, 204].includes(response.status)) {
      throw new Error(`上传失败 ${relPath}：${this.statusText(response)}`)
    }
  }

  async getBytes(relPath) {
    const response = await this.request('GET', relPath)
    if (!response.ok) throw new Error(`下载失败 ${relPath}：${this.statusText(response)}`)
    return new Uint8Array(await this.readBody(response, relPath, 'arrayBuffer'))
  }

  /** Whether a remote resource already exists (HEAD; unsupported methods count as missing). */
  async exists(relPath) {
    const response = await this.request('HEAD', relPath)
    return response.ok
  }

  async putBytes(relPath, data, contentType = 'application/octet-stream') {
    // Content-addressed attachment folders may not exist yet; PUT requires the parent collection.
    const parent = pathSegments(relPath).slice(0, -1).join('/')
    if (parent !== '') await this.ensureCollection(parent)
    const response = await this.request('PUT', relPath, {
      headers: { 'Content-Type': contentType },
      body: data,
    })
    if (![200, 201, 204].includes(response.status)) {
      throw new Error(`上传失败 ${relPath}：${this.statusText(response)}`)
    }
  }
}

function joinUrl(base, ...parts) {
  const trimmed = String(base ?? '').replace(/\/+$/, '')
  const tail = parts
    .map((part) => String(part ?? '').replace(/^\/+/, '').replace(/\/+$/, ''))
    .filter((part) => part !== '')
  return tail.length === 0 ? trimmed : `${trimmed}/${tail.join('/')}`
}

// ---------------------------------------------------------------------------
// Session log helpers
// ---------------------------------------------------------------------------

function stripAttachments(value) {
  if (Array.isArray(value)) return value.map(stripAttachments)
  if (value === null || typeof value !== 'object') return value
  if ((value.type === 'image' || value.type === 'file') && value.attachment !== undefined) {
    return { type: 'text', text: value.type === 'image' ? IMAGE_PLACEHOLDER : FILE_PLACEHOLDER }
  }
  const out = {}
  for (const [key, nested] of Object.entries(value)) out[key] = stripAttachments(nested)
  return out
}

function attachmentRefsOf(events) {
  const refs = new Map()
  const visit = (value) => {
    if (Array.isArray(value)) {
      for (const item of value) visit(item)
      return
    }
    if (value === null || typeof value !== 'object') return
    if ((value.type === 'image' || value.type === 'file') && value.attachment && typeof value.attachment === 'object') {
      const attachment = value.attachment
      if (typeof attachment.attachmentId === 'string' && attachment.attachmentId.startsWith('sha256:')) {
        const key = `${value.type}:${attachment.attachmentId}`
        if (!refs.has(key)) refs.set(key, { kind: value.type, ref: attachment })
      }
    }
    for (const nested of Object.values(value)) visit(nested)
  }
  visit(events)
  return [...refs.values()]
}

function attachmentDigestHex(ref) {
  const match = /^sha256:([a-f0-9]{64})$/.exec(String(ref?.attachmentId ?? ''))
  if (match === null) throw new Error(`附件标识无效: ${ref?.attachmentId}`)
  return match[1]
}

function remoteAttachmentPath(ref) {
  const hex = attachmentDigestHex(ref)
  return `${ATTACHMENT_PREFIX}/${hex.slice(0, 2)}/${hex}`
}

function attachmentStore(ctx) {
  const store = ctx.get('attachments')
  if (store === undefined) throw new Error('缺少 attachments 服务，无法同步附件')
  return store
}

async function localAttachmentPath(store, kind, ref) {
  const path = kind === 'image' ? await store.imageHostPath(ref) : await store.fileHostPath(ref)
  if (typeof path !== 'string' || path === '') throw new Error(`附件存储未返回本地路径: ${ref?.attachmentId ?? '?'}`)
  return path
}

async function readAttachmentBytes(store, kind, ref, signal) {
  if (kind === 'image') {
    const stored = await store.readImage(ref, signal)
    return new Uint8Array(stored.data)
  }
  const chunks = []
  for await (const chunk of store.readFileStream(ref, signal)) chunks.push(Buffer.from(chunk))
  return new Uint8Array(Buffer.concat(chunks))
}

async function uploadAttachments(ctx, dav, refs, signal, uploaded) {
  if (refs.length === 0) return 0
  const store = attachmentStore(ctx)
  let count = 0
  for (const { kind, ref } of refs) {
    const remotePath = remoteAttachmentPath(ref)
    if (uploaded.has(remotePath)) continue
    // Attachments are content-addressed and immutable, so an existing remote copy is already correct.
    if (await dav.exists(remotePath)) {
      uploaded.add(remotePath)
      continue
    }
    const data = await readAttachmentBytes(store, kind, ref, signal)
    await dav.putBytes(remotePath, data, 'application/octet-stream')
    uploaded.add(remotePath)
    count += 1
  }
  return count
}

async function downloadAttachments(ctx, dav, refs, signal) {
  if (refs.length === 0) return 0
  const store = attachmentStore(ctx)
  let count = 0
  for (const { kind, ref } of refs) {
    const localPath = await localAttachmentPath(store, kind, ref)
    try {
      await access(localPath)
      continue
    } catch {
      // Missing locally: fetch from the remote content-addressed store below.
    }
    const data = await dav.getBytes(remoteAttachmentPath(ref))
    await mkdir(dirname(localPath), { recursive: true })
    await writeFile(localPath, data)
    // Verify the materialized file is readable through the store (digest/size check).
    try {
      const verify = await readAttachmentBytes(store, kind, ref, signal)
      if (verify.length !== data.length) {
        throw new Error(`期望 ${data.length} 字节，读到 ${verify.length}`)
      }
    } catch (error) {
      throw new Error(`附件校验失败 ${ref.attachmentId}：${error?.message ?? error}`)
    }
    count += 1
  }
  return count
}

function sessionEnvelope(snapshot, events, config, syncMode) {
  return {
    format: FORMAT,
    kind: 'dsh-webdav-sync/session',
    deviceId: config.deviceId,
    deviceName: config.deviceName,
    sessionId: snapshot.session.id,
    createdAt: snapshot.session.createdAt,
    isSeeded: snapshot.session.isSeeded === true,
    agentPreset: snapshot.session.agentPreset,
    syncMode: syncMode === 'files' ? 'files' : 'content',
    eventCount: events.length,
    exportedAt: Date.now(),
  }
}

function serializeSession(snapshot, config, syncMode) {
  const events = syncMode === 'files' ? snapshot.events : snapshot.events.map((event) => stripAttachments(event))
  const lines = [JSON.stringify(sessionEnvelope(snapshot, events, config, syncMode))]
  for (const event of events) lines.push(JSON.stringify(event))
  return `${lines.join('\n')}\n`
}

function parseRemoteSession(text) {
  const lines = text.split('\n').filter((line) => line.trim() !== '')
  if (lines.length === 0) throw new Error('远端会话文件为空')
  const envelope = JSON.parse(lines[0])
  if (envelope?.kind !== 'dsh-webdav-sync/session') throw new Error('远端文件不是本插件导出的会话')
  if (!SUPPORTED_FORMATS.has(envelope.format)) throw new Error(`不支持的远端格式版本 ${envelope.format}`)
  const events = []
  for (const line of lines.slice(1)) {
    try {
      events.push(JSON.parse(line))
    } catch {
      throw new Error('远端会话事件行不是合法 JSON')
    }
  }
  if (envelope.eventCount !== undefined && envelope.eventCount !== events.length) {
    throw new Error(`远端会话事件数不一致：声明 ${envelope.eventCount}，实际 ${events.length}`)
  }
  // format 1 predates syncMode and is always text-only; format 2+ carries it explicitly.
  const syncMode = envelope.syncMode === 'files' ? 'files' : 'content'
  return { envelope, events, syncMode }
}

function eventsEqual(left, right) {
  return JSON.stringify(left) === JSON.stringify(right)
}

function commonPrefixLength(left, right) {
  const limit = Math.min(left.length, right.length)
  for (let index = 0; index < limit; index += 1) {
    if (!eventsEqual(left[index], right[index])) return index
  }
  return limit
}

// ---------------------------------------------------------------------------
// Local session access
// ---------------------------------------------------------------------------

function requireService(ctx, key) {
  const service = ctx.get(key)
  if (service === undefined) throw new Error(`缺少服务 ${key}，无法执行同步`)
  return service
}

function pickDefaultWorkspace(workspaceRegistry) {
  const workspaces = workspaceRegistry.list()
  if (workspaces.length === 0) throw new Error('没有已登记的 DSH 工作区，请在配置中填写 workspacePath')
  const named = workspaces.find((workspace) =>
    workspace.title === 'default-workspace' || workspace.path.replace(/[\\/]+$/, '').endsWith('default-workspace'))
  return named ?? workspaces[0]
}

async function resolveWorkspace(ctx, config, _agentSession) {
  const workspaceRegistry = requireService(ctx, 'workspaceRegistry')
  const pinned = typeof config.workspacePath === 'string' ? config.workspacePath.trim() : ''
  if (pinned !== '') {
    let workspace
    try {
      workspace = await workspaceRegistry.resolveByPath(pinned)
    } catch {
      workspace = undefined
    }
    if (workspace === undefined) throw new Error(`已固定的工作区目录没有登记为 DSH 工作区：${pinned}（请在插件设置里重新填写工作区路径）`)
    return workspace
  }
  // Auto-sync and per-session sync modes only ever apply to the default workspace,
  // regardless of which workspace the current conversation belongs to.
  const workspace = pickDefaultWorkspace(workspaceRegistry)
  // Pin the resolved default workspace by path on first use, so renaming its title later
  // cannot make DSH resolve a different workspace and break session sync.
  if (ctx && typeof ctx.get === 'function') {
    try {
      const file = await readConfigFile()
      if (!file.workspacePath) {
        file.workspacePath = workspace.path
        await writeConfigFile(file)
        config.workspacePath = workspace.path
      }
    } catch {
      // Pinning is best-effort; session sync still works with the resolved workspace.
    }
  }
  return workspace
}

async function readLocalSessions(ctx, workspace, config) {
  const sessionQuery = requireService(ctx, 'sessionQuery')
  const ids = new Set(Array.isArray(workspace.sessionIds) ? workspace.sessionIds : [])
  try {
    const records = await sessionQuery.filterSessions([{ kind: 'cwd', values: [workspace.path] }])
    for (const record of records) ids.add(record.header.id)
  } catch {
    // cwd filter is an optimization; workspace.sessionIds already covers the common case.
  }
  const sessions = []
  const skipped = []
  for (const id of ids) {
    let snapshot
    try {
      snapshot = await sessionQuery.readSession(id)
    } catch (error) {
      skipped.push({ id, reason: `读取失败：${error?.message ?? error}` })
      continue
    }
    if (snapshot.session.origin === 'subagent' && !config.includeSubagents) continue
    sessions.push(snapshot)
  }
  return { sessions, skipped }
}

/** Cheap workspace summary for the settings page: no session event reads. */
export async function workspaceInfo(ctx, config, agentSession) {
  const workspace = await resolveWorkspace(ctx, config, agentSession)
  const ids = new Set(Array.isArray(workspace.sessionIds) ? workspace.sessionIds : [])
  const sessionQuery = ctx.get('sessionQuery')
  if (sessionQuery !== undefined) {
    try {
      const records = await sessionQuery.filterSessions([{ kind: 'cwd', values: [workspace.path] }])
      for (const record of records) ids.add(record.header.id)
    } catch {
      // cwd filter is an optimization over workspace.sessionIds.
    }
  }
  return {
    path: workspace.path,
    title: workspace.title,
    sessionCount: ids.size,
    pinned: typeof config.workspacePath === 'string' && config.workspacePath.trim() !== '',
  }
}

/** Sync-workspace conversations (newest first) with title and mode for the settings picker. */
export async function syncableSessions(ctx, config) {
  const workspace = await resolveWorkspace(ctx, config)
  const sessionQuery = requireService(ctx, 'sessionQuery')
  const ids = []
  const seen = new Set()
  const add = (id) => {
    if (typeof id === 'string' && id !== '' && !seen.has(id)) {
      seen.add(id)
      ids.push(id)
    }
  }
  try {
    const records = await sessionQuery.filterSessions([{ kind: 'cwd', values: [workspace.path] }])
    for (const record of records) add(record.header.id)
  } catch {
    // Fall back to the workspace's registered ids when the cwd filter is unavailable.
  }
  for (const id of Array.isArray(workspace.sessionIds) ? workspace.sessionIds : []) add(id)
  const modes = await readSessionModes()
  const results = await sessionQuery.readTitleSnapshots(ids)
  const sessions = []
  for (const result of results) {
    if (!result || result.status !== 'fulfilled') continue
    const header = result.value.session
    if (header.origin === 'subagent' && !config.includeSubagents) continue
    const title = result.value.title && typeof result.value.title.title === 'string' ? result.value.title.title : ''
    sessions.push({ id: header.id, title, createdAt: header.createdAt, mode: effectiveSessionMode(modes, header.id) })
  }
  return sessions
}

function samePath(left, right) {
  const normalize = (value) => String(value ?? '').replace(/[\\/]+$/, '').replace(/\\/g, '/').toLowerCase()
  return normalize(left) === normalize(right)
}

/** Whether a session belongs to the sync workspace (default workspace by default). */
function sessionBelongsToWorkspace(workspace, sessionId) {
  const ids = Array.isArray(workspace.sessionIds) ? workspace.sessionIds : []
  return ids.includes(sessionId)
}

export async function sessionModeInfo(ctx, config, sessionId) {
  if (typeof sessionId !== 'string' || sessionId.trim() === '') throw new Error('缺少 sessionId')
  const workspace = await resolveWorkspace(ctx, config)
  const modes = await readSessionModes()
  const mode = effectiveSessionMode(modes, sessionId)
  let allowed = sessionBelongsToWorkspace(workspace, sessionId)
  if (!allowed) {
    try {
      const snapshot = await requireService(ctx, 'sessionQuery').readSession(sessionId)
      allowed = samePath(snapshot.session.cwd, workspace.path)
    } catch {
      allowed = false
    }
  }
  return { sessionId, allowed, mode: allowed ? mode : 'off', workspace: { title: workspace.title, path: workspace.path } }
}

/** Toggle a single session's sync mode; only sessions of the sync workspace are allowed. */
export async function actionSetSessionMode(ctx, config, sessionId, mode) {
  const normalized = String(mode)
  if (!SESSION_MODES.has(normalized)) throw new Error(`未知同步模式: ${normalized}，可选 off|content|files`)
  const info = await sessionModeInfo(ctx, config, sessionId)
  if (!info.allowed) throw new Error('只有默认工作区里的对话可以开启 WebDAV 同步')
  await writeSessionMode(sessionId, normalized)
  return { sessionId, mode: normalized, allowed: true }
}

function modeLabel(mode) {
  return mode === 'files' ? '包括文件' : mode === 'content' ? '仅内容' : '关闭'
}

// ---------------------------------------------------------------------------
// Plugin sync (repository URL when there is one, otherwise an uploaded body)
// ---------------------------------------------------------------------------

export function pluginModesFile() {
  return join(dshHome(), 'webdav-sync', 'plugins.json')
}

/** Explicit plugin sync overrides; absent plugins default to enabled. */
export async function readPluginModes() {
  const raw = await readJsonFile(pluginModesFile())
  const map = {}
  const source = raw?.plugins !== undefined ? raw.plugins : raw
  if (source && typeof source === 'object' && !Array.isArray(source)) {
    for (const [name, enabled] of Object.entries(source)) {
      if (typeof name === 'string' && name !== '' && typeof enabled === 'boolean') map[name] = enabled
    }
  }
  return map
}

async function writePluginMode(name, enabled) {
  const map = await readPluginModes()
  map[name] = Boolean(enabled)
  await writeJsonFile(pluginModesFile(), { format: 1, plugins: map })
  return Boolean(enabled)
}

let cachedSelfName
async function selfPluginName() {
  if (cachedSelfName !== undefined) return cachedSelfName
  try {
    const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
    cachedSelfName = typeof manifest.name === 'string' && manifest.name !== '' ? manifest.name : '@local/dsh-webdav-sync'
  } catch {
    cachedSelfName = '@local/dsh-webdav-sync'
  }
  return cachedSelfName
}

/** Normalise package.json `repository` (or a git spec) to a plain https URL. */
function normalizeRepository(value) {
  let url = ''
  if (typeof value === 'string') url = value
  else if (value && typeof value === 'object' && typeof value.url === 'string') url = value.url
  url = url.trim()
  if (url === '') return ''
  url = url
    .replace(/^git\+/, '')
    .replace(/^git:\/\//, 'https://')
    .replace(/^ssh:\/\/git@/, 'https://')
    .replace(/^git@([^:]+):/, 'https://$1/')
    .replace(/^github:/, 'https://github.com/')
  url = url.replace(/\.git($|[?#])/, '$1').replace(/\/+$/, '')
  return url
}

function isGitSource(spec) {
  return /^(git\+|git:|git@|github:)/.test(spec) || /^https?:\/\/.+\.git(#.*)?$/.test(spec)
}

function isRegistrySource(spec) {
  return spec !== '' && !spec.startsWith('link:') && !spec.startsWith('file:') && !isGitSource(spec)
}

/** Stable directory name for a plugin name on the remote (scope chars are not path safe). */
function encodedPluginName(name) {
  const safe = String(name).replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 80)
  return `${safe}-${createHash('sha1').update(String(name)).digest('hex').slice(0, 8)}`
}

async function findPluginDirectory(ctx, bundle) {
  const source = typeof bundle.source === 'string' ? bundle.source : ''
  if (source.startsWith('link:') || source.startsWith('file:')) {
    const path = source.slice(5)
    if (path !== '') {
      try {
        await access(join(path, 'package.json'))
        return resolvePath(path)
      } catch {
        // fall through to the profile node_modules lookup
      }
    }
  }
  const candidates = []
  const profileContext = ctx.get('profileContext')
  if (profileContext && typeof profileContext.dir === 'string' && profileContext.dir !== '') {
    candidates.push(join(profileContext.dir, 'node_modules', ...String(bundle.name).split('/')))
  }
  if (process.env.DSH_PROFILE_DIR) {
    candidates.push(join(process.env.DSH_PROFILE_DIR, 'node_modules', ...String(bundle.name).split('/')))
  }
  for (const candidate of candidates) {
    try {
      await access(join(candidate, 'package.json'))
      return candidate
    } catch {
      // try the next candidate
    }
  }
  try {
    const profiles = await readdir(join(dshHome(), 'profiles'), { withFileTypes: true })
    for (const entry of profiles) {
      if (!entry.isDirectory()) continue
      const candidate = join(dshHome(), 'profiles', entry.name, 'node_modules', ...String(bundle.name).split('/'))
      try {
        await access(join(candidate, 'package.json'))
        return candidate
      } catch {
        // try the next profile
      }
    }
  } catch {
    // no profiles directory
  }
  return undefined
}

/**
 * Describe every profile-installed plugin (excluding this plugin itself).
 * kind 'repo' carries a repository URL; kind 'upload' has no repository and ships its files.
 */
export async function installedPlugins(ctx) {
  const pluginManager = ctx.get('pluginManager')
  if (pluginManager === undefined || typeof pluginManager.listBundles !== 'function') {
    return { plugins: [], error: '缺少 pluginManager 服务，无法读取已安装插件' }
  }
  let bundles
  try {
    bundles = await pluginManager.listBundles()
  } catch (error) {
    return { plugins: [], error: `读取插件列表失败：${error?.message ?? error}` }
  }
  const selfName = await selfPluginName()
  const plugins = []
  for (const bundle of bundles) {
    if (bundle.installed !== true) continue
    if (bundle.name === selfName) continue
    const directory = await findPluginDirectory(ctx, bundle)
    let manifest = {}
    if (directory !== undefined) manifest = (await readJsonFile(join(directory, 'package.json'))) ?? {}
    const version = bundle.version ?? manifest.version ?? ''
    const source = typeof bundle.source === 'string' ? bundle.source : ''
    const repo = normalizeRepository(manifest.repository) || (isGitSource(source) ? normalizeRepository(source) : '')
    const kind = repo !== '' ? 'repo' : 'upload'
    let install = ''
    if (kind === 'repo') {
      if (isRegistrySource(source) && version !== '') install = `${bundle.name}@${version}`
      else if (isGitSource(source)) install = source
      else install = repo
    }
    plugins.push({
      name: bundle.name,
      version,
      kind,
      repo,
      install,
      source,
      description: typeof bundle.description === 'string'
        ? bundle.description
        : (typeof manifest.description === 'string' ? manifest.description : ''),
      directory: directory ?? '',
      bundleEnabled: bundle.enabled !== false,
    })
  }
  plugins.sort((left, right) => left.name.localeCompare(right.name))
  return { plugins, error: null }
}

/** Serialisable plugin list for the settings page (never exposes local paths). */
export async function pluginState(ctx) {
  const modes = await readPluginModes()
  const catalog = await installedPlugins(ctx)
  return {
    plugins: catalog.plugins.map((plugin) => ({
      name: plugin.name,
      version: plugin.version,
      kind: plugin.kind,
      repo: plugin.repo,
      install: plugin.install,
      description: plugin.description,
      enabled: modes[plugin.name] !== false,
    })),
    pluginsError: catalog.error ?? null,
  }
}

/** Toggle one installed plugin's "allow sync" switch (off by default). */
export async function actionSetPluginMode(ctx, name, enabled) {
  if (typeof name !== 'string' || name.trim() === '') throw new Error('缺少插件名')
  const catalog = await installedPlugins(ctx)
  if (catalog.error) throw new Error(catalog.error)
  if (!catalog.plugins.some((plugin) => plugin.name === name)) throw new Error(`不是本机已安装的插件: ${name}`)
  const normalized = enabled === true
  await writePluginMode(name, normalized)
  return { name, enabled: normalized }
}

const PLUGIN_SKIP_NAMES = new Set(['.git', 'node_modules', '.ds_store', 'thumbs.db', '.env', '.npmrc'])

function skipPluginEntry(name) {
  const lower = name.toLowerCase()
  if (PLUGIN_SKIP_NAMES.has(lower)) return true
  if (lower.startsWith('.env.')) return true
  if (lower.endsWith('.log') || lower.endsWith('.tmp')) return true
  if (lower.endsWith('.pem') || lower.endsWith('.key')) return true
  return false
}

/** Walk a plugin directory, skipping dependencies, VCS data and obvious secret files. */
async function collectPluginFiles(root) {
  const files = []
  let bytes = 0
  const walk = async (dir, prefix) => {
    const entries = await readdir(dir, { withFileTypes: true })
    entries.sort((left, right) => left.name.localeCompare(right.name))
    for (const entry of entries) {
      if (entry.isSymbolicLink() || skipPluginEntry(entry.name)) continue
      const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        await walk(full, rel)
        continue
      }
      if (!entry.isFile()) continue
      if (files.length >= PLUGIN_MAX_FILES) throw new Error(`插件文件超过 ${PLUGIN_MAX_FILES} 个，未上传`)
      const info = await stat(full)
      bytes += info.size
      if (bytes > PLUGIN_MAX_BYTES) throw new Error(`插件文件超过 ${Math.round(PLUGIN_MAX_BYTES / 1024 / 1024)} MiB，未上传`)
      files.push({ rel, size: info.size, full })
    }
  }
  await walk(root, '')
  return { files, bytes }
}

async function pluginDirectoryHash(root) {
  const { files } = await collectPluginFiles(root)
  const digest = createHash('sha256')
  for (const file of files) {
    digest.update(file.rel)
    digest.update('\0')
    digest.update(await readFile(file.full))
    digest.update('\0')
  }
  return `sha256:${digest.digest('hex')}`
}

/** Upload the plugins enabled in plugins.json to this device's namespace. */
async function exportPlugins(ctx, config, dav) {
  const modes = await readPluginModes()
  const catalog = await installedPlugins(ctx)
  if (catalog.error) throw new Error(catalog.error)
  const deviceDir = `devices/${config.deviceId}`
  const entries = []
  const failures = []
  let repoCount = 0
  let uploadCount = 0
  let fileCount = 0
  let bytes = 0
  for (const plugin of catalog.plugins) {
    if (modes[plugin.name] === false) continue
    try {
      if (plugin.kind === 'repo') {
        entries.push({
          name: plugin.name,
          version: plugin.version,
          kind: 'repo',
          repo: plugin.repo,
          install: plugin.install || plugin.repo,
          ...(plugin.description ? { description: plugin.description } : {}),
        })
        repoCount += 1
        continue
      }
      if (plugin.directory === '') throw new Error('找不到插件目录')
      const { files, bytes: totalBytes } = await collectPluginFiles(plugin.directory)
      const remoteDir = `${deviceDir}/${PLUGIN_PREFIX}/${encodedPluginName(plugin.name)}`
      const manifestFiles = []
      const digest = createHash('sha256')
      for (const file of files) {
        const data = await readFile(file.full)
        digest.update(file.rel)
        digest.update('\0')
        digest.update(data)
        digest.update('\0')
        await dav.putBytes(`${remoteDir}/${file.rel}`, data, 'application/octet-stream')
        manifestFiles.push({ path: file.rel, size: file.size })
        fileCount += 1
        bytes += file.size
      }
      entries.push({
        name: plugin.name,
        version: plugin.version,
        kind: 'upload',
        ...(plugin.description ? { description: plugin.description } : {}),
        contentHash: `sha256:${digest.digest('hex')}`,
        files: manifestFiles,
        fileCount: manifestFiles.length,
        bytes: totalBytes,
      })
      uploadCount += 1
    } catch (error) {
      failures.push(`${plugin.name}: ${error?.message ?? error}`)
    }
  }
  const manifest = {
    format: PLUGIN_FORMAT,
    kind: PLUGIN_MANIFEST_KIND,
    deviceId: config.deviceId,
    deviceName: config.deviceName,
    exportedAt: Date.now(),
    plugins: entries,
  }
  // Always write the manifest (even an empty one) so disabling every plugin clears the remote list.
  await dav.putText(`${deviceDir}/plugins.json`, `${JSON.stringify(manifest, null, 2)}\n`, 'application/json')
  return { exported: entries.length, repo: repoCount, upload: uploadCount, files: fileCount, bytes, failed: failures.length, failures }
}

async function collectRemotePluginManifests(config, dav) {
  const devices = (await dav.list('devices')).filter((entry) => entry.isDir && entry.name !== config.deviceId)
  const manifests = []
  for (const device of devices) {
    try {
      const files = await dav.list(device.path)
      const manifestFile = files.find((entry) => !entry.isDir && entry.name === 'plugins.json')
      if (manifestFile === undefined) continue
      const manifest = JSON.parse((await dav.getText(manifestFile.path)).replace(/^\uFEFF/, ''))
      if (manifest?.kind !== PLUGIN_MANIFEST_KIND || !Array.isArray(manifest.plugins)) {
        throw new Error('不是本插件导出的插件清单')
      }
      manifests.push({ device: device.name, exportedAt: typeof manifest.exportedAt === 'number' ? manifest.exportedAt : 0, plugins: manifest.plugins })
    } catch (error) {
      manifests.push({ device: device.name, exportedAt: 0, plugins: [], error: `读取远端插件清单失败(${device.name})：${error?.message ?? error}` })
    }
  }
  return manifests
}

function safeRelativePath(rel) {
  if (typeof rel !== 'string' || rel === '' || rel.startsWith('/') || rel.includes('\\')) return false
  return !rel.split('/').some((segment) => segment === '' || segment === '.' || segment === '..')
}

function isManagedPluginDirectory(directory) {
  const root = resolvePath(dshHome(), 'webdav-sync', PLUGIN_IMPORT_DIR).replace(/[\\/]+$/, '').toLowerCase()
  const normalized = resolvePath(directory).replace(/[\\/]+$/, '').toLowerCase()
  return normalized.startsWith(`${root}\\`) || normalized.startsWith(`${root}/`)
}

/** Install missing remote plugins and refresh sync-managed uploaded plugins whose files changed. */
async function importRemotePlugins(ctx, config, dav, signal, dryRun) {
  const lines = []
  const counts = { candidates: 0, installed: 0, updated: 0, present: 0, failed: 0 }
  let manifests
  try {
    manifests = await collectRemotePluginManifests(config, dav)
  } catch (error) {
    return { lines: [`插件: 读取远端插件清单失败 — ${error?.message ?? error}`], counts }
  }
  for (const manifest of manifests) if (manifest.error) lines.push(`插件: ${manifest.error}`)
  // Follow the most recently exported device manifest instead of resurrecting plugins
  // from an old device's stale namespace.
  const latest = manifests
    .filter((manifest) => !manifest.error)
    .sort((left, right) => (right.exportedAt ?? 0) - (left.exportedAt ?? 0))[0]
  const candidates = new Map()
  for (const plugin of latest?.plugins ?? []) {
    if (typeof plugin?.name !== 'string' || plugin.name === '') continue
    candidates.set(plugin.name, { ...plugin, device: latest.device, exportedAt: latest.exportedAt ?? 0 })
  }
  counts.candidates = candidates.size
  if (candidates.size === 0) return { lines, counts }

  const catalog = await installedPlugins(ctx)
  if (catalog.error) {
    return { lines: [...lines, `插件: ${catalog.error}`], counts: { ...counts, candidates: candidates.size } }
  }
  const localByName = new Map(catalog.plugins.map((plugin) => [plugin.name, plugin]))
  const localModes = await readPluginModes()
  const items = []
  for (const plugin of candidates.values()) {
    if (localModes[plugin.name] === false) continue
    const local = localByName.get(plugin.name)
    const kind = plugin.kind === 'repo' ? 'repo' : 'upload'
    const contentHash = typeof plugin.contentHash === 'string' && /^sha256:[0-9a-f]{64}$/.test(plugin.contentHash) ? plugin.contentHash : ''
    let state = local === undefined ? 'install' : 'present'
    if (local !== undefined && local.kind === 'upload' && kind === 'upload' && contentHash !== '' && local.directory !== '' && isManagedPluginDirectory(local.directory)) {
      try {
        if (await pluginDirectoryHash(local.directory) !== contentHash) state = 'update'
      } catch {
        // A local read error must never replace a working installed plugin.
      }
    }
    items.push({
      name: plugin.name,
      version: typeof plugin.version === 'string' ? plugin.version : '',
      kind,
      repo: typeof plugin.repo === 'string' ? plugin.repo : '',
      install: typeof plugin.install === 'string' ? plugin.install : '',
      device: plugin.device,
      files: Array.isArray(plugin.files) ? plugin.files : [],
      contentHash,
      localDirectory: local?.directory ?? '',
      bundleEnabled: local?.bundleEnabled !== false,
      state,
    })
  }
  const plannedInstalls = items.filter((item) => item.state === 'install').length
  const plannedUpdates = items.filter((item) => item.state === 'update').length
  counts.present = items.filter((item) => item.state === 'present').length

  const describe = (item) => (item.kind === 'repo'
    ? `${item.name}${item.version ? ` ${item.version}` : ''} — 仓库 ${item.repo || item.install}`
    : `${item.name}${item.version ? ` ${item.version}` : ''} — 上传文件 ${item.files.length} 个`)

  if (dryRun) {
    lines.push(`插件同步(预演): 远端 ${counts.candidates} 个（将安装 ${plannedInstalls}，将更新 ${plannedUpdates}，本机已有 ${counts.present}）`)
    for (const item of items) {
      if (item.state === 'install') lines.push(`  将安装: ${describe(item)}`)
      else if (item.state === 'update') lines.push(`  将更新: ${describe(item)}`)
      else lines.push(`  已安装(跳过): ${item.name}`)
    }
    return { lines, counts }
  }

  const pluginManager = ctx.get('pluginManager')
  if (pluginManager === undefined || typeof pluginManager.installBundle !== 'function') {
    return { lines: [...lines, '插件: 缺少 pluginManager 服务，无法安装远端插件'], counts: { ...counts, failed: counts.failed + plannedInstalls + plannedUpdates } }
  }

  const failures = []
  for (const item of items) {
    if (item.state === 'present') continue
    try {
      let spec = item.install || item.repo
      if (item.kind === 'upload') {
        if (!Array.isArray(item.files) || item.files.length === 0) throw new Error('远端插件清单缺少文件列表')
        if (item.files.length > PLUGIN_MAX_FILES) throw new Error('远端插件文件数量超过限制')
        const suffix = item.state === 'update' ? `-${item.contentHash.slice(7, 19)}` : ''
        const dir = join(dshHome(), 'webdav-sync', PLUGIN_IMPORT_DIR, `${encodedPluginName(item.name)}${suffix}`)
        await rm(dir, { recursive: true, force: true })
        await mkdir(dir, { recursive: true })
        let total = 0
        for (const file of item.files) {
          const rel = String(file?.path ?? '')
          if (!safeRelativePath(rel)) throw new Error(`非法文件路径: ${rel}`)
          const data = await dav.getBytes(`devices/${item.device}/${PLUGIN_PREFIX}/${encodedPluginName(item.name)}/${rel}`)
          total += data.length
          if (total > PLUGIN_MAX_BYTES) throw new Error('远端插件文件超过大小限制')
          const target = join(dir, ...rel.split('/'))
          await mkdir(dirname(target), { recursive: true })
          await writeFile(target, data)
        }
        if (item.contentHash !== '' && await pluginDirectoryHash(dir) !== item.contentHash) {
          throw new Error('下载校验失败：插件文件与远端清单不一致')
        }
        const manifest = await readJsonFile(join(dir, 'package.json'))
        if (!manifest || typeof manifest.name !== 'string') throw new Error('下载的插件缺少 package.json')
        if (manifest.name !== item.name) throw new Error(`下载的插件名称不一致: ${manifest.name} ≠ ${item.name}`)
        spec = dir
      }
      if (!spec) throw new Error('远端清单缺少安装地址')
      let result
      if (item.state === 'update') {
        if (typeof pluginManager.removeBundle !== 'function') throw new Error('当前插件管理器不支持更新已安装插件')
        const removal = await pluginManager.removeBundle(item.name)
        if (removal && removal.application === 'failed') {
          throw new Error(removal.error?.diagnostic || removal.error?.code || '卸载旧版本失败')
        }
        try {
          result = await pluginManager.installBundle(spec, { enabled: item.bundleEnabled })
          if (result && result.application === 'failed') {
            throw new Error(result.error?.diagnostic || result.error?.code || '更新失败')
          }
        } catch (error) {
          if (item.localDirectory !== '') {
            try {
              const restored = await pluginManager.installBundle(item.localDirectory, { enabled: item.bundleEnabled })
              if (restored && restored.application === 'failed') {
                throw new Error(restored.error?.diagnostic || restored.error?.code || '旧版本恢复失败')
              }
            } catch (restoreError) {
              throw new Error(`${error?.message ?? error}；旧版本恢复失败：${restoreError?.message ?? restoreError}`)
            }
          }
          throw error
        }
        counts.updated += 1
        const effect = result && result.application === 'restart-required' ? '（重启 DSH 后生效）' : ''
        lines.push(`  已更新: ${item.name}${item.version ? ` ${item.version}` : ''}${effect}`)
      } else {
        result = await pluginManager.installBundle(spec, { enabled: true })
        if (result && result.application === 'failed') {
          throw new Error(result.error?.diagnostic || result.error?.code || '安装失败')
        }
        counts.installed += 1
        const effect = result && result.application === 'restart-required' ? '（重启 DSH 后生效）' : ''
        lines.push(`  已安装: ${item.name}${item.version ? ` ${item.version}` : ''}${effect}`)
      }
      if (result && Array.isArray(result.pendingBuilds) && result.pendingBuilds.length > 0) {
        lines.push(`    待批准构建脚本: ${result.pendingBuilds.join(', ')}`)
      }
    } catch (error) {
      counts.failed += 1
      failures.push(`${item.name}: ${error?.message ?? error}`)
    }
  }
  lines.push(`插件同步: 安装 ${counts.installed} 个，更新 ${counts.updated} 个，已存在 ${counts.present} 个${counts.failed > 0 ? `，失败 ${counts.failed} 个` : ''}`)
  if (failures.length > 0) lines.push(...failures.map((item) => `  安装/更新失败: ${item}`))
  return { lines, counts }
}

/**
 * Remote plugins offered by OTHER devices, annotated with local install state.
 * Read-only: used by the settings page's "远端插件" list.
 */
export async function remotePluginList(ctx, config, signal) {
  if (!config.url) throw new Error('尚未配置 WebDAV 地址，请先在设置页填写地址')
  const dav = new WebDav(config, signal)
  const manifests = await collectRemotePluginManifests(config, dav)
  const catalog = await installedPlugins(ctx)
  if (catalog.error) throw new Error(catalog.error)
  const installedNames = new Set(catalog.plugins.map((plugin) => plugin.name))
  const latest = manifests
    .filter((manifest) => !manifest.error)
    .sort((left, right) => (right.exportedAt ?? 0) - (left.exportedAt ?? 0))[0]
  const plugins = (latest?.plugins ?? [])
    .filter((plugin) => typeof plugin?.name === 'string' && plugin.name !== '')
    .map((plugin) => ({
      name: plugin.name,
      version: typeof plugin.version === 'string' ? plugin.version : '',
      kind: plugin.kind === 'repo' ? 'repo' : 'upload',
      repo: typeof plugin.repo === 'string' ? plugin.repo : '',
      install: typeof plugin.install === 'string' ? plugin.install : '',
      device: latest.device,
      installed: installedNames.has(plugin.name),
    })).sort((a, b) => (Number(a.installed) - Number(b.installed)) || a.name.localeCompare(b.name))
  return { plugins, errors: manifests.filter((manifest) => manifest.error).map((manifest) => manifest.error) }
}

/** Plugin-only import: install every remote plugin that is not installed on this device. */
export async function actionImportPlugins(ctx, config, signal, dryRun) {
  if (!config.url) throw new Error('尚未配置 WebDAV 地址，请先在设置页填写地址')
  const dav = new WebDav(config, signal)
  const result = await importRemotePlugins(ctx, config, dav, signal, dryRun)
  const lines = [
    dryRun ? '插件导入预演(dryRun=true，未写入)' : '插件导入完成',
    `远端: ${dav.baseUrl}`,
    `本机设备: ${config.deviceName} (${config.deviceId})`,
  ]
  if (result.counts.candidates === 0 && result.lines.length === 0) lines.push('远端没有可导入的插件：其它设备还没有开启“插件同步”并导出。')
  lines.push(...result.lines)
  return { text: lines.join('\n'), counts: result.counts }
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

export function describeConfig(config) {
  const interval = normalizeIntervalMinutes(config.autoSyncIntervalMinutes)
  return [
    `远端地址: ${config.url || '(未设置)'}`,
    `远端根目录: ${config.remoteRoot}`,
    `用户名: ${config.username || '(未设置)'}`,
    `密码: ${maskSecret(config.password)}`,
    `设备: ${config.deviceName} (${config.deviceId})`,
    `超时: ${config.timeoutMs}ms`,
    `自动同步: ${interval > 0 ? `每 ${interval} 分钟` : '已关闭'}`,
    `工作区(固定): ${config.workspacePath && config.workspacePath.trim() !== '' ? config.workspacePath : '(未固定，使用自动识别的默认工作区)'}`,
    `配置文件: ${configFile()}`,
  ].join('\n')
}

export async function actionStatus(ctx, config, signal, agentSession) {
  const workspace = await resolveWorkspace(ctx, config, agentSession)
  const { sessions, skipped } = await readLocalSessions(ctx, workspace, config)
  const modes = await readSessionModes()
  const contentCount = sessions.filter((snapshot) => effectiveSessionMode(modes, snapshot.session.id) === 'content').length
  const filesCount = sessions.filter((snapshot) => effectiveSessionMode(modes, snapshot.session.id) === 'files').length
  const autoSync = await autoSyncStatus(config)
  const lines = [describeConfig(config), '', `工作区: ${workspace.title} — ${workspace.path}`, `工作区会话: ${sessions.length} 个`]
  lines.push(`已开启同步: ${contentCount + filesCount} 个 (仅内容 ${contentCount}，包括文件 ${filesCount})`)
  if (contentCount + filesCount === 0) lines.push('  当前所有对话都关闭了同步：在「设置 → 同步 → 对话同步」里开启需要同步的对话。')
  if (skipped.length > 0) lines.push(`跳过(读取失败): ${skipped.length} 个`)
  try {
    const catalog = await installedPlugins(ctx)
    if (catalog.error) {
      lines.push(`插件同步: ${catalog.error}`)
    } else {
      const pluginModes = await readPluginModes()
      const enabledPlugins = catalog.plugins.filter((plugin) => pluginModes[plugin.name] !== false)
      lines.push(enabledPlugins.length === 0
        ? `插件同步: 已开启 0 个（共 ${catalog.plugins.length} 个已安装插件，可在「设置 → 同步 → 插件同步」里开启）`
        : `插件同步: 已开启 ${enabledPlugins.length} 个 (${enabledPlugins.map((plugin) => `${plugin.name}[${plugin.kind === 'repo' ? '仓库' : '上传'}]`).join(', ')})`)
    }
  } catch (error) {
    lines.push(`插件同步: 读取失败 — ${error?.message ?? error}`)
  }
  if (autoSync.enabled) {
    lines.push(`自动同步: 每 ${autoSync.intervalMinutes} 分钟${autoSync.lastRunAt === null ? '（尚未运行）' : `，上次 ${new Date(autoSync.lastRunAt).toLocaleString()} ${autoSync.lastOk ? '成功' : '失败'}${autoSync.lastSummary ? ` — ${autoSync.lastSummary}` : ''}${autoSync.lastError ? ` — ${autoSync.lastError}` : ''}`}`)
  } else {
    lines.push('自动同步: 已关闭')
  }
  lines.push('', '提示: 用 action=test 测试远端连通性，action=sync 做一次双向同步(dryRun 默认 true)。')
  return { text: lines.join('\n'), workspace: { path: workspace.path, title: workspace.title, sessionCount: sessions.length }, skipped }
}

/** Friendly hint when "服务器地址" looks like a code repository URL instead of a WebDAV endpoint. */
function repoUrlHint(url) {
  try {
    const host = new URL(url).hostname.toLowerCase()
    if (host === 'github.com' || host.endsWith('.github.com') || host === 'gitee.com' || host === 'gitlab.com' || host.endsWith('.gitlab.com')) {
      return '这个地址看起来是代码仓库地址，不是 WebDAV 服务地址。请在“服务器地址”里填 WebDAV 服务地址（例如 https://dav.example.com/dav/）。插件仓库地址由“插件同步”自动读取，不需要填在这里。'
    }
  } catch {
    return '这个地址不是合法 URL，请在“服务器地址”里填 WebDAV 服务地址（例如 https://dav.example.com/dav/）。'
  }
  return ''
}

export async function actionTest(ctx, config, signal) {
  if (!config.url) throw new Error('尚未配置 WebDAV 地址，请先在设置页填写地址')
  const hint = repoUrlHint(config.url)
  if (hint !== '') throw new Error(`远端连接失败：${hint}`)
  const dav = new WebDav(config, signal)
  const response = await dav.request('PROPFIND', '', {
    headers: { Depth: '0' },
    body: '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/></d:prop></d:propfind>',
  })
  if (response.status === 401 || response.status === 403) throw new Error(`远端连接失败：${dav.statusText(response)}`)
  if (response.status === 404) throw new Error(`远端连接失败：根路径不存在(404) ${dav.baseUrl}`)
  if (!response.ok && response.status !== 207) throw new Error(`远端连接失败：${dav.statusText(response)}`)
  return { text: `远端连接正常: ${dav.baseUrl} (HTTP ${response.status})\n${describeConfig(config)}`, ok: true }
}

export async function actionConfigure(ctx, config, args) {
  const next = { ...(await readConfigFile()) }
  for (const field of ['url', 'username', 'password', 'remoteRoot']) {
    if (typeof args[field] === 'string' && args[field] !== '') next[field] = args[field]
  }
  if (typeof args.timeoutMs === 'number' && args.timeoutMs > 0) next.timeoutMs = args.timeoutMs
  if (args.autoSyncIntervalMinutes !== undefined) {
    const interval = Number(args.autoSyncIntervalMinutes)
    if (Number.isFinite(interval) && interval >= 0) next.autoSyncIntervalMinutes = Math.round(interval)
  }
  if (args.password === '') delete next.password
  if (args.clearPassword === true) delete next.password
  if (typeof args.url === 'string') next.url = args.url.trim()
  // Empty string is an explicit "reset to default" for these two fields.
  for (const field of ['workspacePath', 'deviceName']) {
    if (typeof args[field] !== 'string') continue
    const value = args[field].trim()
    if (value === '') delete next[field]
    else next[field] = value
  }
  // Pin the sync workspace explicitly. An empty value means "detect the default workspace
  // now and save its path", so a later title rename cannot change which workspace is synced.
  if (typeof next.workspacePath !== 'string' || next.workspacePath.trim() === '') {
    try {
      const registry = ctx && typeof ctx.get === 'function' ? ctx.get('workspaceRegistry') : undefined
      if (registry !== undefined) next.workspacePath = pickDefaultWorkspace(registry).path
    } catch {
      // Leaving it unpinned is still workable: resolveWorkspace retries detection on use.
    }
  }
  await writeConfigFile(next)
  const reloaded = await loadConfig({})
  const hint = repoUrlHint(reloaded.url)
  return `配置已保存到 ${configFile()}\n\n${describeConfig(reloaded)}${hint !== '' ? `\n\n⚠ ${hint}` : ''}`
}

export async function actionExport(ctx, config, signal, agentSession, dryRun = false) {
  if (!config.url) throw new Error('尚未配置 WebDAV 地址，请先在设置页填写地址')
  const workspace = await resolveWorkspace(ctx, config, agentSession)
  const { sessions, skipped } = await readLocalSessions(ctx, workspace, config)
  const modes = await readSessionModes()
  const dav = new WebDav(config, signal)
  const deviceDir = `devices/${config.deviceId}`
  if (!dryRun) {
    await dav.ensureCollection(deviceDir)
    await dav.ensureCollection(`${deviceDir}/sessions`)
  }

  const lines = [`${dryRun ? '导出预演(dryRun=true，未写入)' : '导出到'} ${dav.baseUrl}`, `工作区: ${workspace.path}`]
  let exported = 0
  let unchanged = 0
  let disabled = 0
  let bytes = 0
  let attachments = 0
  const failures = []
  const uploaded = new Set()
  const priorState = await readSyncState()
  const exportedSessions = priorState && typeof priorState.exportedSessions === 'object' && priorState.exportedSessions !== null
    ? { ...priorState.exportedSessions }
    : {}
  for (const snapshot of sessions) {
    const id = snapshot.session.id
    const mode = effectiveSessionMode(modes, id)
    if (mode === 'off') {
      disabled += 1
      continue
    }
    try {
      const eventCount = snapshot.events.length
      const hash = createHash('sha256').update(JSON.stringify(snapshot.events)).digest('hex')
      const cached = exportedSessions[id]
      // Compare content, not just event count: an edited/regenerated turn can have the same count.
      if (cached && cached.base === dav.baseUrl && cached.mode === mode && cached.hash === hash) {
        unchanged += 1
        continue
      }
      if (dryRun) {
        exported += 1
        bytes += Buffer.byteLength(serializeSession(snapshot, config, mode))
        continue
      }
      if (mode === 'files') {
        attachments += await uploadAttachments(ctx, dav, attachmentRefsOf(snapshot.events), signal, uploaded)
      }
      const body = serializeSession(snapshot, config, mode)
      await dav.putText(`${deviceDir}/sessions/${id}.jsonl`, body, 'application/jsonl')
      exportedSessions[id] = { base: dav.baseUrl, mode, eventCount, hash }
      exported += 1
      bytes += Buffer.byteLength(body)
    } catch (error) {
      failures.push(`${id}: ${error?.message ?? error}`)
    }
  }
  let pluginSummary
  if (dryRun) {
    const catalog = await installedPlugins(ctx)
    if (catalog.error) {
      pluginSummary = { exported: 0, repo: 0, upload: 0, files: 0, bytes: 0, failed: 1, failures: [catalog.error] }
    } else {
      const pluginModes = await readPluginModes()
      const chosen = catalog.plugins.filter((plugin) => pluginModes[plugin.name] !== false)
      pluginSummary = {
        exported: chosen.length,
        repo: chosen.filter((plugin) => plugin.kind === 'repo').length,
        upload: chosen.filter((plugin) => plugin.kind === 'upload').length,
        files: 0,
        bytes: 0,
        failed: 0,
        failures: [],
      }
    }
  } else {
    try {
      pluginSummary = await exportPlugins(ctx, config, dav)
    } catch (error) {
      pluginSummary = { exported: 0, repo: 0, upload: 0, files: 0, bytes: 0, failed: 1, failures: [error?.message ?? String(error)] }
    }
  }
  if (!dryRun) {
    await writeSyncState({ ...priorState, exportedSessions })
    const deviceJson = {
      format: FORMAT,
      kind: 'dsh-webdav-sync/device',
      deviceId: config.deviceId,
      deviceName: config.deviceName,
      workspacePath: workspace.path,
      sessionCount: exported + unchanged,
      pluginCount: pluginSummary.exported,
      lastExportAt: Date.now(),
    }
    await dav.putText(`${deviceDir}/device.json`, `${JSON.stringify(deviceJson, null, 2)}\n`, 'application/json')
  }
  lines.push(`${dryRun ? '将导出' : '已导出'}: ${exported} 个会话，${(bytes / 1024).toFixed(1)} KiB`)
  if (unchanged > 0) lines.push(`未变化(跳过上传): ${unchanged} 个`)
  if (attachments > 0) lines.push(`附件: 新上传 ${attachments} 个`)
  if (disabled > 0) lines.push(`未开启同步(跳过): ${disabled} 个 — 在「设置 → 同步 → 对话同步」里开启后才能同步`)
  if (skipped.length > 0) lines.push(`跳过(读取失败): ${skipped.length} 个 (${skipped.map((item) => item.id).join(', ')})`)
  if (failures.length > 0) lines.push(`上传失败: ${failures.length} 个\n${failures.map((item) => `  - ${item}`).join('\n')}`)
  if (pluginSummary.exported === 0 && pluginSummary.failed === 0) {
    lines.push('插件: 当前没有需要同步的插件（可在「设置 → 同步 → 插件同步」里检查）')
  } else {
    lines.push(`插件: ${dryRun ? '将导出' : '导出'} ${pluginSummary.exported} 个（仓库 ${pluginSummary.repo}，上传 ${pluginSummary.upload}${dryRun ? '' : `，文件 ${pluginSummary.files} 个`}）`)
    if (pluginSummary.failed > 0) {
      lines.push(`插件导出失败: ${pluginSummary.failed} 个\n${pluginSummary.failures.map((item) => `  - ${item}`).join('\n')}`)
    }
  }
  return {
    text: lines.join('\n'),
    counts: {
      exported,
      unchanged,
      disabled,
      skipped: skipped.length,
      failed: failures.length,
      attachments,
      pluginExported: pluginSummary.exported,
      pluginRepo: pluginSummary.repo,
      pluginUpload: pluginSummary.upload,
      pluginFiles: pluginSummary.files,
      pluginFailed: pluginSummary.failed,
    },
  }
}

async function collectRemoteSessions(ctx, config, dav) {
  const devices = (await dav.list('devices')).filter((entry) => entry.isDir && entry.name !== config.deviceId)
  const remote = []
  for (const device of devices) {
    let files
    try {
      files = (await dav.list(`${device.path}/sessions`)).filter((entry) => !entry.isDir && entry.name.endsWith('.jsonl'))
    } catch (error) {
      remote.push({ device: device.name, error: `列目录失败：${error?.message ?? error}`, envelope: undefined, events: [], syncMode: 'content' })
      continue
    }
    for (const file of files) {
      try {
        const parsed = parseRemoteSession(await dav.getText(file.path))
        remote.push({ device: device.name, path: file.path, envelope: parsed.envelope, events: parsed.events, syncMode: parsed.syncMode })
      } catch (error) {
        remote.push({ device: device.name, path: file.path, error: `解析失败：${error?.message ?? error}`, envelope: undefined, events: [], syncMode: 'content' })
      }
    }
  }
  return remote
}

/**
 * Pick one action per session across all other devices' snapshots. Applying a stale
 * shorter snapshot after a longer one would duplicate/corrupt the local event log.
 */
export function planRemoteSessionChanges(remote, localById, modes) {
  const plan = []
  const groups = new Map()
  for (const item of remote) {
    if (item.error) {
      plan.push({ kind: 'error', device: item.device, id: item.path, reason: item.error })
      continue
    }
    const id = item.envelope?.sessionId
    if (typeof id !== 'string' || id === '') {
      plan.push({ kind: 'error', device: item.device, id: item.path, reason: '远端会话缺少 sessionId' })
      continue
    }
    const group = groups.get(id) ?? []
    group.push(item)
    groups.set(id, group)
  }
  for (const [id, items] of groups) {
    const candidates = items
      .map((item) => ({ ...item, mode: item.syncMode === 'files' ? 'files' : 'content' }))
      .sort((a, b) => (b.events.length - a.events.length) || ((b.envelope?.exportedAt ?? 0) - (a.envelope?.exportedAt ?? 0)))
    const entry = (candidate, kind, extra = {}) => ({
      kind,
      device: candidate.device,
      id,
      envelope: candidate.envelope,
      events: candidate.events,
      mode: candidate.mode,
      ...extra,
    })
    const local = localById instanceof Map ? localById.get(id) : localById?.[id]
    if (local === undefined) {
      const best = candidates[0]
      plan.push(entry(best, best.events.length === 0 ? 'empty' : 'create'))
      continue
    }
    const localEvents = Array.isArray(local.events) ? local.events : []
    const classified = candidates.map((candidate) => ({ candidate, prefix: commonPrefixLength(localEvents, candidate.events) }))
    const extensions = classified.filter(({ candidate, prefix }) => prefix === localEvents.length && candidate.events.length > localEvents.length)
    if (extensions.length > 0) {
      const localMode = effectiveSessionMode(modes, id)
      // Prefer the longest compatible extension; other device snapshots are older copies.
      const chosen = (extensions.find(({ candidate }) => candidate.mode === localMode) ?? extensions[0]).candidate
      if (localMode === 'off') plan.push(entry(chosen, 'disabled'))
      else if (chosen.mode !== localMode) plan.push(entry(chosen, 'mode-mismatch', { localMode }))
      else plan.push(entry(chosen, 'append', { from: localEvents.length, appendCount: chosen.events.length - localEvents.length }))
      continue
    }
    const identical = classified.find(({ candidate, prefix }) => prefix === localEvents.length && candidate.events.length === localEvents.length)
    if (identical) {
      plan.push(entry(identical.candidate, 'identical'))
      continue
    }
    if (classified.every(({ candidate, prefix }) => prefix === candidate.events.length && localEvents.length > candidate.events.length)) {
      plan.push(entry(candidates[0], 'local-ahead'))
      continue
    }
    const localMode = effectiveSessionMode(modes, id)
    const closest = [...classified].sort((a, b) => (b.prefix - a.prefix) || (b.candidate.events.length - a.candidate.events.length))[0]
    if (localMode === 'off') plan.push(entry(closest.candidate, 'disabled'))
    else if (closest.candidate.mode !== localMode) plan.push(entry(closest.candidate, 'mode-mismatch', { localMode }))
    else plan.push(entry(closest.candidate, 'conflict', { divergentAt: closest.prefix }))
  }
  return plan
}

async function planImport(ctx, config, workspace, remote, dryRun, signal) {
  const sessionQuery = requireService(ctx, 'sessionQuery')
  const persistence = requireService(ctx, 'sessionPersistence')
  const modes = await readSessionModes()
  const localById = new Map()
  for (const item of remote) {
    const id = item.error ? undefined : item.envelope?.sessionId
    if (typeof id !== 'string' || id === '' || localById.has(id)) continue
    try {
      localById.set(id, await sessionQuery.readSession(id))
    } catch {
      // Missing locally: an empty map entry means there is no local snapshot to fast-forward.
    }
  }
  const plan = planRemoteSessionChanges(remote, localById, modes)
  if (dryRun) return plan

  const dav = new WebDav(config, signal)
  const applied = []
  for (const item of plan) {
    if (item.kind === 'create') {
      applied.push(await applyCreate(ctx, config, workspace, item, persistence, signal, dav))
    } else if (item.kind === 'append') {
      applied.push(await applyAppend(ctx, item, persistence, signal, dav))
    }
  }
  return applied
}

async function applyCreate(ctx, config, workspace, item, persistence, signal, dav) {
  let attachments = 0
  if (item.mode === 'files') {
    try {
      attachments = await downloadAttachments(ctx, dav, attachmentRefsOf(item.events), signal)
    } catch (error) {
      return { kind: 'attachment-failed', id: item.id, reason: error?.message ?? String(error) }
    }
  }
  const header = {
    version: SESSION_FORMAT_VERSION,
    id: item.id,
    createdAt: item.envelope.createdAt ?? Date.now(),
    cwd: workspace.path,
    isSeeded: item.envelope.isSeeded === true,
    ...(item.envelope.agentPreset !== undefined ? { agentPreset: item.envelope.agentPreset } : {}),
  }
  try {
    const handle = await persistence.create(header, { signal })
    try {
      await handle.append(item.events)
      await handle.flush()
    } finally {
      await handle.close()
    }
  } catch (error) {
    return { kind: 'create-failed', id: item.id, reason: error?.message ?? String(error) }
  }
  try {
    await requireService(ctx, 'sessionQuery').readSession(item.id)
  } catch (error) {
    return { kind: 'create-invalid', id: item.id, reason: `写入后校验失败：${error?.message ?? error}` }
  }
  try {
    await workspace.attachSession(item.id)
  } catch {
    // Header cwd already points at the workspace; attach is best-effort.
  }
  try {
    await writeSessionMode(item.id, item.mode)
  } catch {
    // Mode bookkeeping is best-effort; the session itself is already created.
  }
  const projectionCache = ctx.get('sessionProjectionCache')
  try {
    projectionCache?.coldSnapshot?.(header, 0, item.events)
  } catch {
    // Projection cache is an optimization only.
  }
  return { kind: 'created', id: item.id, count: item.events.length, mode: item.mode, attachments }
}

async function applyAppend(ctx, item, persistence, signal, dav) {
  const tail = item.events.slice(item.from)
  let attachments = 0
  if (item.mode === 'files') {
    try {
      attachments = await downloadAttachments(ctx, dav, attachmentRefsOf(tail), signal)
    } catch (error) {
      return { kind: 'attachment-failed', id: item.id, reason: error?.message ?? String(error) }
    }
  }
  let handle
  try {
    handle = await persistence.open(item.id, 'write')
  } catch (error) {
    return { kind: 'append-skipped', id: item.id, reason: error?.message ?? String(error) }
  }
  try {
    await handle.append(tail)
    await handle.flush()
  } catch (error) {
    return { kind: 'append-failed', id: item.id, reason: error?.message ?? String(error) }
  } finally {
    try {
      await handle.close()
    } catch {
      // Closing an already-lost handle is not a sync failure.
    }
  }
  return { kind: 'appended', id: item.id, count: tail.length, mode: item.mode, attachments }
}

export function describePlan(plan) {
  const groups = {}
  for (const item of plan) (groups[item.kind] ?? (groups[item.kind] = [])).push(item)
  const lines = []
  const label = {
    create: '将新建', append: '将追加', identical: '无变化', 'local-ahead': '本地更新',
    conflict: '冲突(未处理)', error: '读取/解析失败', empty: '空会话(跳过)',
    disabled: '未开启同步(跳过)', 'mode-mismatch': '同步模式不一致(跳过)', 'attachment-failed': '附件同步失败(未写入)',
    created: '已新建', appended: '已追加', 'create-failed': '新建失败',
    'create-invalid': '新建后校验失败', 'append-failed': '追加失败', 'append-skipped': '追加跳过(运行中)',
  }
  const order = ['created', 'appended', 'create', 'append', 'identical', 'local-ahead', 'disabled', 'mode-mismatch', 'conflict', 'error', 'empty', 'create-failed', 'create-invalid', 'append-failed', 'append-skipped', 'attachment-failed']
  const kinds = [...order, ...Object.keys(groups).filter((kind) => !order.includes(kind))]
  for (const kind of kinds) {
    const items = groups[kind] ?? []
    if (items.length === 0) continue
    lines.push(`${label[kind] ?? kind}: ${items.length}`)
    for (const item of items) {
      const modeTag = item.mode ? ` [${modeLabel(item.mode)}]` : ''
      const detail =
        kind === 'append' ? ` (+${item.appendCount} 条)${modeTag}`
          : kind === 'created' || kind === 'appended' ? ` (${item.count} 条)${modeTag}`
            : kind === 'mode-mismatch' ? ` (本地设为${modeLabel(item.localMode)}, 远端为${modeLabel(item.mode)})`
              : kind === 'conflict' ? ` (分叉于第 ${item.divergentAt + 1} 条)${modeTag}`
                : item.reason ? ` — ${item.reason}`
                  : modeTag
      lines.push(`  - ${item.id}${detail}`)
    }
  }
  return lines
}

export async function actionImport(ctx, config, signal, dryRun, agentSession) {
  if (!config.url) throw new Error('尚未配置 WebDAV 地址，请先在设置页填写地址')
  const workspace = await resolveWorkspace(ctx, config, agentSession)
  const dav = new WebDav(config, signal)
  const remote = await collectRemoteSessions(ctx, config, dav)
  const plan = remote.length > 0 ? await planImport(ctx, config, workspace, remote, dryRun, signal) : []
  const pluginResult = await importRemotePlugins(ctx, config, dav, signal, dryRun)
  const countKind = (kind) => plan.filter((item) => item.kind === kind).length
  const sessionFailed = countKind('error') + countKind('create-failed') + countKind('create-invalid') + countKind('append-failed') + countKind('attachment-failed')
  const counts = {
    candidates: remote.length,
    plan: plan.length,
    create: countKind('create'),
    append: countKind('append'),
    created: countKind('created'),
    appended: countKind('appended'),
    conflict: countKind('conflict'),
    disabled: countKind('disabled'),
    modeMismatch: countKind('mode-mismatch'),
    failed: sessionFailed + pluginResult.counts.failed,
    skipped: countKind('append-skipped'),
    pluginCandidates: pluginResult.counts.candidates,
    pluginInstalled: pluginResult.counts.installed,
    pluginUpdated: pluginResult.counts.updated,
    pluginPresent: pluginResult.counts.present,
    pluginFailed: pluginResult.counts.failed,
  }
  const lines = [
    `${dryRun ? '导入预演(dryRun=true，未写入)' : '导入执行完成'}`,
    `远端: ${dav.baseUrl}`,
    `本机设备: ${config.deviceName} (${config.deviceId})`,
    `工作区: ${workspace.path}`,
  ]
  if (remote.length === 0) {
    lines.push('没有发现其它设备的远端会话')
  } else {
    lines.push(`远端候选会话: ${remote.length - plan.filter((item) => item.kind === 'error').length}`, '', ...describePlan(plan))
  }
  if (counts.disabled > 0) {
    lines.push('', '有对话未开启同步：在「设置 → 同步 → 对话同步」里开启“仅内容同步”或“包括文件同步”后才会导入。')
  }
  if (counts.modeMismatch > 0) {
    lines.push('', '同步模式不一致：两端“仅内容/包括文件”设置不同，已跳过；请把两端设为同一模式后再同步。')
  }
  if (counts.conflict > 0) {
    lines.push('', '冲突（本地与远端分叉）不会自动处理，请人工保留所需一侧。')
  }
  if (pluginResult.lines.length > 0) lines.push('', ...pluginResult.lines)
  return { text: lines.join('\n'), counts }
}

export async function actionSync(ctx, config, signal, dryRun, agentSession) {
  const firstExport = await actionExport(ctx, config, signal, agentSession, dryRun)
  const imported = await actionImport(ctx, config, signal, dryRun, agentSession)
  const changed = (imported.counts?.created ?? 0) + (imported.counts?.appended ?? 0)
    + (imported.counts?.pluginInstalled ?? 0) + (imported.counts?.pluginUpdated ?? 0) > 0
  let published
  if (!dryRun && changed) {
    try {
      // Publish merged appends / freshly installed plugins right away, not only on the next interval.
      published = await actionExport(ctx, config, signal, agentSession, false)
    } catch (error) {
      imported.counts.failed = (imported.counts.failed ?? 0) + 1
      imported.text += `\n\n导入后回传失败：${error?.message ?? error}`
    }
  }
  const finalExport = published ?? firstExport
  const text = [firstExport.text, imported.text, ...(published ? ['导入后回传:', published.text] : [])].join('\n\n---\n\n')
  const counts = {
    exported: (firstExport.counts?.exported ?? 0) + (published?.counts?.exported ?? 0),
    unchanged: finalExport.counts?.unchanged ?? 0,
    disabled: finalExport.counts?.disabled ?? 0,
    attachments: (firstExport.counts?.attachments ?? 0) + (published?.counts?.attachments ?? 0),
    pluginExported: finalExport.counts?.pluginExported ?? 0,
    pluginInstalled: imported.counts?.pluginInstalled ?? 0,
    pluginUpdated: imported.counts?.pluginUpdated ?? 0,
    created: imported.counts?.created ?? 0,
    appended: imported.counts?.appended ?? 0,
    conflict: imported.counts?.conflict ?? 0,
    modeMismatch: imported.counts?.modeMismatch ?? 0,
    disabledImport: imported.counts?.disabled ?? 0,
    failed: (finalExport.counts?.failed ?? 0) + (finalExport.counts?.pluginFailed ?? 0) + (imported.counts?.failed ?? 0),
    skipped: imported.counts?.skipped ?? 0,
  }
  return { text, counts }
}

/** Auto-sync state for the settings page and the status action. */
export async function autoSyncStatus(config) {
  const interval = normalizeIntervalMinutes(config.autoSyncIntervalMinutes)
  const state = await readSyncState()
  const lastRunAt = typeof state.lastAutoSyncAt === 'number' ? state.lastAutoSyncAt : null
  const enabled = interval > 0 && Boolean(config.url)
  return {
    enabled,
    intervalMinutes: interval,
    lastRunAt,
    lastOk: state.lastAutoSyncOk === true,
    lastSummary: typeof state.lastAutoSyncSummary === 'string' ? state.lastAutoSyncSummary : '',
    lastError: typeof state.lastAutoSyncError === 'string' ? state.lastAutoSyncError : '',
    nextRunAt: enabled ? (lastRunAt === null ? Date.now() : lastRunAt + interval * 60_000) : null,
  }
}

function summarizeSyncCounts(counts) {
  const parts = [`导出 ${counts.exported ?? 0}`]
  if ((counts.unchanged ?? 0) > 0) parts.push(`未变化 ${counts.unchanged}`)
  if ((counts.attachments ?? 0) > 0) parts.push(`附件 ${counts.attachments}`)
  if ((counts.pluginExported ?? 0) > 0) parts.push(`插件导出 ${counts.pluginExported}`)
  parts.push(`导入新建 ${counts.created ?? 0}`)
  if ((counts.appended ?? 0) > 0) parts.push(`追加 ${counts.appended}`)
  if ((counts.pluginInstalled ?? 0) > 0) parts.push(`插件安装 ${counts.pluginInstalled}`)
  if ((counts.pluginUpdated ?? 0) > 0) parts.push(`插件更新 ${counts.pluginUpdated}`)
  if ((counts.conflict ?? 0) > 0) parts.push(`冲突 ${counts.conflict}`)
  if ((counts.failed ?? 0) > 0) parts.push(`失败 ${counts.failed}`)
  return parts.join('，')
}

/**
 * One scheduler tick. Runs a full sync when the configured interval has elapsed
 * since the previous run; failures are recorded in state.json and retried next interval.
 */
export async function autoSyncTick(ctx, rowConfig) {
  const config = await loadConfig(rowConfig)
  const interval = normalizeIntervalMinutes(config.autoSyncIntervalMinutes)
  if (!(interval > 0)) return { skipped: 'disabled' }
  if (!config.url) return { skipped: 'no-url' }
  const state = await readSyncState()
  const now = Date.now()
  const last = typeof state.lastAutoSyncAt === 'number' ? state.lastAutoSyncAt : 0
  if (last > 0 && now - last < interval * 60_000 - 15_000) return { skipped: 'not-due' }
  try {
    const result = await runAction(ctx, config, { action: 'sync', dryRun: false }, AbortSignal.timeout(AUTO_SYNC_TIMEOUT_MS))
    const summary = summarizeSyncCounts(result.counts ?? {})
    // Keep whatever the export step persisted (e.g. exportedSessions), only update the run summary.
    const latest = await readSyncState()
    await writeSyncState({ ...latest, lastAutoSyncAt: Date.now(), lastAutoSyncOk: true, lastAutoSyncSummary: summary, lastAutoSyncError: '' })
    return { ok: true, summary }
  } catch (error) {
    const message = String(error?.message ?? error)
    const latest = await readSyncState()
    await writeSyncState({ ...latest, lastAutoSyncAt: Date.now(), lastAutoSyncOk: false, lastAutoSyncSummary: '', lastAutoSyncError: message })
    return { ok: false, error: message }
  }
}

/** One dispatch shared by the agent tool and the settings-page API. */
export async function runAction(ctx, config, args, signal, agentSession) {
  const action = String(args?.action ?? '').trim()
  const dryRun = args?.dryRun !== false
  switch (action) {
    case 'status':
      return { text: (await actionStatus(ctx, config, signal, agentSession)).text }
    case 'test':
      return await actionTest(ctx, config, signal)
    case 'configure':
      return { text: await actionConfigure(ctx, config, args ?? {}) }
    case 'export':
      return await actionExport(ctx, config, signal, agentSession)
    case 'import':
      return await actionImport(ctx, config, signal, dryRun, agentSession)
    case 'sync':
      return await actionSync(ctx, config, signal, dryRun, agentSession)
    case 'import-plugins':
      return await actionImportPlugins(ctx, config, signal, dryRun)
    default:
      throw new Error(`未知 action: ${action || '(空)'}，可选 status|test|configure|export|import|import-plugins|sync`)
  }
}
