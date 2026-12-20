/**
 * dsh-webdav-sync — host half.
 *
 * Faces over one shared core (lib/core.js):
 * - the `webdav_sync` agent tool,
 * - the scheduled auto-sync tick (every 30s it checks whether the configured
 *   interval elapsed, then runs a full sync in the background),
 * - JSON routes for the graphical settings page (lib/api.js), whose browser
 *   half is lib/client.js and also adds the session "..." menu entry.
 *   Settings → 同步 has secondary sections for 对话同步 / 插件同步 / 连接与运行.
 */
import { autoSyncTick, loadConfig, runAction } from './core.js'
import { registerApi } from './api.js'

export const name = 'webdav-sync'
export const inject = ['tools', 'systemPrompt']

const AUTO_SYNC_TICK_MS = 30_000

export function apply(ctx, rowConfig) {
  ctx.tools.register({
    name: 'webdav_sync',
    description:
      'Sync enabled sessions and plugins of the default DSH workspace with a WebDAV server. '
      + 'Sessions are OFF by default; enable each conversation in Settings → 同步 → 对话同步 (content only, or content + file attachments), or from its "..." menu. '
      + 'Installed plugins are also OFF by default; toggle which ones sync in Settings → 同步 → 插件同步 '
      + '(plugins with a repository URL carry the repo address; private local plugins upload their files). '
      + 'The sync workspace is pinned by path when you save settings, so renaming it does not break sync. '
      + 'Actions: status (connection, local sessions, enabled counts, auto-sync), test (probe the WebDAV endpoint), '
      + 'configure (save url/username/password/remoteRoot/autoSyncIntervalMinutes), export (upload this device\'s enabled sessions), '
      + 'import (pull enabled sessions from other devices), import-plugins (install remote plugins only; dryRun previews), '
      + 'sync (export then import). '
      + 'The same actions are also available graphically in DSH Settings → 同步 → 连接与运行.',
    parameters: {
      action: {
        type: 'string',
        required: true,
        description: 'One of: status | test | configure | export | import | import-plugins | sync',
      },
      dryRun: {
        type: 'boolean',
        description: 'For import/sync: plan only, write nothing. Defaults to true.',
      },
      url: { type: 'string', description: 'WebDAV base URL, for action=configure (e.g. https://dav.example.com/dav/)' },
      username: { type: 'string', description: 'WebDAV username, for action=configure' },
      password: { type: 'string', description: 'WebDAV password, for action=configure. Pass "" to clear.' },
      remoteRoot: { type: 'string', description: 'Remote folder for this plugin, default /dsh-sync' },
      workspacePath: { type: 'string', description: 'Workspace directory to sync; pinned by path on save; defaults to the default workspace' },
      deviceName: { type: 'string', description: 'Human-readable device label, stored in device.json' },
      timeoutMs: { type: 'integer', description: 'Per-request timeout in milliseconds, default 20000' },
      autoSyncIntervalMinutes: { type: 'integer', description: 'Auto-sync interval in minutes; default 60, 0 disables auto-sync' },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    timeoutMs: 1_800_000,
    isConcurrencySafe: false,
    async execute(args, exec) {
      const config = await loadConfig(rowConfig)
      const result = await runAction(ctx, config, args, exec.signal, exec.agent?.session)
      return result.text
    },
  })

  // Background auto-sync: a cheap tick decides when the configured interval has elapsed.
  let stopped = false
  let running = false
  const tick = async () => {
    if (stopped || running) return
    running = true
    try {
      await autoSyncTick(ctx, rowConfig)
    } catch {
      // autoSyncTick records its own failures in state.json; never crash the host loop.
    } finally {
      running = false
    }
  }
  ctx.effect(() => {
    const timer = setInterval(() => {
      void tick()
    }, AUTO_SYNC_TICK_MS)
    timer.unref?.()
    return () => {
      stopped = true
      clearInterval(timer)
    }
  })

  // The settings page needs a web server; headless runs simply skip that half.
  ctx.inject(['webServer'], (webCtx) => {
    const disposers = registerApi(webCtx, rowConfig)
    return () => {
      for (const dispose of disposers) {
        try {
          dispose()
        } catch {
          // Route already gone: nothing to undo.
        }
      }
    }
  })
}
