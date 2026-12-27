/**
 * dsh-webdav-sync — browser half.
 *
 * Registers a real page under DSH Settings (`settings.section`) titled 同步.
 * Its secondary menu holds 对话同步 (per-conversation mode picker), 插件同步 and
 * 连接与运行. The page talks to the host half over same-origin JSON routes served
 * by lib/api.js; everything it shows comes from those routes, nothing is duplicated.
 *
 * Loaded by the module loader as a hand-written AMD-style module; no build step.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-webdav-sync',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = 'webdavSync'
    const API_BASE = '/plugins/dsh-webdav-sync/api'
    const GUARD_HEADER = 'x-dsh-webdav-sync'

    const DICT = {
      zh: {
        sectionTitle: '同步',
        connection: 'WebDAV 连接',
        url: '服务器地址',
        urlHint: 'WebDAV 服务地址，例如 https://dav.example.com/dav/（不是插件仓库地址）',
        username: '用户名',
        password: '密码',
        passwordHint: '留空表示不修改已保存的密码',
        passwordStored: '已保存密码',
        passwordMissing: '尚未保存密码',
        remoteRoot: '远端目录',
        remoteRootHint: '默认 /dsh-sync，插件会在其下按设备分目录存放',
        deviceName: '设备名称',
        deviceNameHint: '用于区分不同设备，留空使用主机名',
        workspacePath: '工作区目录',
        workspacePathHint: '保存时会把这个目录固定为同步工作区（默认填入当前默认工作区）；之后工作区改名也不会影响同步',
        timeoutMs: '请求超时(ms)',
        save: '保存配置',
        saving: '保存中…',
        saved: '配置已保存',
        test: '测试连接',
        export: '导出本机会话',
        importPreview: '导入预演',
        importApply: '执行导入',
        syncPreview: '同步预演',
        syncApply: '执行同步',
        dryRunNote: '预演只读不写；执行动作会修改远端或本地会话。',
        workspace: '工作区',
        sessions: '会话',
        device: '本机设备',
        configFile: '配置文件',
        result: '结果',
        noOutput: '还没有执行记录。',
        loading: '读取中…',
        done: '完成',
        currentWorkspace: '默认工作区',
        unknownError: '未知错误',
        missingConfig: '尚未填写 WebDAV 地址，请先保存连接配置。',
        sectionDesc: '把默认工作区的对话与插件双向同步到 WebDAV。默认自动同步全部对话（仅文字）和全部已安装插件，不想同步的只要在下面单独关闭即可。',
        tabsLabel: '同步分类',
        tabSessions: '对话同步',
        tabPlugins: '插件同步',
        tabConnection: '连接与运行',
        autoSyncInterval: '自动同步间隔(分钟)',
        autoSyncIntervalHint: '默认 60 分钟；填 0 关闭自动同步',
        scopeTitle: '选择要同步的对话',
        scopeDesc: '默认自动同步这份工作区里的所有对话，只传文字；需要单独关闭某个对话时，把它设为“关闭同步”。需要传图片和文件时，两端都选“包括文件同步”。',
        sessionsEmpty: '默认工作区里没有可同步的对话',
        sessionsLoadError: '读取对话列表失败',
        sessionsUntitled: '未命名对话',
        sessionsModeAria: '对话「{title}」的同步方式',
        sessionModeSaved: '对话同步设置已更新',
        enabledCount: '已开启同步',
        enabledContent: '仅内容',
        enabledFiles: '包括文件',
        autoSyncTitle: '自动同步',
        autoSyncEvery: '每 {n} 分钟自动同步',
        autoSyncOff: '自动同步已关闭',
        autoSyncNoUrl: '填写并保存 WebDAV 地址后才会自动同步',
        autoSyncNever: '尚未运行过',
        autoSyncLast: '上次运行',
        autoSyncNext: '下次预计',
        autoSyncOk: '成功',
        autoSyncFail: '失败',
        menuTitle: 'WebDAV 同步',
        menuOff: '关闭同步',
        menuContent: '仅内容同步',
        menuFiles: '包括文件同步',
        menuEnabled: '已开启 WebDAV 同步',
        menuDisabled: '已关闭 WebDAV 同步',
        menuFailed: '设置同步模式失败，请重试',
        menuModeError: '读取同步模式失败',
        workspacePinned: '已固定',
        pluginsTitle: '插件同步',
        pluginsDesc: '默认自动同步全部已安装插件。有仓库地址的插件按仓库与版本同步；没有仓库的私人插件上传文件本体，接收端已由本插件安装过的副本也会随文件变化自动更新。',
        pluginsEmpty: '没有可同步的已安装插件',
        pluginRepo: '仓库',
        pluginUpload: '上传文件',
        pluginOn: '已开启',
        pluginOff: '已关闭',
        pluginToggled: '插件同步设置已更新',
        pluginsLoadError: '读取插件列表失败',
        pluginsRemoteCheck: '查看远端插件',
        pluginsRemoteTitle: '远端插件',
        pluginsRemoteEmpty: '远端没有来自其它设备的插件清单（让对方开启插件同步并执行一次导出/同步）',
        pluginsRemoteError: '读取远端插件失败',
        pluginsRemoteInstalled: '本机已安装',
        pluginsRemoteMissing: '可导入',
        pluginsRemoteFrom: '来自',
        pluginsImportPreview: '插件导入预演',
        pluginsImportApply: '导入远端插件',
        pluginsImportHint: '“导入/同步”也会安装远端已开启同步的插件；这里可单独查看、预演、导入插件。',
      },
      en: {
        sectionTitle: 'Sync',
        connection: 'WebDAV connection',
        url: 'Server URL',
        urlHint: 'WebDAV server URL, e.g. https://dav.example.com/dav/ (not a plugin repository URL)',
        username: 'Username',
        password: 'Password',
        passwordHint: 'Leave empty to keep the saved password',
        passwordStored: 'password saved',
        passwordMissing: 'no password saved',
        remoteRoot: 'Remote folder',
        remoteRootHint: 'Defaults to /dsh-sync; sessions are kept per device below it',
        deviceName: 'Device name',
        deviceNameHint: 'Used to tell devices apart; empty uses the host name',
        workspacePath: 'Workspace directory',
        workspacePathHint: 'Saved as the pinned sync workspace (prefilled with the default workspace); renaming the workspace later will not break sync',
        timeoutMs: 'Request timeout (ms)',
        save: 'Save',
        saving: 'Saving…',
        saved: 'Configuration saved',
        test: 'Test connection',
        export: 'Export this device',
        importPreview: 'Preview import',
        importApply: 'Import',
        syncPreview: 'Preview sync',
        syncApply: 'Sync',
        dryRunNote: 'Preview is read-only; apply actions write remote or local sessions.',
        workspace: 'Workspace',
        sessions: 'sessions',
        device: 'This device',
        configFile: 'Config file',
        result: 'Result',
        noOutput: 'Nothing has run yet.',
        loading: 'Loading…',
        done: 'Done',
        currentWorkspace: 'default workspace',
        unknownError: 'unknown error',
        missingConfig: 'No WebDAV URL yet — save the connection first.',
        sectionDesc: 'Two-way sync of default-workspace conversations and plugins over WebDAV. All conversations (text only) and installed plugins sync automatically by default; turn off anything you do not want synced below.',
        tabsLabel: 'Sync sections',
        tabSessions: 'Conversation sync',
        tabPlugins: 'Plugin sync',
        tabConnection: 'Connection & actions',
        autoSyncInterval: 'Auto-sync interval (minutes)',
        autoSyncIntervalHint: 'Default 60 minutes; 0 disables auto-sync',
        scopeTitle: 'Choose conversations to sync',
        scopeDesc: 'All conversations in this workspace sync text by default. Set individual ones to "Sync off" to opt out. To carry images and files, choose "Sync content + files" on both devices.',
        sessionsEmpty: 'No conversations to sync in the default workspace',
        sessionsLoadError: 'Could not load the conversation list',
        sessionsUntitled: 'Untitled conversation',
        sessionsModeAria: 'Sync mode for conversation "{title}"',
        sessionModeSaved: 'Conversation sync setting updated',
        enabledCount: 'Sync enabled',
        enabledContent: 'content only',
        enabledFiles: 'with files',
        autoSyncTitle: 'Auto sync',
        autoSyncEvery: 'Every {n} minutes',
        autoSyncOff: 'Auto sync is off',
        autoSyncNoUrl: 'Save a WebDAV URL first — auto sync stays idle until then',
        autoSyncNever: 'Not run yet',
        autoSyncLast: 'Last run',
        autoSyncNext: 'Next run around',
        autoSyncOk: 'ok',
        autoSyncFail: 'failed',
        menuTitle: 'WebDAV sync',
        menuOff: 'Sync off',
        menuContent: 'Sync content only',
        menuFiles: 'Sync content + files',
        menuEnabled: 'WebDAV sync enabled',
        menuDisabled: 'WebDAV sync off',
        menuFailed: 'Could not update the sync mode — try again',
        menuModeError: 'Could not read the sync mode',
        workspacePinned: 'pinned',
        pluginsTitle: 'Plugin sync',
        pluginsDesc: 'Every installed plugin syncs by default. Repository plugins sync by repo and version; private plugins without a repository upload their files, and copies installed by this plugin update automatically when those files change.',
        pluginsEmpty: 'No installed plugins to sync',
        pluginRepo: 'repository',
        pluginUpload: 'uploaded files',
        pluginOn: 'On',
        pluginOff: 'Off',
        pluginToggled: 'Plugin sync setting updated',
        pluginsLoadError: 'Could not load the plugin list',
        pluginsRemoteCheck: 'Check remote plugins',
        pluginsRemoteTitle: 'Remote plugins',
        pluginsRemoteEmpty: 'No plugin manifests from other devices yet (enable plugin sync there and run an export or sync)',
        pluginsRemoteError: 'Could not read remote plugins',
        pluginsRemoteInstalled: 'installed here',
        pluginsRemoteMissing: 'available',
        pluginsRemoteFrom: 'from',
        pluginsImportPreview: 'Preview plugin import',
        pluginsImportApply: 'Import remote plugins',
        pluginsImportHint: '"Import"/"Sync" also install remote plugins; these buttons preview or import plugins alone.',
      },
    }

    const MODES_EVENT = 'dsh-webdav-sync:modes-changed'

    const TOKEN = {
      page: { display: 'flex', flexDirection: 'column', gap: '18px', maxWidth: '760px' },
      card: {
        border: '1px solid var(--dsw-alias-separator-secondary)',
        borderRadius: '12px',
        background: 'var(--dsw-alias-bg-layer-1)',
        padding: '16px 18px',
        display: 'flex',
        flexDirection: 'column',
        gap: '14px',
      },
      title: { margin: 0, fontSize: '15px', fontWeight: 600, color: 'var(--dsw-alias-label-primary)' },
      desc: { margin: 0, fontSize: '12px', lineHeight: 1.6, color: 'var(--dsw-alias-label-tertiary)' },
      status: {
        display: 'flex', flexWrap: 'wrap', gap: '6px 14px',
        fontSize: '12px', color: 'var(--dsw-alias-label-secondary)',
      },
      grid: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' },
      field: { display: 'flex', flexDirection: 'column', gap: '6px', minWidth: 0 },
      fieldWide: { display: 'flex', flexDirection: 'column', gap: '6px', gridColumn: '1 / -1' },
      label: { fontSize: '12px', fontWeight: 500, color: 'var(--dsw-alias-label-secondary)' },
      hint: { fontSize: '11px', lineHeight: 1.5, color: 'var(--dsw-alias-label-tertiary)' },
      row: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' },
      tabs: { display: 'flex', flexWrap: 'wrap', gap: '6px' },
      pre: {
        margin: 0, padding: '10px 12px', borderRadius: '8px',
        background: 'var(--dsw-alias-bg-layer-2)', color: 'var(--dsw-alias-label-primary)',
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
        fontSize: '12px', lineHeight: 1.6, whiteSpace: 'pre-wrap', wordBreak: 'break-word',
        maxHeight: '340px', overflow: 'auto',
      },
      message: { fontSize: '12px', lineHeight: 1.6, color: 'var(--dsw-alias-label-secondary)' },
    }

    function inputStyle() {
      return {
        width: '100%',
        boxSizing: 'border-box',
        padding: '8px 10px',
        borderRadius: '8px',
        border: '1px solid var(--dsw-alias-separator-secondary)',
        background: 'var(--dsw-alias-bg-layer-2)',
        color: 'var(--dsw-alias-label-primary)',
        fontSize: '13px',
        outline: 'none',
      }
    }

    function buttonStyle(primary, disabled) {
      const style = {
        borderRadius: '8px',
        padding: '7px 14px',
        fontSize: '13px',
        fontWeight: 500,
        cursor: disabled ? 'default' : 'pointer',
        opacity: disabled ? 0.5 : 1,
        border: '1px solid var(--dsw-alias-separator-secondary)',
        background: 'transparent',
        color: 'var(--dsw-alias-label-primary)',
      }
      if (primary) {
        style.background = 'var(--dsw-alias-button-primary-fill)'
        style.color = 'var(--dsw-alias-label-primary-foreground)'
        style.border = '1px solid transparent'
      }
      return style
    }

    function tabStyle(active) {
      return {
        borderRadius: '8px',
        padding: '7px 16px',
        fontSize: '13px',
        fontWeight: active ? 600 : 500,
        cursor: 'pointer',
        border: active ? '1px solid transparent' : '1px solid var(--dsw-alias-separator-secondary)',
        background: active ? 'var(--dsw-alias-button-primary-fill)' : 'transparent',
        color: active ? 'var(--dsw-alias-label-primary-foreground)' : 'var(--dsw-alias-label-secondary)',
      }
    }

    function describeError(error) {
      return error instanceof Error ? error.message : String(error)
    }

    function Field(props) {
      return h('div', { style: props.wide ? TOKEN.fieldWide : TOKEN.field },
        h('label', { style: TOKEN.label }, props.label),
        props.input,
        props.hint ? h('span', { style: TOKEN.hint }, props.hint) : null,
      )
    }

    function Button(props) {
      return h('button', {
        type: 'button',
        style: buttonStyle(props.primary, props.disabled),
        disabled: props.disabled,
        onClick: props.onClick,
      }, props.label)
    }

    async function readJson(response) {
      const data = await response.json().catch(() => null)
      if (!response.ok) {
        const detail = data && typeof data.error === 'string' ? data.error : `HTTP ${response.status}`
        throw new Error(detail)
      }
      if (data === null || data.ok !== true) {
        throw new Error(data && typeof data.error === 'string' ? data.error : 'invalid response')
      }
      return data
    }

    function Section(props) {
      const t = typeof props.t === 'function'
        ? props.t
        : (key) => (DICT.zh[key] !== undefined ? DICT.zh[key] : key)
      const [state, setState] = React.useState(null)
      const [form, setForm] = React.useState(null)
      const [busy, setBusy] = React.useState('')
      const [message, setMessage] = React.useState(null)
      const [output, setOutput] = React.useState('')
      const [loadError, setLoadError] = React.useState('')
      const [remotePlugins, setRemotePlugins] = React.useState(null)
      const [tab, setTab] = React.useState('sessions')
      const [sessions, setSessions] = React.useState(null)
      const [sessionsError, setSessionsError] = React.useState('')

      const applyState = React.useCallback((data) => {
        const config = data.config || {}
        setState(data)
        setForm({
          url: config.url || '',
          username: config.username || '',
          password: '',
          remoteRoot: config.remoteRoot || '/dsh-sync',
          deviceName: config.deviceName || '',
          workspacePath: config.workspacePath || (data.workspace && data.workspace.path) || '',
          timeoutMs: String(config.timeoutMs || 20000),
          autoSyncIntervalMinutes: String(config.autoSyncIntervalMinutes === undefined ? 60 : config.autoSyncIntervalMinutes),
        })
      }, [])

      const refresh = React.useCallback(async (resetForm) => {
        const response = await fetch(`${API_BASE}/state`, {
          headers: { [GUARD_HEADER]: '1' },
          cache: 'no-store',
        })
        const data = await readJson(response)
        if (resetForm === false) setState(data)
        else applyState(data)
      }, [applyState])

      const loadSessions = React.useCallback(async () => {
        try {
          const response = await fetch(`${API_BASE}/sessions`, {
            headers: { [GUARD_HEADER]: '1' },
            cache: 'no-store',
          })
          const data = await readJson(response)
          setSessions(Array.isArray(data.sessions) ? data.sessions : [])
          setSessionsError('')
        } catch (error) {
          setSessionsError(describeError(error))
        }
      }, [])

      React.useEffect(() => {
        let cancelled = false
        refresh().catch((error) => {
          if (!cancelled) setLoadError(describeError(error))
        })
        void loadSessions()
        return () => { cancelled = true }
      }, [refresh, loadSessions])

      // Sync modes can also be changed from the session "..." menu; keep counts, list and auto-sync status fresh
      // without clobbering unsaved form edits.
      React.useEffect(() => {
        const onModes = () => {
          refresh(false).catch(() => {})
          void loadSessions()
        }
        window.addEventListener(MODES_EVENT, onModes)
        const timer = setInterval(() => {
          refresh(false).catch(() => {})
        }, 30_000)
        return () => {
          window.removeEventListener(MODES_EVENT, onModes)
          clearInterval(timer)
        }
      }, [refresh, loadSessions])

      const setField = (key) => (event) => {
        const value = event && event.target ? event.target.value : ''
        setForm((prev) => (prev === null ? prev : { ...prev, [key]: value }))
      }

      const run = async (action, extra) => {
        setBusy(action)
        setMessage(null)
        try {
          const response = await fetch(`${API_BASE}/action`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', [GUARD_HEADER]: '1' },
            body: JSON.stringify({ action, ...(extra || {}) }),
          })
          const data = await readJson(response)
          if (typeof data.text === 'string') setOutput(data.text)
          if (action === 'configure') {
            await refresh()
            await loadSessions()
            setMessage({ kind: 'ok', text: t('saved') })
          } else {
            if (action === 'import-plugins' || action === 'import' || action === 'sync') {
              await refresh(false).catch(() => {})
              if (action !== 'import-plugins') await loadSessions()
              setRemotePlugins(null)
            }
            setMessage({ kind: 'ok', text: t('done') })
          }
        } catch (error) {
          setMessage({ kind: 'error', text: describeError(error) })
        } finally {
          setBusy('')
        }
      }

      const save = () => {
        if (form === null) return
        const payload = {
          action: 'configure',
          url: form.url,
          username: form.username,
          remoteRoot: form.remoteRoot,
          workspacePath: form.workspacePath,
          deviceName: form.deviceName,
        }
        const timeout = Number(form.timeoutMs)
        if (Number.isFinite(timeout) && timeout > 0) payload.timeoutMs = Math.round(timeout)
        const interval = Number(form.autoSyncIntervalMinutes)
        if (Number.isFinite(interval) && interval >= 0) payload.autoSyncIntervalMinutes = Math.round(interval)
        if (form.password !== '') payload.password = form.password
        void run('configure', payload)
      }

      const togglePlugin = async (plugin) => {
        setBusy('plugin')
        setMessage(null)
        try {
          const response = await fetch(`${API_BASE}/plugin-mode`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', [GUARD_HEADER]: '1' },
            body: JSON.stringify({ name: plugin.name, enabled: plugin.enabled !== true }),
          })
          await readJson(response)
          await refresh(false)
          setMessage({ kind: 'ok', text: `${t('pluginToggled')}: ${plugin.name}` })
        } catch (error) {
          setMessage({ kind: 'error', text: describeError(error) })
        } finally {
          setBusy('')
        }
      }

      const setSessionMode = async (session, mode) => {
        setBusy('session')
        setMessage(null)
        const title = session.title || t('sessionsUntitled')
        try {
          const response = await fetch(`${API_BASE}/session-mode`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', [GUARD_HEADER]: '1' },
            body: JSON.stringify({ sessionId: session.id, mode }),
          })
          await readJson(response)
          setSessions((prev) => (Array.isArray(prev) ? prev.map((item) => (item.id === session.id ? { ...item, mode } : item)) : prev))
          await refresh(false)
          setMessage({ kind: 'ok', text: `${t('sessionModeSaved')}: ${title}` })
        } catch (error) {
          setMessage({ kind: 'error', text: describeError(error) })
          void loadSessions()
        } finally {
          setBusy('')
        }
      }

      const checkRemotePlugins = async () => {
        setBusy('remote-plugins')
        setMessage(null)
        try {
          const response = await fetch(`${API_BASE}/remote-plugins`, {
            headers: { [GUARD_HEADER]: '1' },
            cache: 'no-store',
          })
          const data = await readJson(response)
          setRemotePlugins(data)
          if (data && data.ok === false) setMessage({ kind: 'error', text: String(data.error || t('pluginsRemoteError')) })
        } catch (error) {
          setRemotePlugins({ ok: false, error: describeError(error), plugins: [] })
          setMessage({ kind: 'error', text: describeError(error) })
        } finally {
          setBusy('')
        }
      }

      const disabled = busy !== ''
      const config = state ? state.config : null
      const hasUrl = Boolean(config && config.url)

      const statusNode = (() => {
        if (loadError !== '') return h('div', { style: TOKEN.status }, `⚠ ${loadError}`)
        if (state === null) return h('div', { style: TOKEN.status }, t('loading'))
        const parts = []
        if (state.workspace) {
          parts.push(`${t('workspace')}: ${state.workspace.title} — ${state.workspace.path} · ${state.workspace.sessionCount} ${t('sessions')}${state.workspace.pinned ? ` · ${t('workspacePinned')}` : ''}`)
        } else if (state.workspaceError) {
          parts.push(`⚠ ${state.workspaceError}`)
        }
        if (config) parts.push(`${t('device')}: ${config.deviceName} (${config.deviceId})`)
        if (config && config.configFile) parts.push(`${t('configFile')}: ${config.configFile}`)
        return h('div', { style: TOKEN.status }, parts.map((part) => h('span', { key: part }, part)))
      })()

      const inputs = form === null ? null : h('div', { style: TOKEN.grid },
        h(Field, {
          label: t('url'),
          wide: true,
          hint: t('urlHint'),
          input: h('input', {
            style: inputStyle(),
            value: form.url,
            placeholder: 'https://dav.example.com/dav/',
            onChange: setField('url'),
            disabled,
            spellCheck: false,
          }),
        }),
        h(Field, {
          label: t('username'),
          input: h('input', { style: inputStyle(), value: form.username, onChange: setField('username'), disabled, spellCheck: false }),
        }),
        h(Field, {
          label: t('password'),
          hint: config && config.hasPassword ? `${t('passwordStored')} (${config.passwordMask})` : t('passwordMissing'),
          input: h('input', {
            style: inputStyle(),
            type: 'password',
            value: form.password,
            placeholder: t('passwordHint'),
            onChange: setField('password'),
            disabled,
            autoComplete: 'new-password',
          }),
        }),
        h(Field, {
          label: t('remoteRoot'),
          hint: t('remoteRootHint'),
          input: h('input', { style: inputStyle(), value: form.remoteRoot, onChange: setField('remoteRoot'), disabled, spellCheck: false }),
        }),
        h(Field, {
          label: t('timeoutMs'),
          input: h('input', { style: inputStyle(), value: form.timeoutMs, onChange: setField('timeoutMs'), disabled, inputMode: 'numeric' }),
        }),
        h(Field, {
          label: t('deviceName'),
          hint: t('deviceNameHint'),
          input: h('input', { style: inputStyle(), value: form.deviceName, onChange: setField('deviceName'), disabled }),
        }),
        h(Field, {
          label: t('autoSyncInterval'),
          hint: t('autoSyncIntervalHint'),
          input: h('input', { style: inputStyle(), value: form.autoSyncIntervalMinutes, onChange: setField('autoSyncIntervalMinutes'), disabled, inputMode: 'numeric' }),
        }),
        h(Field, {
          label: t('workspacePath'),
          wide: true,
          hint: t('workspacePathHint'),
          input: h('input', { style: inputStyle(), value: form.workspacePath, onChange: setField('workspacePath'), disabled, spellCheck: false }),
        }),
      )

      const enabledSessions = Array.isArray(sessions) ? sessions.filter((session) => session.mode === 'content' || session.mode === 'files') : []
      const enabledIds = enabledSessions.map((session) => session.id)
      const contentCount = enabledSessions.filter((session) => session.mode === 'content').length
      const filesCount = enabledSessions.length - contentCount
      const autoSync = state ? state.autoSync : null
      const formatTime = (ts) => {
        try {
          return new Date(ts).toLocaleString()
        } catch {
          return String(ts)
        }
      }
      const autoSyncLines = []
      if (autoSync) {
        autoSyncLines.push(autoSync.intervalMinutes > 0
          ? t('autoSyncEvery').replace('{n}', String(autoSync.intervalMinutes))
          : t('autoSyncOff'))
        if (autoSync.intervalMinutes > 0 && !(state && state.config && state.config.url)) autoSyncLines.push(t('autoSyncNoUrl'))
        if (autoSync.lastRunAt !== null) {
          const suffix = autoSync.lastOk
            ? `${t('autoSyncOk')}${autoSync.lastSummary ? ` — ${autoSync.lastSummary}` : ''}`
            : `${t('autoSyncFail')}${autoSync.lastError ? ` — ${autoSync.lastError}` : ''}`
          autoSyncLines.push(`${t('autoSyncLast')}: ${formatTime(autoSync.lastRunAt)} ${suffix}`)
        } else {
          autoSyncLines.push(`${t('autoSyncLast')}: ${t('autoSyncNever')}`)
        }
        if (autoSync.enabled && autoSync.nextRunAt) autoSyncLines.push(`${t('autoSyncNext')}: ${formatTime(autoSync.nextRunAt)}`)
      }
      const sessionsNode = (() => {
        const error = sessionsError === ''
          ? null
          : h('div', { role: 'alert', style: TOKEN.message }, `⚠ ${t('sessionsLoadError')}: ${sessionsError}`)
        if (sessions === null) return error !== null ? error : h('div', { style: TOKEN.status }, t('loading'))
        if (sessions.length === 0) {
          return h(React.Fragment, null, error, h('div', { style: TOKEN.status }, t('sessionsEmpty')))
        }
        const rows = sessions.map((session) => {
          const title = session.title || t('sessionsUntitled')
          const mode = session.mode === 'files' || session.mode === 'content' ? session.mode : 'off'
          return h('div', {
            key: session.id,
            style: {
              display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 12px', justifyContent: 'space-between',
              padding: '8px 0',
              borderTop: '1px solid var(--dsw-alias-separator-secondary)',
            },
          },
          h('div', { style: { display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0, flex: '1 1 200px' } },
            h('div', { style: { fontSize: '13px', color: 'var(--dsw-alias-label-primary)', wordBreak: 'break-word' } }, title),
            Number.isFinite(session.createdAt) ? h('div', { style: TOKEN.hint }, formatTime(session.createdAt)) : null,
          ),
          h('select', {
            style: { ...inputStyle(), width: 'auto', maxWidth: '100%', flex: '0 0 auto', padding: '6px 8px', cursor: disabled ? 'default' : 'pointer' },
            value: mode,
            'aria-label': t('sessionsModeAria').replace('{title}', title),
            disabled,
            onChange: (event) => { void setSessionMode(session, event.target.value) },
          }, [
            h('option', { key: 'off', value: 'off' }, t('menuOff')),
            h('option', { key: 'content', value: 'content' }, t('menuContent')),
            h('option', { key: 'files', value: 'files' }, t('menuFiles')),
          ]),
          )
        })
        return h(React.Fragment, null, error, h('div', { style: { display: 'flex', flexDirection: 'column' } }, rows))
      })()
      const scopeNode = state === null ? null : h('div', { style: TOKEN.card },
        h('h3', { style: TOKEN.title }, t('scopeTitle')),
        h('p', { style: TOKEN.desc }, t('scopeDesc')),
        h('div', { style: TOKEN.status },
          h('span', null, `${t('enabledCount')}: ${enabledIds.length} (${t('enabledContent')} ${contentCount} / ${t('enabledFiles')} ${filesCount})`),
        ),
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px', borderTop: '1px solid var(--dsw-alias-separator-secondary)', paddingTop: '12px' } },
          h('h3', { style: TOKEN.title }, t('autoSyncTitle')),
          h('div', { style: TOKEN.status }, autoSyncLines.map((line) => h('span', { key: line }, line))),
        ),
        sessionsNode,
      )

      const plugins = state && Array.isArray(state.plugins) ? state.plugins : []
      const remotePluginsNode = (() => {
        if (remotePlugins === null) return null
        if (remotePlugins.ok === false) return h('div', { style: TOKEN.message }, `⚠ ${t('pluginsRemoteError')}: ${remotePlugins.error || ''}`)
        const list = Array.isArray(remotePlugins.plugins) ? remotePlugins.plugins : []
        const errors = Array.isArray(remotePlugins.errors) ? remotePlugins.errors : []
        return h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
          h('div', { style: TOKEN.hint }, `${t('pluginsRemoteTitle')}: ${list.length}`),
          errors.map((error, index) => h('div', { key: `err-${index}`, style: TOKEN.message }, `⚠ ${error}`)),
          list.length === 0
            ? h('div', { style: TOKEN.status }, t('pluginsRemoteEmpty'))
            : list.map((plugin) => h('div', {
              key: plugin.name,
              style: { display: 'flex', justifyContent: 'space-between', gap: '10px', fontSize: '13px', color: 'var(--dsw-alias-label-primary)' },
            },
              h('span', null, `${plugin.name}${plugin.version ? ` · ${plugin.version}` : ''}`),
              h('span', { style: TOKEN.hint }, `${plugin.installed ? t('pluginsRemoteInstalled') : t('pluginsRemoteMissing')} · ${t('pluginsRemoteFrom')} ${plugin.device}`),
            )),
        )
      })()
      const pluginsNode = state === null ? null : h('div', { style: TOKEN.card },
        h('h3', { style: TOKEN.title }, t('pluginsTitle')),
        h('p', { style: TOKEN.desc }, t('pluginsDesc')),
        state.pluginsError ? h('div', { style: TOKEN.message }, `⚠ ${t('pluginsLoadError')}: ${state.pluginsError}`) : null,
        plugins.length === 0
          ? h('div', { style: TOKEN.status }, t('pluginsEmpty'))
          : h('div', { style: { display: 'flex', flexDirection: 'column' } },
            plugins.map((plugin, index) => h('div', {
              key: plugin.name,
              style: {
                display: 'flex', alignItems: 'center', gap: '12px', justifyContent: 'space-between',
                padding: '8px 0',
                borderTop: index === 0 ? 'none' : '1px solid var(--dsw-alias-separator-secondary)',
              },
            },
            h('div', { style: { display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0, flex: 1 } },
              h('div', { style: { fontSize: '13px', color: 'var(--dsw-alias-label-primary)', wordBreak: 'break-word' } }, `${plugin.name}${plugin.version ? ` · ${plugin.version}` : ''}`),
              h('div', { style: TOKEN.hint }, `${plugin.kind === 'repo' ? t('pluginRepo') : t('pluginUpload')}${plugin.repo ? `: ${plugin.repo}` : ''}`),
            ),
            h('button', {
              type: 'button',
              role: 'switch',
              'aria-checked': plugin.enabled === true,
              'aria-label': plugin.name,
              disabled,
              onClick: () => void togglePlugin(plugin),
              style: {
                ...buttonStyle(false, disabled),
                whiteSpace: 'nowrap',
                ...(plugin.enabled === true ? { background: 'var(--dsw-alias-button-primary-fill)', color: 'var(--dsw-alias-label-primary-foreground)', border: '1px solid transparent' } : {}),
              },
            }, plugin.enabled === true ? t('pluginOn') : t('pluginOff')),
            )),
          ),
        h('div', { style: TOKEN.row },
          h(Button, { label: t('pluginsRemoteCheck'), disabled: disabled || !hasUrl, onClick: () => void checkRemotePlugins() }),
          h(Button, { label: t('pluginsImportPreview'), disabled: disabled || !hasUrl, onClick: () => void run('import-plugins', { dryRun: true }) }),
          h(Button, { label: t('pluginsImportApply'), primary: true, disabled: disabled || !hasUrl, onClick: () => void run('import-plugins', { dryRun: false }) }),
        ),
        h('span', { style: TOKEN.hint }, t('pluginsImportHint')),
        remotePluginsNode,
      )

      const connectionNode = h('div', { style: TOKEN.card },
        h('h3', { style: TOKEN.title }, t('connection')),
        inputs,
        h('div', { style: TOKEN.row },
          h(Button, { label: busy === 'configure' ? t('saving') : t('save'), primary: true, disabled, onClick: save }),
          h(Button, { label: t('test'), disabled: disabled || !hasUrl, onClick: () => void run('test') }),
        ),
      )
      const resultNode = h('div', { style: TOKEN.card },
        h('h3', { style: TOKEN.title }, t('result')),
        h('div', { style: TOKEN.row },
          h(Button, { label: t('export'), disabled: disabled || !hasUrl, onClick: () => void run('export') }),
          h(Button, { label: t('importPreview'), disabled: disabled || !hasUrl, onClick: () => void run('import', { dryRun: true }) }),
          h(Button, { label: t('importApply'), primary: true, disabled: disabled || !hasUrl, onClick: () => void run('import', { dryRun: false }) }),
          h(Button, { label: t('syncPreview'), disabled: disabled || !hasUrl, onClick: () => void run('sync', { dryRun: true }) }),
          h(Button, { label: t('syncApply'), primary: true, disabled: disabled || !hasUrl, onClick: () => void run('sync', { dryRun: false }) }),
        ),
        h('span', { style: TOKEN.hint }, t('dryRunNote')),
        h('pre', { style: TOKEN.pre }, output !== '' ? output : t('noOutput')),
      )
      const tabs = [
        { id: 'sessions', label: t('tabSessions') },
        { id: 'plugins', label: t('tabPlugins') },
        { id: 'connection', label: t('tabConnection') },
      ]
      const tabsNode = h('nav', { 'aria-label': t('tabsLabel'), style: TOKEN.tabs }, tabs.map((item) => h('button', {
        key: item.id,
        type: 'button',
        style: tabStyle(tab === item.id),
        'aria-current': tab === item.id ? 'page' : undefined,
        onClick: () => {
          setMessage(null)
          setTab(item.id)
        },
      }, item.label)))
      const messageNode = message === null
        ? null
        : h('div', { role: message.kind === 'error' ? 'alert' : 'status', style: TOKEN.message }, `${message.kind === 'ok' ? '✅' : '⚠'} ${message.text}`)

      return h('div', { style: TOKEN.page },
        h('div', { style: TOKEN.card },
          h('h2', { style: TOKEN.title }, t('sectionTitle')),
          h('p', { style: TOKEN.desc }, t('sectionDesc')),
          statusNode,
        ),
        tabsNode,
        messageNode,
        tab === 'sessions' ? scopeNode : null,
        tab === 'plugins' ? pluginsNode : null,
        tab === 'connection' ? h(React.Fragment, null, connectionNode, resultNode) : null,
      )
    }

    return {
      inject: ['slots', 'locale', 'contextMenus'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh: DICT.zh, en: DICT.en }))
        const translate = ctx.locale.bind(NS)
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'webdav-sync',
          order: 13,
          locale: NS,
          label: () => translate('sectionTitle'),
        }, Section))

        // Session "..." menu: only for sessions of the sync workspace. Users pick
        // one of off / content only / content + files; the check mark marks the current mode.
        const modeToLabel = (mode) => translate(mode === 'files' ? 'menuFiles' : mode === 'content' ? 'menuContent' : 'menuOff')
        const buildAction = (sessionId, targetMode, currentMode) => ({
          id: targetMode,
          label: `${currentMode === targetMode ? '✓ ' : ''}${modeToLabel(targetMode)}`,
          failureLabel: translate('menuFailed'),
          run: async () => {
            const response = await fetch(`${API_BASE}/session-mode`, {
              method: 'POST',
              headers: { 'content-type': 'application/json', [GUARD_HEADER]: '1' },
              body: JSON.stringify({ sessionId, mode: targetMode }),
            })
            await readJson(response)
            ctx.contextMenus.notify(translate(targetMode === 'off' ? 'menuDisabled' : 'menuEnabled'), true)
            window.dispatchEvent(new CustomEvent(MODES_EVENT))
          },
        })
        ctx.effect(() => ctx.contextMenus.register({
          id: 'dsh-webdav-sync:session-sync',
          target: 'session',
          order: 520,
          resolve: async (target, signal) => {
            const sessionId = target && target.value ? target.value.sessionId : ''
            if (typeof sessionId !== 'string' || sessionId === '') return []
            let info
            try {
              const response = await fetch(`${API_BASE}/session-mode?sessionId=${encodeURIComponent(sessionId)}`, {
                headers: { [GUARD_HEADER]: '1' },
                cache: 'no-store',
                signal,
              })
              info = await readJson(response)
            } catch {
              return []
            }
            if (!info || info.allowed !== true) return []
            const current = info.mode === 'files' || info.mode === 'content' ? info.mode : 'off'
            return [{
              id: 'webdav-sync',
              label: translate('menuTitle'),
              children: [
                buildAction(sessionId, 'off', current),
                buildAction(sessionId, 'content', current),
                buildAction(sessionId, 'files', current),
              ],
            }]
          },
        }))
      },
    }
  },
})
