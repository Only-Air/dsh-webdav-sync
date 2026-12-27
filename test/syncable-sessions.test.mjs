import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { syncableSessions } from '../lib/core.js'

const WORKSPACE_PATH = 'C:\\work\\default-workspace'

async function useTempHome(t) {
  const home = await mkdtemp(join(tmpdir(), 'dsh-webdav-sync-test-'))
  const previous = process.env.DSH_HOME
  process.env.DSH_HOME = home
  t.after(async () => {
    if (previous === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous
    await rm(home, { recursive: true, force: true })
  })
  await mkdir(join(home, 'webdav-sync'), { recursive: true })
  return home
}

function makeCtx({ records = [], snapshotFor }) {
  const calls = []
  const workspace = { title: 'default-workspace', path: WORKSPACE_PATH, sessionIds: ['session-a', 'session-extra'] }
  const services = {
    workspaceRegistry: { resolveByPath: async (path) => (path === WORKSPACE_PATH ? workspace : undefined) },
    sessionQuery: {
      filterSessions: async (filters) => {
        calls.push(['filterSessions', filters])
        if (!Array.isArray(records)) throw new Error('cwd index unavailable')
        return records
      },
      readTitleSnapshots: async (ids) => {
        calls.push(['readTitleSnapshots', ids])
        return ids.map((id) => snapshotFor(id))
      },
    },
  }
  return { ctx: { get: (key) => services[key] }, calls }
}

test('syncableSessions lists sync-workspace conversations with modes and skips subagents', async (t) => {
  const home = await useTempHome(t)
  await writeFile(join(home, 'webdav-sync', 'sessions.json'), JSON.stringify({
    format: 1,
    sessions: {
      'session-b': 'files',
      'session-a': 'off',
      'session-extra': 'content',
      'session-sub': 'content',
      'session-missing': 'files',
    },
  }))
  const headers = {
    'session-sub': { id: 'session-sub', title: 'Subagent', createdAt: 300, origin: 'subagent' },
    'session-b': { id: 'session-b', title: 'Second', createdAt: 200 },
    'session-a': { id: 'session-a', title: '', createdAt: 100 },
    'session-extra': { id: 'session-extra', title: 'Extra', createdAt: 50 },
  }
  const { ctx, calls } = makeCtx({
    records: ['session-sub', 'session-broken', 'session-b', 'session-a'].map((id) => ({ header: { id } })),
    snapshotFor: (id) => (id === 'session-broken'
      ? { sessionId: id, status: 'rejected', reason: new Error('read failed') }
      : { sessionId: id, status: 'fulfilled', value: { session: headers[id], ...(headers[id].title ? { title: { title: headers[id].title } } : {}) } }),
  })

  const sessions = await syncableSessions(ctx, { workspacePath: WORKSPACE_PATH, includeSubagents: false })

  assert.deepEqual(sessions, [
    { id: 'session-b', title: 'Second', createdAt: 200, mode: 'files' },
    { id: 'session-a', title: '', createdAt: 100, mode: 'off' },
    { id: 'session-extra', title: 'Extra', createdAt: 50, mode: 'content' },
  ])
  assert.deepEqual(calls[1], ['readTitleSnapshots', ['session-sub', 'session-broken', 'session-b', 'session-a', 'session-extra']])
})

test('syncableSessions falls back to registered workspace session ids when the cwd filter fails', async (t) => {
  await useTempHome(t)
  const { ctx } = makeCtx({
    records: null,
    snapshotFor: (id) => ({ sessionId: id, status: 'fulfilled', value: { session: { id, title: '', createdAt: 1 } } }),
  })

  const sessions = await syncableSessions(ctx, { workspacePath: WORKSPACE_PATH })

  assert.deepEqual(sessions, [
    { id: 'session-a', title: '', createdAt: 1, mode: 'content' },
    { id: 'session-extra', title: '', createdAt: 1, mode: 'content' },
  ])
})
