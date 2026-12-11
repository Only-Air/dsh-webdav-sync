/**
 * dsh-webdav-sync — host half.
 *
 * Two faces over one shared core (lib/core.js):
 * - the `webdav_sync` agent tool,
 * - JSON routes for the graphical settings page (lib/api.js), whose browser
 *   half is lib/client.js.
 */
import { loadConfig, runAction } from './core.js'
import { registerApi } from './api.js'

export const name = 'webdav-sync'
export const inject = ['tools', 'systemPrompt']

export function apply(ctx, rowConfig) {
  ctx.tools.register({
    name: 'webdav_sync',
    description:
      'Sync the default DSH workspace session logs with a WebDAV server. '
      + 'Actions: status (show connection + local session count), test (probe the WebDAV endpoint), '
      + 'configure (save url/username/password/remoteRoot), export (upload this device\'s sessions), '
      + 'import (pull sessions from other devices), sync (export then import). '
      + 'Image and file attachments are never uploaded; conversation text only. '
      + 'The same actions are also available graphically in DSH Settings → 同步 (WebDAV).',
    parameters: {
      action: {
        type: 'string',
        required: true,
        description: 'One of: status | test | configure | export | import | sync',
      },
      dryRun: {
        type: 'boolean',
        description: 'For import/sync: plan only, write nothing. Defaults to true.',
      },
      url: { type: 'string', description: 'WebDAV base URL, for action=configure (e.g. https://dav.example.com/dav/)' },
      username: { type: 'string', description: 'WebDAV username, for action=configure' },
      password: { type: 'string', description: 'WebDAV password, for action=configure. Pass "" to clear.' },
      remoteRoot: { type: 'string', description: 'Remote folder for this plugin, default /dsh-sync' },
      workspacePath: { type: 'string', description: 'Workspace directory to sync; defaults to the default workspace' },
      deviceName: { type: 'string', description: 'Human-readable device label, stored in device.json' },
      timeoutMs: { type: 'integer', description: 'Per-request timeout in milliseconds, default 20000' },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    timeoutMs: 600_000,
    isConcurrencySafe: false,
    async execute(args, exec) {
      const config = await loadConfig(rowConfig)
      const result = await runAction(ctx, config, args, exec.signal, exec.agent?.session)
      return result.text
    },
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
