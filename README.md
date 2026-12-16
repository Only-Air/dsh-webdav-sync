# dsh-webdav-sync

基于 WebDAV 的 DeepSeek Harness 会话同步插件（v0.3.0：图形化设置页 + 按会话同步开关 + 每小时自动同步 + 附件同步）。

把默认工作区的会话记录备份到 WebDAV，并从其它设备的备份中恢复会话。连接配置既可以用 `webdav_sync` 工具，也可以在 **DSH 设置 → 同步** 里图形化完成。

**默认所有对话都关闭同步**；只有你在会话行「…」菜单里开启过的会话才会被导出/自动同步（`仅内容同步` 或 `包括文件同步`）。非默认工作区的会话不参与同步。

## 状态

- ✅ 按会话同步开关：会话行「…」菜单 → **WebDAV 同步** → `关闭同步` / `仅内容同步` / `包括文件同步`（仅默认工作区的会话可用，默认全关）
- ✅ 会话导出（增量）：已开启的会话 → 远端 `devices/<本机设备ID>/sessions/<会话ID>.jsonl`；事件数没变则跳过上传
- ✅ 附件同步：`包括文件同步` 模式上传图片/文件附件（内容寻址 `attachments/<sha256[0:2]>/<sha256>`，远端已存在则跳过）；`仅内容同步` 模式以 `[图片未同步]` / `[附件未同步]` 占位，不传字节
- ✅ 每小时自动同步：默认 60 分钟一次，可配（`autoSyncIntervalMinutes`，0 关闭）；只同步已开启的会话；结果记入 `state.json`
- ✅ 会话导入：其它设备备份中的会话 → 本地（新建 / 追加剧情；分叉冲突只报告不处理；未开启同步/模式不一致的会话跳过）
- ✅ 工具动作：`status` / `test` / `configure` / `export` / `import` / `sync`
- ✅ 图形化设置页：DSH 设置 → 同步（连接表单、自动同步间隔、测试、导出、导入预演/执行、同步预演/执行、结果回显）
- ⬜ 插件清单同步（M3）、外观与偏好设置同步（M3）
- ⬜ 冲突人工裁决（配合条目级三方合并）
- ⬜ 端到端加密（当前明文传输，依赖 WebDAV 自身 HTTPS + 密码明文存本地）

## 安装

### 环境要求

- 支持本地 bundle 安装的 DeepSeek Harness（需要 `plugin_manager` 工具，Desktop / Web 版本均可）；
- 插件不引入任何 npm 依赖：宿主半只用 Node 内置模块，浏览器半由 DSH 客户端模块机制自动加载；
- **无需 `npm install`，无需构建**。

### 从 GitHub 安装

1. 克隆仓库到本机（路径建议不含空格，例如 `C:\dev\dsh-webdav-sync`）：

   ```powershell
   git clone https://github.com/Only-Air/dsh-webdav-sync.git C:\dev\dsh-webdav-sync
   ```

   > 仓库为私有时 clone 需要你的 GitHub 凭据（浏览器登录或 PAT）；若已设为公开则可直接 clone。

2. 在 DSH 会话里安装（`plugin_manager` 需要 danger-full-access 权限）：

   ```js
   plugin_manager({ action: 'install_bundle', target: 'C:\\dev\\dsh-webdav-sync' })
   ```

3. 刷新页面（或重启 DSH）。之后：

   - 设置里出现 **「同步」** 页签；
   - 工具列表里出现 `webdav_sync`；
   - 默认工作区的会话行「…」菜单里出现 **WebDAV 同步** 子菜单。

### 手动安装（等价操作）

如果不想用 `plugin_manager`：

1. 把插件目录放到 profile 的依赖里：`~/.dsh/profiles/<profile>/package.json` 的 `dependencies` 加一行
   `"@local/dsh-webdav-sync": "link:C:/dev/dsh-webdav-sync"`；
2. 在同一个 `package.json` 的 `dsh.profile.bundles` 里追加 `@local/dsh-webdav-sync`；
3. 重启 DSH，`plugin_manager({ action: 'list_plugins' })` 里能看到 `include:dsh-webdav-sync` 即安装成功。

### 首次使用

1. 打开 **设置 → 同步**，填 WebDAV 地址、用户名、密码（远端根目录默认 `/dsh-sync`），点「测试连接」；看到 `远端连接正常` 即可保存。
2. 到会话列表，把想同步的会话行「…」菜单打开 → **WebDAV 同步** → 选 `仅内容同步` 或 `包括文件同步`。**默认所有会话都是「关闭同步」**，不开启就不会被导出，自动同步也不会带上它。
3. 点设置页的「导出本机会话」或在「…」菜单开启后等自动同步（每小时一次，默认整点起算：距上次同步满 60 分钟后的 30 秒内触发）。
4. 另一台设备同样安装本插件、填同一个 WebDAV 地址；对要补进来的会话，在设置页点「导入预演」确认计划，再「执行导入」。导入新建的会话会继承远端记录的模式（`content` / `files`）并在本机开启同步。
5. 只有默认工作区（`~/.dsh` 里注册的默认工作区；可用 `workspacePath` 配置覆盖）的会话能开启同步；其它工作区的会话菜单里不提供该子菜单，直接调 API 也会被 `403` 拒绝。

### 更新

```powershell
git -C C:\dev\dsh-webdav-sync pull
```

然后在 DSH 里重载插件或重启，刷新页面。注意：如果之前用 `plugin_manager` 安装过，更新后无需重新安装，重载即可生效。

## 会话同步开关

- 入口：会话列表里每个会话行右侧的 `…`（三点）菜单 → **WebDAV 同步** → 三个选项：
  - `关闭同步`：不导出、不自动同步（默认）；
  - `仅内容同步`：会话事件里所有图片/文件附件块替换为 `[图片未同步]` / `[附件未同步]` 占位文本，不上传附件字节；
  - `包括文件同步`：保留附件引用，并额外上传附件字节到远端 `attachments/<sha256[0:2]>/<sha256>`；导入时按引用下载回本机附件库。
- 菜单当前模式前带 ✓；点击后立即生效并弹 toast（`已开启 WebDAV 同步：仅内容同步` 等）。
- 只有**默认工作区**的会话会出现该子菜单（`sessionModeInfo().allowed === false` 的会话直接返回空菜单）；非默认工作区会话即使调用 API 也会收到 `403 只有默认工作区里的对话可以开启 WebDAV 同步`。
- 会话开关存于 `<DSH_HOME>/webdav-sync/sessions.json`：

  ```json
  { "format": 1, "sessions": { "<sessionId>": "files", "<sessionId2>": "content" } }
  ```

  没有条目的会话即 `off`。`sessions.json` / `state.json` 是本机状态，不参与远端同步。
- 浏览器半与宿主通过同源 API 通信：

  | 路由 | 说明 |
  | --- | --- |
  | `GET /plugins/dsh-webdav-sync/api/session-mode?sessionId=…` | `{sessionId, allowed, mode, workspace}` |
  | `POST /plugins/dsh-webdav-sync/api/session-mode` | `{sessionId, mode}`，`mode` ∈ `off` / `content` / `files` |

## 自动同步

- 配置项 `autoSyncIntervalMinutes`：默认 `60`，`0` 关闭（也可以直接不填 WebDAV 地址，此时自动同步自然不触发）。
- 宿主半每 30 秒 tick 一次（`AUTO_SYNC_TICK_MS = 30_000`，`unref` 掉不阻塞退出）：距上次尝试满 `interval` 分钟（容差 15 秒）才执行，执行的是 `sync`（先导出、再导入，非预演）。
- 自动同步只导出**已开启同步**的会话；导入时只新建「本机没有」的会话，对已存在但本机模式为 `off`/与远端不一致的会话跳过（见导入规则）。
- 每次执行结果写入 `<DSH_HOME>/webdav-sync/state.json`（`lastAutoSyncAt` / `lastAutoSyncOk` / `lastAutoSyncSummary` / `lastAutoSyncError`），设置页会显示「下次自动同步」时间。失败不会抛到宿主，只记录在 `lastError`，下一周期按间隔重试（没有单独退避）。
- 单次自动同步的超时是 10 分钟（`AUTO_SYNC_TIMEOUT_MS`）。
- **导出增量**：`state.json` 里的 `exportedSessions` 记录每个已导出会话的 `{base, mode, eventCount}`。同一 WebDAV 地址、同一模式和事件数都没变时会话不会再上传（`未变化(跳过上传)`）；远端已存在的附件用 `HEAD` 跳过。新事件/改模式/换服务器时会重新上传。
- 自动同步只捕捉「在 DSH 运行期间」的周期：没有常驻服务，DSH 关闭时不会跑；启动后会尽快补一次（受上次时间约束）。

## 图形化设置页

打开 **设置 → 同步**（`settings.section`，order 13，排在「插件」之前）。页面包含：

- **连接**：WebDAV 地址、用户名、密码、远端根目录、设备名、超时、**自动同步间隔（分钟）**；
  - 密码不回显，只显示 `h***d` 掩码；留空保存＝保留原密码，点「清除密码」＝删除；
  - 工作区路径留空＝默认工作区；设备名留空＝主机名；
  - 自动同步间隔：`60` 默认，`0` 关闭，留空用默认。
- **动作**：测试连接 / 导出本机会话 / 导入预演 / 执行导入 / 同步预演 / 执行同步；
  - «预演» 只出计划，不写任何本地或远端数据；
  - 结果以纯文本回显在页面下方，和 `webdav_sync` 工具输出一致。
- **状态**：页面顶部显示当前配置、工作区路径、会话数、已开启同步的会话数、最近一次自动同步摘要与下次时间。

浏览器半通过同源 JSON 路由访问宿主：

| 路由 | 说明 |
| --- | --- |
| `GET /plugins/dsh-webdav-sync/api/state` | 脱敏配置 + 工作区摘要 + 会话模式 + 自动同步状态 |
| `POST /plugins/dsh-webdav-sync/api/action` | `{action, ...}`，与工具同一套 `runAction` |
| `GET /plugins/dsh-webdav-sync/api/session-mode` | 单个会话的 `allowed` / `mode` |
| `POST /plugins/dsh-webdav-sync/api/session-mode` | 开启/切换/关闭单个会话的同步模式 |

这些路由都要求自定义头 `x-dsh-webdav-sync: 1`，且 `Origin`（若存在）必须等于 `Host`；跨站页面无法带自定义头（会被预检拦下，而插件不应答 CORS），因此不需要额外令牌。

> 插件路由本身不参与 Cookie 鉴权（DSH 对插件路由的约定），上面这层校验就是设置页/菜单的写保护。

## 工具 `webdav_sync`

| 参数 | 说明 |
| --- | --- |
| `action` | `status` / `test` / `configure` / `export` / `import` / `sync` |
| `dryRun` | `import` / `sync` 时默认 `true`，只出计划不写入 |
| `url` / `username` / `password` | `configure` 时保存 WebDAV 连接 |
| `remoteRoot` | 远端根目录，默认 `/dsh-sync` |
| `workspacePath` | 同步哪个工作区，默认默认工作区（空字符串＝重置） |
| `deviceName` | 设备显示名，默认主机名（空字符串＝重置） |
| `timeoutMs` | 单请求超时，默认 20000 |
| `autoSyncIntervalMinutes` | 自动同步间隔（分钟），默认 60，0 关闭 |

> 会话的同步开关只能在设置页会话「…」菜单或 `/api/session-mode` 里改；工具没有 `session-mode` 动作。

配置存放在 `<DSH_HOME>/webdav-sync/config.json`（默认 `~/.dsh/webdav-sync/config.json`），密码是明文，**仅限本地自用**。状态文件：`sessions.json`（会话开关）、`state.json`（自动同步结果与导出缓存）。

## 远端目录结构

```
/dsh-sync/
├── devices/
│   └── <deviceId>/
│       ├── device.json                 # 设备信息 + 最近导出时间
│       └── sessions/
│           └── <sessionId>.jsonl       # 第 1 行 envelope，之后每行一个 SessionEvent
└── attachments/                        # 仅 files 模式
    └── <sha256[0:2]>/
        └── <sha256>                    # 图片规范化字节 / 文件原始字节（内容寻址，跨设备共享）
```

每台设备只写自己的命名空间，因此设备之间不会并发覆盖同一个对象；WebDAV 没有服务端合并能力，这是绕开锁的最简单做法。附件按内容寻址、多设备共享同一份，按 `sha256` 命名，同内容不会重复上传。

`session.jsonl` 第 1 行（format 2）：

```json
{"format":2,"kind":"dsh-webdav-sync/session","deviceId":"…","deviceName":"…","sessionId":"…","createdAt":0,"isSeeded":false,"agentPreset":"cordis","syncMode":"files","eventCount":963,"exportedAt":0}
```

- `syncMode`: `content` | `files`；`attachmentId` 形如 `sha256:<hex>`；
- 旧版 format 1 的远端文件仍可读，按 `content` 处理（兼容）。

`device.json`（format 2）记录 `deviceId` / `deviceName` / `workspacePath` / `sessionCount` / `lastExportAt`。

## 导入规则

对每个远端会话（排除本机自己的命名空间；本机没有的会话会新建，不受本机模式影响）：

| 本地情况 | 动作 |
| --- | --- |
| 没有此会话 | **新建**（用远端事件建会话，校验后挂进工作区；远端 `files` 模式会先下载附件；新会话本机模式继承远端 `syncMode`） |
| 本地是远端的前缀，远端更长 | 本机该会话模式为 `off` → **跳过**；模式与远端不一致 → **跳过**；否则**追加**远端尾部事件 |
| 两边一致 | 无变化 |
| 远端是本地前缀，本地更长 | 本地更新，不动 |
| 前缀之后分叉 | **冲突**：只报告分叉位置，不写任何一方 |

- 运行中的会话写不动（单写者锁），会被记为「追加跳过」。
- 新建的会话会先 `readSession` 校验，再 `attachSession` 到工作区。
- 新事件按原样迁移（保留原 `seq`/`time`）；`content` 模式会话在远端本身就是占位文本，`files` 模式导入时会补回附件引用与附件字节。
- 没有同步开关的会话（新建的）会继承远端模式；「关闭同步」或模式不一致的既有会话不会被远端自动改写。

## 验证状态

宿主侧（M1）与设置页（M2）已验证：真实宿主里 `status`/`test`/`export`/`import` 正常，页面/API 正常（见 git 历史）。

v0.3.0 验证：

- ✅ 端到端脚本（`webdav-harness2.mjs`，临时 `DSH_HOME` + 桩化 DSH 服务 + 内存 WebDAV + 桩化附件库）：
  - 默认所有会话 `off`、非默认工作区会话 `allowed=false` 且设置模式抛错；
  - `content` 模式导出时附件块被替换为占位文本、`files` 模式保留引用并上传附件字节；
  - 导入新建 `files`/`content` 会话、下载附件、缺失附件时阻断；
  - `autoSyncTick` 到点执行、记录 `state.json`、未到点跳过；
  - 导出增量缓存（`exportedSessions`）与附件 `HEAD` 跳过；
- ✅ 真实宿主 API（curl）：`GET /state` 正常；无自定义头/跨站 `Origin` → 403；`configure`（含 `autoSyncIntervalMinutes`）正常；会话模式 `GET/POST`：默认 `off`、非法 mode → 400、非默认工作区 → 403、`content`/`files`/`off` 切换正常；
- ✅ 真实宿主自动同步（本地 WebDAV 测试服务）：默认关闭时 `skipped: no-url/disabled`；配置后按 60 分钟间隔触发；`content` 与 `files` 两种模式导出实测（含附件上传、`device.json`、`session.jsonl` 包裹校验）；附件已存在/会话未变化时再次 tick 输出 `导出 0，未变化 2，导入新建 0`；空服务器根目录 `MKCOL` 自动创建通过；
- ✅ 会话「…」菜单契约：对照 `dsh-client-ui-context-menu` 的类型定义与 README（`ContextMenuTarget {kind, value}`、`MenuContribution`/`MenuAction`、`children` 子菜单、`notify`）；`client.js` 注册了 `target: 'session'`、`order: 520` 的 `WebDAV 同步` 子菜单并调用 `/api/session-mode`；
- ✅ 设置页：新增自动同步间隔字段与自动同步状态行；
- ⚠️ 浏览器里的菜单/设置页视觉效果与点击仍需刷新页面后人工确认（本环境无法读已认证的 GUI 页面；客户端模块契约已静态核对）。

## 已知限制 / 后续

- 冲突目前只报告，不做条目级三方合并与人工裁决。
- 只同步默认工作区，非默认工作区不处理。
- 自动同步仅在 DSH 运行期间生效；失败按间隔重试，没有指数退避与「对话结束即同步」触发。
- 每个已开启会话导出时仍需读本地日志计算事件数与哈希（未变化时只是跳过 PUT，不省本地读）；超大会话首次上传仍偏慢。
- 附件远端只有上传、没有清理（孤儿附件不会自动 GC）；`off` 会话不导出，但历史远端数据保留。
- 不校验远端插件清单的版本兼容性（M3 时做 `engines.dsh` 检查）。
- 端到端加密未做（见状态）。M3 的插件清单/偏好设置同步待做。

## 开发

```powershell
node --check lib/index.js
node --check lib/api.js
node --check lib/core.js
node --check lib/client.js
```

改动生效方式：

- 浏览器半：保存后刷新页面（DSH 客户端模块会重新组合 graph）；
- 宿主半：用 `plugin_manager({ action: 'set_plugin', target: 'include:dsh-webdav-sync', enabled: false })` 再 `enabled: true` 触发热重载。
