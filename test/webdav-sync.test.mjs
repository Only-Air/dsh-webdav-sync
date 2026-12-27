import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  actionExport,
  actionImport,
  actionImportPlugins,
  actionSetPluginMode,
  actionSync,
  parseDavEntries,
  planRemoteSessionChanges,
  pluginState,
  readPluginModes,
  readSessionModes,
  writeSessionMode,
} from '../lib/core.js'

const WORKSPACE = 'C:\\work\\default-workspace'

async function useTempHome(t) {
  const home = await mkdtemp(join(tmpdir(), 'dsh-webdav-sync-core-'))
  const previousHome = process.env.DSH_HOME
  const previousProfile = process.env.DSH_PROFILE_DIR
  process.env.DSH_HOME = home
  delete process.env.DSH_PROFILE_DIR
  t.after(async () => {
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
    if (previousProfile === undefined) delete process.env.DSH_PROFILE_DIR
    else process.env.DSH_PROFILE_DIR = previousProfile
    await rm(home, { recursive: true, force: true })
  })
  await mkdir(join(home, 'webdav-sync'), { recursive: true })
  return home
}

async function startDav(t, files = {}) {
  const nodes = new Map()
  const writes = []
  const normalize = (value) => `/${String(value).split('/').filter(Boolean).join('/')}`
  const ensureDir = (path) => {
    const parts = path.split('/').filter(Boolean)
    let current = ''
    for (const part of parts) {
      current += `/${part}`
      nodes.set(current, { dir: true })
    }
  }
  for (const [path, data] of Object.entries(files)) {
    const full = normalize(path)
    ensureDir(full.slice(0, full.lastIndexOf('/')) || '/')
    nodes.set(full, { dir: false, data: Buffer.from(data) })
  }
  ensureDir('/dav/sync/devices')
  const server = http.createServer(async (req, res) => {
    try {
      const path = normalize(decodeURIComponent(new URL(req.url, 'http://localhost').pathname))
      if (req.method === 'MKCOL') {
        writes.push(['MKCOL', path])
        if (nodes.has(path)) {
          res.writeHead(405)
          res.end()
          return
        }
        ensureDir(path)
        res.writeHead(201)
        res.end()
        return
      }
      if (req.method === 'PUT') {
        const chunks = []
        for await (const chunk of req) chunks.push(chunk)
        writes.push(['PUT', path])
        ensureDir(path.slice(0, path.lastIndexOf('/')) || '/')
        nodes.set(path, { dir: false, data: Buffer.concat(chunks) })
        res.writeHead(201)
        res.end()
        return
      }
      if (req.method === 'PROPFIND') {
        const node = nodes.get(path)
        if (!node?.dir) {
          res.writeHead(404)
          res.end()
          return
        }
        const children = [...nodes.keys()].filter((key) => {
          if (!key.startsWith(path === '/' ? '/' : `${path}/`) || key === path) return false
          const tail = path === '/' ? key.slice(1) : key.slice(path.length + 1)
          return tail !== '' && !tail.includes('/')
        })
        // Koofr-style: collection hrefs intentionally have no trailing slash.
        const responses = [path, ...children].map((entry) => {
          const dir = nodes.get(entry)?.dir === true
          return `<D:response><D:href>${encodeURI(entry)}</D:href><D:propstat><D:prop><D:resourcetype>${dir ? '<D:collection/>' : ''}</D:resourcetype><D:getcontentlength>${dir ? '' : nodes.get(entry).data.length}</D:getcontentlength></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>`
        }).join('')
        res.writeHead(207, { 'content-type': 'application/xml' })
        res.end(`<?xml version="1.0"?><D:multistatus xmlns:D="DAV:">${responses}</D:multistatus>`)
        return
      }
      if (req.method === 'GET' || req.method === 'HEAD') {
        const node = nodes.get(path)
        if (!node || node.dir) {
          res.writeHead(404)
          res.end()
          return
        }
        res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': node.data.length })
        res.end(req.method === 'HEAD' ? undefined : node.data)
        return
      }
      res.writeHead(405)
      res.end()
    } catch (error) {
      res.writeHead(500)
      res.end(String(error))
    }
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise((resolve) => server.close(resolve)))
  const port = server.address().port
  return {
    nodes,
    writes,
    url: `http://127.0.0.1:${port}/dav`,
    config: (extra = {}) => ({
      url: `http://127.0.0.1:${port}/dav`,
      username: 'tester',
      password: 'secret',
      remoteRoot: '/sync',
      deviceId: 'this-device',
      deviceName: 'this device',
      workspacePath: WORKSPACE,
      timeoutMs: 10000,
      autoSyncIntervalMinutes: 0,
      ...extra,
    }),
  }
}

function makeCtx(sessions = [], bundles = []) {
  const store = new Map(sessions.map((snapshot) => [snapshot.session.id, snapshot]))
  const workspace = {
    path: WORKSPACE,
    title: 'default-workspace',
    sessionIds: [...store.keys()],
    async attachSession(id) {
      if (!workspace.sessionIds.includes(id)) workspace.sessionIds.push(id)
    },
  }
  const installs = []
  const removals = []
  const pluginManager = {
    listBundles: async () => bundles,
    installBundle: async (spec, options) => {
      installs.push({ spec, options })
      return { application: 'applied' }
    },
    removeBundle: async (name) => {
      removals.push(name)
      return { application: 'applied' }
    },
  }
  const ctx = {
    get(key) {
      if (key === 'workspaceRegistry') {
        return { list: () => [workspace], resolveByPath: async (path) => (path === WORKSPACE ? workspace : undefined) }
      }
      if (key === 'sessionQuery') {
        return {
          filterSessions: async () => [...store.values()].map((snapshot) => ({ header: snapshot.session })),
          readSession: async (id) => {
            const snapshot = store.get(id)
            if (!snapshot) throw new Error(`missing session ${id}`)
            return snapshot
          },
        }
      }
      if (key === 'sessionPersistence') {
        return {
          create: async (header) => {
            store.set(header.id, { session: { ...header }, events: [] })
            return {
              append: async (events) => { store.get(header.id).events.push(...events) },
              flush: async () => {},
              close: async () => {},
            }
          },
          open: async (id) => {
            const snapshot = store.get(id)
            if (!snapshot) throw new Error(`missing session ${id}`)
            return {
              append: async (events) => { snapshot.events.push(...events) },
              flush: async () => {},
              close: async () => {},
            }
          },
        }
      }
      if (key === 'pluginManager') return pluginManager
      return undefined
    },
  }
  return { ctx, store, installs, removals, bundles }
}

function remoteSessionText(device, sessionId, events, exportedAt = 100) {
  const envelope = {
    format: 2,
    kind: 'dsh-webdav-sync/session',
    deviceId: device,
    deviceName: device,
    sessionId,
    createdAt: 1,
    isSeeded: false,
    agentPreset: 'standard',
    syncMode: 'content',
    eventCount: events.length,
    exportedAt,
  }
  return `${[JSON.stringify(envelope), ...events.map((event) => JSON.stringify(event))].join('\n')}\n`
}

function uploadHash(files) {
  const digest = createHash('sha256')
  for (const file of [...files].sort((left, right) => left.rel.localeCompare(right.rel))) {
    digest.update(file.rel)
    digest.update('\0')
    digest.update(file.data)
    digest.update('\0')
  }
  return `sha256:${digest.digest('hex')}`
}

test('DAV listing trusts resourcetype collection when Koofr omits the directory trailing slash', () => {
  const xml = `<?xml version="1.0"?><D:multistatus xmlns:D="DAV:">
    <D:response><D:href>/dav/Koofr/dsh-sync</D:href><D:propstat><D:prop><D:resourcetype><D:collection xmlns:D="DAV:"/></D:resourcetype></D:prop></D:propstat></D:response>
    <D:response><D:href>/dav/Koofr/dsh-sync/devices</D:href><D:propstat><D:prop><D:resourcetype><D:collection xmlns:D="DAV:"/></D:resourcetype></D:prop></D:propstat></D:response>
    <D:response><D:href>/dav/Koofr/dsh-sync/a%20file.jsonl</D:href><D:propstat><D:prop><D:resourcetype/></D:prop></D:propstat></D:response>
  </D:multistatus>`
  assert.deepEqual(parseDavEntries(xml, '/dav/Koofr/dsh-sync'), [
    { name: 'devices', path: 'devices', isDir: true },
    { name: 'a file.jsonl', path: 'a file.jsonl', isDir: false },
  ])
})

test('session and plugin sync default on, and explicit opt-outs persist', async (t) => {
  await useTempHome(t)
  assert.deepEqual(await readSessionModes(), {})
  await writeSessionMode('session-off', 'off')
  assert.deepEqual(await readSessionModes(), { 'session-off': 'off' })

  const { ctx } = makeCtx([], [{ name: 'demo-plugin', installed: true, enabled: true, version: '1.0.0', source: '' }])
  assert.equal((await pluginState(ctx)).plugins[0].enabled, true)
  await actionSetPluginMode(ctx, 'demo-plugin', false)
  assert.deepEqual(await readPluginModes(), { 'demo-plugin': false })
  assert.equal((await pluginState(ctx)).plugins[0].enabled, false)
  await actionSetPluginMode(ctx, 'demo-plugin', true)
  assert.deepEqual(await readPluginModes(), { 'demo-plugin': true })
})

test('one action per session chooses the longest extension across remote devices', () => {
  const remote = [
    { device: 'ipad', path: 'ipad/s1', envelope: { sessionId: 's1', exportedAt: 10 }, events: [1, 2, 3, 4], syncMode: 'content' },
    { device: 'old-pc', path: 'old/s1', envelope: { sessionId: 's1', exportedAt: 20 }, events: [1, 2, 3], syncMode: 'content' },
    { device: 'ipad', path: 'ipad/s2', envelope: { sessionId: 's2', exportedAt: 10 }, events: [1, 2, 9], syncMode: 'content' },
    { device: 'old-pc', path: 'old/s2', envelope: { sessionId: 's2', exportedAt: 20 }, events: [1, 2, 8, 9], syncMode: 'content' },
  ]
  const local = new Map([
    ['s1', { events: [1, 2] }],
    ['s2', { events: [1, 2, 3] }],
  ])
  const plan = planRemoteSessionChanges(remote, local, {})
  assert.equal(plan.length, 2)
  assert.equal(plan.find((item) => item.id === 's1').kind, 'append')
  assert.equal(plan.find((item) => item.id === 's1').device, 'ipad')
  assert.equal(plan.find((item) => item.id === 's1').appendCount, 2)
  assert.equal(plan.find((item) => item.id === 's2').kind, 'conflict')
})

test('real import follows Koofr-style listings and appends the newest snapshot once', async (t) => {
  await useTempHome(t)
  const s1 = 'session-shared'
  const localEvents = [{ type: 'user', seq: 1, text: 'a' }, { type: 'assistant', seq: 2, text: 'b' }]
  const { ctx, store } = makeCtx([{ session: { id: s1, cwd: WORKSPACE, createdAt: 1 }, events: structuredClone(localEvents) }])
  const dav = await startDav(t, {
    '/dav/sync/devices/ipad/sessions/session-shared.jsonl': remoteSessionText('ipad', s1, [...localEvents, { type: 'user', seq: 3, text: 'c' }], 10),
    '/dav/sync/devices/old-pc/sessions/session-shared.jsonl': remoteSessionText('old-pc', s1, [...localEvents, { type: 'user', seq: 3, text: 'c' }, { type: 'assistant', seq: 4, text: 'd' }], 20),
  })
  const config = dav.config()
  const preview = await actionImport(ctx, config, undefined, true)
  assert.equal(preview.counts.append, 1)
  assert.equal(preview.counts.appended, 0)
  assert.match(preview.text, /\+2 条/)
  assert.equal(store.get(s1).events.length, 2)

  const applied = await actionImport(ctx, config, undefined, false)
  assert.equal(applied.counts.appended, 1)
  assert.deepEqual(store.get(s1).events.map((event) => event.text), ['a', 'b', 'c', 'd'])
})

test('export detects a changed log even when the event count stays the same', async (t) => {
  await useTempHome(t)
  const dav = await startDav(t)
  const s1 = 'session-edit'
  const { ctx, store } = makeCtx([{ session: { id: s1, cwd: WORKSPACE, createdAt: 1 }, events: [{ type: 'text', value: 'one' }] }])
  const config = dav.config()

  const first = await actionExport(ctx, config)
  assert.equal(first.counts.exported, 1)
  const second = await actionExport(ctx, config)
  assert.equal(second.counts.exported, 0)
  assert.equal(second.counts.unchanged, 1)

  store.get(s1).events = [{ type: 'text', value: 'two' }]
  const changed = await actionExport(ctx, config)
  assert.equal(changed.counts.exported, 1)
  assert.equal(changed.counts.unchanged, 0)
  const remote = dav.nodes.get('/dav/sync/devices/this-device/sessions/session-edit.jsonl').data.toString('utf8')
  assert.match(remote, /"value":"two"/)
})

test('sync preview is read-only, and a real sync imports then publishes the merged log', async (t) => {
  await useTempHome(t)
  const s1 = 'session-sync'
  const localEvents = [{ type: 'user', seq: 1, text: 'a' }]
  const remoteEvents = [...localEvents, { type: 'assistant', seq: 2, text: 'b' }, { type: 'user', seq: 3, text: 'c' }]
  const { ctx, store } = makeCtx([{ session: { id: s1, cwd: WORKSPACE, createdAt: 1 }, events: structuredClone(localEvents) }])
  const dav = await startDav(t, {
    '/dav/sync/devices/ipad/sessions/session-sync.jsonl': remoteSessionText('ipad', s1, remoteEvents, 50),
  })
  const config = dav.config()
  const preview = await actionSync(ctx, config, undefined, true)
  assert.match(preview.text, /将追加: 1/)
  assert.match(preview.text, /导出预演\(dryRun=true，未写入\)/)
  assert.equal(preview.counts.appended, 0)
  assert.equal(dav.writes.length, 0)
  assert.equal(store.get(s1).events.length, 1)

  const result = await actionSync(ctx, config, undefined, false)
  assert.equal(result.counts.appended, 1)
  assert.equal(store.get(s1).events.length, 3)
  assert.ok(dav.writes.some(([method, path]) => method === 'PUT' && path.endsWith(`/devices/this-device/sessions/${s1}.jsonl`)))
  const published = dav.nodes.get(`/dav/sync/devices/this-device/sessions/${s1}.jsonl`).data.toString('utf8')
  assert.match(published, /"text":"c"/)
})

test('uploaded plugin changes update a sync-managed copy; stale device manifests are ignored', async (t) => {
  const home = await useTempHome(t)
  const pluginName = 'demo-plugin'
  const encoded = `${pluginName}-${createHash('sha1').update(pluginName).digest('hex').slice(0, 8)}`
  const installedDir = join(home, 'webdav-sync', 'imported-plugins', encoded)
  await mkdir(installedDir, { recursive: true })
  await writeFile(join(installedDir, 'package.json'), '{"name":"demo-plugin","version":"1.0.0"}')
  await writeFile(join(installedDir, 'index.js'), 'export const version = 1')
  const bundles = [{ name: pluginName, installed: true, enabled: true, version: '1.0.0', source: `link:${installedDir}` }]
  const { ctx, installs, removals } = makeCtx([], bundles)

  const remoteFiles = [
    { rel: 'index.js', data: Buffer.from('export const version = 2') },
    { rel: 'package.json', data: Buffer.from('{"name":"demo-plugin","version":"1.0.1"}') },
  ]
  const contentHash = uploadHash(remoteFiles)
  const manifest = {
    format: 1,
    kind: 'dsh-webdav-sync/plugins',
    deviceId: 'ipad',
    deviceName: 'ipad',
    exportedAt: 200,
    plugins: [{
      name: pluginName,
      version: '1.0.1',
      kind: 'upload',
      contentHash,
      files: remoteFiles.map((file) => ({ path: file.rel, size: file.data.length })),
      fileCount: remoteFiles.length,
      bytes: remoteFiles.reduce((sum, file) => sum + file.data.length, 0),
    }],
  }
  const stale = {
    format: 1,
    kind: 'dsh-webdav-sync/plugins',
    deviceId: 'old-pc',
    deviceName: 'old-pc',
    exportedAt: 100,
    plugins: [{ name: 'ghost-plugin', version: '0.1.0', kind: 'repo', repo: 'https://example.invalid/ghost' }],
  }
  const dav = await startDav(t, {
    '/dav/sync/devices/ipad/plugins.json': JSON.stringify(manifest),
    '/dav/sync/devices/old-pc/plugins.json': JSON.stringify(stale),
    [`/dav/sync/devices/ipad/plugins/${encoded}/index.js`]: remoteFiles[0].data,
    [`/dav/sync/devices/ipad/plugins/${encoded}/package.json`]: remoteFiles[1].data,
  })
  const result = await actionImportPlugins(ctx, dav.config(), undefined, false)
  assert.equal(result.counts.updated, 1)
  assert.equal(result.counts.candidates, 1)
  assert.equal(result.counts.installed, 0)
  assert.equal(result.counts.failed, 0)
  assert.match(result.text, new RegExp(`已更新: ${pluginName}`))
  assert.deepEqual(removals, [pluginName])
  assert.equal(installs.length, 1)
  const newDir = installs[0].spec
  assert.notEqual(newDir, installedDir)
  assert.ok(newDir.startsWith(join(home, 'webdav-sync', 'imported-plugins')))
  assert.equal(installs[0].options.enabled, true)
  assert.equal(await readFile(join(newDir, 'index.js'), 'utf8'), 'export const version = 2')
  assert.equal(await readFile(join(newDir, 'package.json'), 'utf8'), '{"name":"demo-plugin","version":"1.0.1"}')

  bundles[0].source = `link:${newDir}`
  const again = await actionImportPlugins(ctx, dav.config(), undefined, true)
  assert.equal(again.counts.present, 1)
  assert.equal(again.counts.updated, 0)
  assert.equal(installs.length, 1)
})
