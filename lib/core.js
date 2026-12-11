/**
 * dsh-webdav-sync — shared sync core
 *
 * Host-side logic used by both faces of the plugin:
 * - the `webdav_sync` agent tool (lib/index.js)
 * - the JSON HTTP API behind the settings page (lib/api.js)
 *
 * Only conversation text is synced; image and file attachments stay local and
 * are replaced with a placeholder block on the remote copy.
 *
 * Design notes:
 * - writes are per-device namespaces: <remoteRoot>/devices/<deviceId>/...
 *   so two devices never PUT the same key concurrently.
 * - remote sessions are only ever *read* from other devices' namespaces; a
 *   conflict (divergent event logs) is reported, never resolved by writing.
 * - import appends only a strictly-longer remote log whose prefix matches the
 *   local log, and refuses to touch a session that is currently live.
 * - connection config lives in <DSH_HOME>/webdav-sync/config.json.
 */
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { hostname, homedir } from 'node:os'
import { dirname, join } from 'node:path'

const FORMAT = 1
const SESSION_FORMAT_VERSION = 4
const DEFAULT_TIMEOUT_MS = 20_000
const DEFAULT_REMOTE_ROOT = '/dsh-sync'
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
}

function dshHome() {
  const fromEnv = process.env.DSH_HOME
  return fromEnv && fromEnv.trim() !== '' ? fromEnv : join(homedir(), '.dsh')
}

export function configFile() {
  return join(dshHome(), 'webdav-sync', 'config.json')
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

function parseHrefs(xml) {
  const hrefs = []
  const pattern = /<(?:[A-Za-z0-9_.-]+:)?href[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9_.-]+:)?href>/gi
  let match
  while ((match = pattern.exec(xml)) !== null) hrefs.push(decodeXml(match[1].trim()))
  return hrefs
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

  timeoutSignal() {
    const timeout = AbortSignal.timeout(this.config.timeoutMs)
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
        signal: this.timeoutSignal(),
      })
    } catch (error) {
      if (error?.name === 'TimeoutError') {
        throw new Error(`WebDAV 请求超时（${this.config.timeoutMs}ms）：${method} ${relPath}`)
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
    const xml = await response.text()
    const entries = []
    for (const href of parseHrefs(xml)) {
      const raw = href.startsWith('http') ? new URL(href).pathname : href
      const decoded = decodeURIComponent(raw)
      const isDir = decoded.endsWith('/')
      const relative = decoded.replace(/\/+$/, '').slice(this.basePath.length).replace(/^\/+/, '')
      if (relative === '') continue
      const name = relative.slice(relative.lastIndexOf('/') + 1)
      entries.push({ name, path: relative, isDir })
    }
    return entries
  }

  async getText(relPath) {
    const response = await this.request('GET', relPath)
    if (!response.ok) throw new Error(`下载失败 ${relPath}：${this.statusText(response)}`)
    return response.text()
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

function sessionEnvelope(snapshot, events, config) {
  return {
    format: FORMAT,
    kind: 'dsh-webdav-sync/session',
    deviceId: config.deviceId,
    deviceName: config.deviceName,
    sessionId: snapshot.session.id,
    createdAt: snapshot.session.createdAt,
    isSeeded: snapshot.session.isSeeded === true,
    agentPreset: snapshot.session.agentPreset,
    eventCount: events.length,
    exportedAt: Date.now(),
  }
}

function serializeSession(snapshot, config) {
  const events = snapshot.events.map((event) => stripAttachments(event))
  const lines = [JSON.stringify(sessionEnvelope(snapshot, events, config))]
  for (const event of events) lines.push(JSON.stringify(event))
  return `${lines.join('\n')}\n`
}

function parseRemoteSession(text) {
  const lines = text.split('\n').filter((line) => line.trim() !== '')
  if (lines.length === 0) throw new Error('远端会话文件为空')
  const envelope = JSON.parse(lines[0])
  if (envelope?.kind !== 'dsh-webdav-sync/session') throw new Error('远端文件不是本插件导出的会话')
  if (envelope.format !== FORMAT) throw new Error(`不支持的远端格式版本 ${envelope.format}`)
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
  return { envelope, events }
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

async function resolveWorkspace(ctx, config, agentSession) {
  const workingDirectory = ctx.get('workingDirectory')
  const workspaceRegistry = requireService(ctx, 'workspaceRegistry')
  if (config.workspacePath && config.workspacePath.trim() !== '') {
    const workspace = await workspaceRegistry.resolveByPath(config.workspacePath.trim())
    if (workspace === undefined) throw new Error(`目录没有登记为 DSH 工作区：${config.workspacePath}`)
    return workspace
  }
  if (agentSession !== undefined && workingDirectory !== undefined) {
    const path = workingDirectory.get(agentSession)
    const workspace = await workspaceRegistry.resolveByPath(path)
    if (workspace !== undefined) return workspace
  }
  // No request context (settings page): fall back to the durable default workspace.
  return pickDefaultWorkspace(workspaceRegistry)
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
  return { path: workspace.path, title: workspace.title, sessionCount: ids.size }
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

export function describeConfig(config) {
  return [
    `远端地址: ${config.url || '(未设置)'}`,
    `远端根目录: ${config.remoteRoot}`,
    `用户名: ${config.username || '(未设置)'}`,
    `密码: ${maskSecret(config.password)}`,
    `设备: ${config.deviceName} (${config.deviceId})`,
    `超时: ${config.timeoutMs}ms`,
    `配置文件: ${configFile()}`,
  ].join('\n')
}

export async function actionStatus(ctx, config, signal, agentSession) {
  const workspace = await resolveWorkspace(ctx, config, agentSession)
  const { sessions, skipped } = await readLocalSessions(ctx, workspace, config)
  const lines = [describeConfig(config), '', `工作区: ${workspace.title} — ${workspace.path}`, `工作区会话: ${sessions.length} 个`]
  if (skipped.length > 0) lines.push(`跳过(读取失败): ${skipped.length} 个`)
  lines.push('', '提示: 用 action=test 测试远端连通性，action=sync 做一次双向同步(dryRun 默认 true)。')
  return { text: lines.join('\n'), workspace: { path: workspace.path, title: workspace.title, sessionCount: sessions.length }, skipped }
}

export async function actionTest(ctx, config, signal) {
  if (!config.url) throw new Error('尚未配置 WebDAV 地址，请先在设置页填写地址')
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

export async function actionConfigure(config, args) {
  const next = { ...(await readConfigFile()) }
  for (const field of ['url', 'username', 'password', 'remoteRoot']) {
    if (typeof args[field] === 'string' && args[field] !== '') next[field] = args[field]
  }
  if (typeof args.timeoutMs === 'number' && args.timeoutMs > 0) next.timeoutMs = args.timeoutMs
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
  await writeConfigFile(next)
  const reloaded = await loadConfig({})
  return `配置已保存到 ${configFile()}\n\n${describeConfig(reloaded)}`
}

export async function actionExport(ctx, config, signal, agentSession) {
  if (!config.url) throw new Error('尚未配置 WebDAV 地址，请先在设置页填写地址')
  const workspace = await resolveWorkspace(ctx, config, agentSession)
  const { sessions, skipped } = await readLocalSessions(ctx, workspace, config)
  const dav = new WebDav(config, signal)
  const deviceDir = `devices/${config.deviceId}`
  await dav.ensureCollection(deviceDir)
  await dav.ensureCollection(`${deviceDir}/sessions`)

  const lines = [`导出到 ${dav.baseUrl}`, `工作区: ${workspace.path}`]
  let exported = 0
  let bytes = 0
  const failures = []
  for (const snapshot of sessions) {
    const id = snapshot.session.id
    try {
      const body = serializeSession(snapshot, config)
      await dav.putText(`${deviceDir}/sessions/${id}.jsonl`, body, 'application/jsonl')
      exported += 1
      bytes += Buffer.byteLength(body)
    } catch (error) {
      failures.push(`${id}: ${error?.message ?? error}`)
    }
  }
  const deviceJson = {
    format: FORMAT,
    kind: 'dsh-webdav-sync/device',
    deviceId: config.deviceId,
    deviceName: config.deviceName,
    workspacePath: workspace.path,
    sessionCount: exported,
    lastExportAt: Date.now(),
  }
  await dav.putText(`${deviceDir}/device.json`, `${JSON.stringify(deviceJson, null, 2)}\n`, 'application/json')
  lines.push(`已导出: ${exported} 个会话，${(bytes / 1024).toFixed(1)} KiB`)
  if (skipped.length > 0) lines.push(`跳过(读取失败): ${skipped.length} 个 (${skipped.map((item) => item.id).join(', ')})`)
  if (failures.length > 0) lines.push(`上传失败: ${failures.length} 个\n${failures.map((item) => `  - ${item}`).join('\n')}`)
  return { text: lines.join('\n'), counts: { exported, skipped: skipped.length, failed: failures.length } }
}

async function collectRemoteSessions(ctx, config, dav) {
  const devices = (await dav.list('devices')).filter((entry) => entry.isDir && entry.name !== config.deviceId)
  const remote = []
  for (const device of devices) {
    let files
    try {
      files = (await dav.list(`${device.path}/sessions`)).filter((entry) => !entry.isDir && entry.name.endsWith('.jsonl'))
    } catch (error) {
      remote.push({ device: device.name, error: `列目录失败：${error?.message ?? error}`, envelope: undefined, events: [] })
      continue
    }
    for (const file of files) {
      try {
        const parsed = parseRemoteSession(await dav.getText(file.path))
        remote.push({ device: device.name, path: file.path, envelope: parsed.envelope, events: parsed.events })
      } catch (error) {
        remote.push({ device: device.name, path: file.path, error: `解析失败：${error?.message ?? error}`, envelope: undefined, events: [] })
      }
    }
  }
  return remote
}

async function planImport(ctx, config, workspace, remote, dryRun, signal, agentSession) {
  const sessionQuery = requireService(ctx, 'sessionQuery')
  const persistence = requireService(ctx, 'sessionPersistence')
  const plan = []
  for (const item of remote) {
    if (item.error) {
      plan.push({ kind: 'error', device: item.device, id: item.path, reason: item.error })
      continue
    }
    const id = item.envelope.sessionId
    let local
    try {
      local = await sessionQuery.readSession(id)
    } catch {
      local = undefined
    }
    const entry = { device: item.device, id, envelope: item.envelope, events: item.events }
    if (local === undefined) {
      plan.push({ ...entry, kind: item.events.length === 0 ? 'empty' : 'create' })
      continue
    }
    const prefix = commonPrefixLength(local.events, item.events)
    if (prefix === local.events.length && prefix === item.events.length) {
      plan.push({ ...entry, kind: 'identical' })
    } else if (prefix === local.events.length && item.events.length > local.events.length) {
      plan.push({ ...entry, kind: 'append', from: prefix, appendCount: item.events.length - prefix })
    } else if (prefix === item.events.length && local.events.length > item.events.length) {
      plan.push({ ...entry, kind: 'local-ahead' })
    } else {
      plan.push({ ...entry, kind: 'conflict', divergentAt: prefix })
    }
  }
  if (dryRun) return plan

  const applied = []
  for (const item of plan) {
    if (item.kind === 'create') {
      applied.push(await applyCreate(ctx, config, workspace, item, persistence, signal))
    } else if (item.kind === 'append') {
      applied.push(await applyAppend(item, persistence, signal))
    }
  }
  return applied
}

async function applyCreate(ctx, config, workspace, item, persistence, signal) {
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
  const projectionCache = ctx.get('sessionProjectionCache')
  try {
    projectionCache?.coldSnapshot?.(header, 0, item.events)
  } catch {
    // Projection cache is an optimization only.
  }
  return { kind: 'created', id: item.id, count: item.events.length }
}

async function applyAppend(item, persistence, signal) {
  const tail = item.events.slice(item.from)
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
  return { kind: 'appended', id: item.id, count: tail.length }
}

export function describePlan(plan) {
  const groups = {}
  for (const item of plan) (groups[item.kind] ?? (groups[item.kind] = [])).push(item)
  const lines = []
  const label = {
    create: '将新建', append: '将追加', identical: '无变化', 'local-ahead': '本地更新',
    conflict: '冲突(未处理)', error: '读取/解析失败', empty: '空会话(跳过)',
    created: '已新建', appended: '已追加', 'create-failed': '新建失败',
    'create-invalid': '新建后校验失败', 'append-failed': '追加失败', 'append-skipped': '追加跳过(运行中)',
  }
  const order = ['created', 'appended', 'create', 'append', 'identical', 'local-ahead', 'conflict', 'error', 'empty', 'create-failed', 'create-invalid', 'append-failed', 'append-skipped']
  const kinds = [...order, ...Object.keys(groups).filter((kind) => !order.includes(kind))]
  for (const kind of kinds) {
    const items = groups[kind] ?? []
    if (items.length === 0) continue
    lines.push(`${label[kind] ?? kind}: ${items.length}`)
    for (const item of items) {
      const detail =
        kind === 'append' ? ` (+${item.appendCount} 条)`
          : kind === 'created' || kind === 'appended' ? ` (${item.count} 条)`
            : kind === 'conflict' ? ` (分叉于第 ${item.divergentAt + 1} 条)`
              : item.reason ? ` — ${item.reason}`
                : ''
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
  if (remote.length === 0) {
    return { text: `没有发现其它设备的远端会话\n远端: ${dav.baseUrl}\n本机设备: ${config.deviceId}`, counts: { candidates: 0 } }
  }
  const plan = await planImport(ctx, config, workspace, remote, dryRun, signal, agentSession)
  const lines = [
    `${dryRun ? '导入预演(dryRun=true，未写入)' : '导入执行完成'}`,
    `远端: ${dav.baseUrl}`,
    `本机设备: ${config.deviceName} (${config.deviceId})`,
    `工作区: ${workspace.path}`,
    `远端候选会话: ${remote.length - plan.filter((item) => item.kind === 'error').length}`,
    '',
    ...describePlan(plan),
  ]
  return { text: lines.join('\n'), counts: { candidates: remote.length, plan: plan.length } }
}

export async function actionSync(ctx, config, signal, dryRun, agentSession) {
  const parts = []
  if (dryRun) {
    parts.push((await actionExport(ctx, config, signal, agentSession)).text)
    parts.push('', '---', '')
    parts.push((await actionImport(ctx, config, signal, true, agentSession)).text)
    return { text: parts.join('\n') }
  }
  parts.push((await actionExport(ctx, config, signal, agentSession)).text)
  parts.push('', '---', '')
  parts.push((await actionImport(ctx, config, signal, false, agentSession)).text)
  return { text: parts.join('\n') }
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
      return { text: await actionConfigure(config, args ?? {}) }
    case 'export':
      return await actionExport(ctx, config, signal, agentSession)
    case 'import':
      return await actionImport(ctx, config, signal, dryRun, agentSession)
    case 'sync':
      return await actionSync(ctx, config, signal, dryRun, agentSession)
    default:
      throw new Error(`未知 action: ${action || '(空)'}，可选 status|test|configure|export|import|sync`)
  }
}
