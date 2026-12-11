/**
 * dsh-webdav-sync — browser half.
 *
 * Registers a real page under DSH Settings (`settings.section`) titled 同步.
 * The page talks to the host half over same-origin JSON routes served by
 * lib/api.js; everything it shows comes from those routes, nothing is duplicated.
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
        sectionDesc: '把默认工作区的会话文本与 WebDAV 服务器双向同步；附件不同步。',
        connection: 'WebDAV 连接',
        url: '服务器地址',
        urlHint: '例如 https://dav.example.com/dav/',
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
        workspacePathHint: '留空使用 DSH 默认工作区',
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
      },
      en: {
        sectionTitle: 'Sync',
        sectionDesc: 'Two-way sync of default-workspace session text over WebDAV. Attachments are not synced.',
        connection: 'WebDAV connection',
        url: 'Server URL',
        urlHint: 'e.g. https://dav.example.com/dav/',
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
        workspacePathHint: 'Empty uses the DSH default workspace',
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
      },
    }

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

      const applyState = React.useCallback((data) => {
        const config = data.config || {}
        setState(data)
        setForm({
          url: config.url || '',
          username: config.username || '',
          password: '',
          remoteRoot: config.remoteRoot || '/dsh-sync',
          deviceName: config.deviceName || '',
          workspacePath: config.workspacePath || '',
          timeoutMs: String(config.timeoutMs || 20000),
        })
      }, [])

      const refresh = React.useCallback(async () => {
        const response = await fetch(`${API_BASE}/state`, {
          headers: { [GUARD_HEADER]: '1' },
          cache: 'no-store',
        })
        applyState(await readJson(response))
      }, [applyState])

      React.useEffect(() => {
        let cancelled = false
        refresh().catch((error) => {
          if (!cancelled) setLoadError(describeError(error))
        })
        return () => { cancelled = true }
      }, [refresh])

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
            setMessage({ kind: 'ok', text: t('saved') })
          } else {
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
        if (form.password !== '') payload.password = form.password
        void run('configure', payload)
      }

      const disabled = busy !== ''
      const config = state ? state.config : null
      const hasUrl = Boolean(config && config.url)

      const statusNode = (() => {
        if (loadError !== '') return h('div', { style: TOKEN.status }, `⚠ ${loadError}`)
        if (state === null) return h('div', { style: TOKEN.status }, t('loading'))
        const parts = []
        if (state.workspace) {
          parts.push(`${t('workspace')}: ${state.workspace.title} — ${state.workspace.path} · ${state.workspace.sessionCount} ${t('sessions')}`)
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
          label: t('workspacePath'),
          wide: true,
          hint: t('workspacePathHint'),
          input: h('input', { style: inputStyle(), value: form.workspacePath, onChange: setField('workspacePath'), disabled, spellCheck: false }),
        }),
      )

      return h('div', { style: TOKEN.page },
        h('div', { style: TOKEN.card },
          h('h2', { style: TOKEN.title }, t('sectionTitle')),
          h('p', { style: TOKEN.desc }, t('sectionDesc')),
          statusNode,
        ),
        h('div', { style: TOKEN.card },
          h('h3', { style: TOKEN.title }, t('connection')),
          inputs,
          h('div', { style: TOKEN.row },
            h(Button, { label: busy === 'configure' ? t('saving') : t('save'), primary: true, disabled, onClick: save }),
            h(Button, { label: t('test'), disabled: disabled || !hasUrl, onClick: () => void run('test') }),
          ),
        ),
        h('div', { style: TOKEN.card },
          h('h3', { style: TOKEN.title }, t('result')),
          h('div', { style: TOKEN.row },
            h(Button, { label: t('export'), disabled: disabled || !hasUrl, onClick: () => void run('export') }),
            h(Button, { label: t('importPreview'), disabled: disabled || !hasUrl, onClick: () => void run('import', { dryRun: true }) }),
            h(Button, { label: t('importApply'), primary: true, disabled: disabled || !hasUrl, onClick: () => void run('import', { dryRun: false }) }),
            h(Button, { label: t('syncPreview'), disabled: disabled || !hasUrl, onClick: () => void run('sync', { dryRun: true }) }),
            h(Button, { label: t('syncApply'), primary: true, disabled: disabled || !hasUrl, onClick: () => void run('sync', { dryRun: false }) }),
          ),
          h('span', { style: TOKEN.hint }, t('dryRunNote')),
          message !== null
            ? h('div', { style: TOKEN.message }, `${message.kind === 'ok' ? '✅' : '⚠'} ${message.text}`)
            : null,
          h('pre', { style: TOKEN.pre }, output !== '' ? output : t('noOutput')),
        ),
      )
    }

    return {
      inject: ['slots', 'locale'],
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
      },
    }
  },
})
