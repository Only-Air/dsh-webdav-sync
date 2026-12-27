# dsh-webdav-sync

基于 WebDAV 的 DeepSeek Harness 会话同步插件（v0.6.0：自动双向同步 + 图形化设置页 + 对话/插件默认全开且可逐项关闭 + 多设备快照择优 + 插件文件变更更新 + 附件同步 + 默认工作区锁定）。

把默认工作区的会话记录备份到 WebDAV，并从其它设备的备份中恢复会话。连接配置既可以用 `webdav_sync` 工具，也可以在 **DSH 设置 → 同步** 里图形化完成。

**默认自动同步**：默认工作区里的全部对话（`仅内容同步`，不传图片/文件字节）和全部已安装插件都会参与同步；不想同步的条目可在 **设置 → 同步 → 对话同步 / 插件同步** 里单独关闭。未填写 WebDAV 地址时不会联网。非默认工作区的会话不参与同步。

有仓库地址的插件同步仓库与版本；没有仓库的私人插件（创造模式写的、`link:` 本地插件）上传插件文件本体。**接收端由本插件安装的私人插件**会按文件内容哈希自动更新；本地开发目录不会被自动覆盖。

## 状态

- ✅ 按会话同步开关：**设置 → 同步 → 对话同步** 默认全开（仅内容），可逐项改为 `关闭同步` / `仅内容同步` / `包括文件同步`；会话行「…」菜单 → **WebDAV 同步** 仍保留为快捷入口
- ✅ 会话导出（增量）：对话 → 远端 `devices/<本机设备ID>/sessions/<会话ID>.jsonl`；按事件内容哈希判断变化，事件数相同但内容变化也会重新上传
- ✅ 附件同步：`包括文件同步` 模式上传图片/文件附件（内容寻址 `attachments/<sha256[0:2]>/<sha256>`，远端已存在则跳过）；`仅内容同步` 模式以 `[图片未同步]` / `[附件未同步]` 占位，不传字节
- ✅ 自动同步：默认 60 分钟一次，可配（`autoSyncIntervalMinutes`，0 关闭）；结果记入 `state.json`
- ✅ 会话导入：其它设备备份中的会话 → 本地（新建 / 追加剧情；同一会话被多台设备备份时只选最长可追加版本；分叉冲突只报告不处理；明确关闭同步/模式不一致的会话跳过）
- ✅ **插件同步**：已安装插件默认全部同步、可逐项关闭；有仓库的记仓库地址与版本，没有仓库的私人插件直接上传本体；导入时用 `pluginManager.installBundle` 装回
- ✅ **私人插件更新**：`upload` 类型插件清单带内容哈希；接收端已由本插件安装的副本文件变化时，先下载校验，再替换并重装；安装失败会回滚旧目录
- ✅ **远端插件可见**：设置页有「查看远端插件」与独立的「插件导入预演 / 导入远端插件」按钮；以其它设备中 `exportedAt` 最新的清单为准，不会复活旧设备遗留的插件
- ✅ **WebDAV 兼容**：目录类型按 DAV `resourcetype` 判断（兼容 Koofr 等目录 href 不带 `/` 的服务）；GET/PUT 正文传输至少给 5 分钟，元数据探测仍用 `timeoutMs`
- ✅ **固定默认工作区**：首次解析后把工作区路径写进 `config.json`（`workspacePath`），改名后仍认同一个工作区
- ✅ 工具动作：`status` / `test` / `configure` / `export` / `import` / `import-plugins` / `sync`
- ✅ 图形化设置页：DSH 设置 → 同步（二级菜单：对话同步 / 插件同步 / 连接与运行；对话列表与模式选择、自动同步间隔与状态、插件同步清单、连接表单、测试、导出、导入预演/执行、同步预演/执行、结果回显）
- ⬜ 外观与偏好设置同步（设置条目的三方合并）
- ⬜ 插件配置/开关状态跨设备同步（目前同步插件本体与安装，不覆盖各设备 `cordis.patch.yml` 和插件内部私有配置）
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

   - 设置里出现 **「同步」** 页签，二级菜单分为 **对话同步 / 插件同步 / 连接与运行**；
   - 工具列表里出现 `webdav_sync`；
   - 默认工作区的会话行「…」菜单里仍保留 **WebDAV 同步** 快捷子菜单。

### 手动安装（等价操作）

如果不想用 `plugin_manager`：

1. 把插件目录放到 profile 的依赖里：`~/.dsh/profiles/<profile>/package.json` 的 `dependencies` 加一行
   `"@local/dsh-webdav-sync": "link:C:/dev/dsh-webdav-sync"`；
2. 在同一个 `package.json` 的 `dsh.profile.bundles` 里追加 `@local/dsh-webdav-sync`；
3. 重启 DSH，`plugin_manager({ action: 'list_plugins' })` 里能看到 `include:dsh-webdav-sync` 即安装成功。

### 首次使用

1. 打开 **设置 → 同步 → 连接与运行**，填 WebDAV 地址、用户名、密码（远端根目录默认 `/dsh-sync`），点「测试连接」；看到 `远端连接正常` 即可保存。
2. 保持默认即可：**设置 → 同步 → 对话同步** 里所有对话默认 `仅内容同步`；**插件同步** 里所有已安装插件默认 `已开启`。不想同步的条目单独改为 `关闭同步` / `已关闭`。默认全开会在首次保存地址后上传默认工作区的全部历史对话，如只需部分对话，请先关闭不要的那些再等自动同步。
3. 等自动同步（默认每 60 分钟一次，可在设置里改间隔；DSH 运行期间每 30 秒检查一次是否到点），或在 **连接与运行** 点「同步预演」确认 / 「执行同步」立即同步。
4. 另一台设备同样安装本插件、填同一个 WebDAV 地址和相同的远端目录。双方之后自动双向同步：对话内容自动追加/新建，插件自动安装/更新，导入后的合并结果会立即回传，不必手工逐条点开。
5. 设置页 **插件同步** 的「查看远端插件」只读展示最新远端清单；「插件导入预演」「导入远端插件」可单独操作插件。`执行导入/执行同步` 也会一并处理插件。
6. 只有默认工作区的对话参与同步；首次解析后插件会把该工作区路径固定写入 `workspacePath`，所以给工作区改名不会导致「不认工作区、开不了同步」。其它工作区的对话不会出现在「对话同步」列表里，直接调 API 也会被 `403` 拒绝。

### 更新

```powershell
git -C C:\dev\dsh-webdav-sync pull
```

然后在 DSH 里重载插件或重启，刷新页面。注意：如果之前用 `plugin_manager` 安装过，更新后无需重新安装，重载即可生效。

## 会话同步开关

- 入口（首选）：**设置 → 同步 → 对话同步**。列出默认工作区里可同步的对话（最新在前，跳过 subagent），每行显示标题、创建时间和同步方式下拉框；改动立即保存，并在菜单下方显示 `对话同步设置已更新: …` 提示。列表由 `GET /api/sessions` 提供。
- 快捷入口（仍保留）：会话行右侧 `…`（三点）菜单 → **WebDAV 同步** → 三个选项；菜单当前模式前带 ✓，点击后立即生效并弹 toast（`已开启 WebDAV 同步：仅内容同步` 等）。
- 三种模式：
  - `关闭同步`：不导出、不自动同步；显式选择后会写入 `sessions.json` 记住；
  - `仅内容同步`：**未单独特调的会话默认就是这一档**；会话事件里所有图片/文件附件块替换为 `[图片未同步]` / `[附件未同步]` 占位文本，不上传附件字节；
  - `包括文件同步`：保留附件引用，并额外上传附件字节到远端 `attachments/<sha256[0:2]>/<sha256>`；导入时按引用下载回本机附件库。两端需要同一模式，否则该会话报「模式不一致」并跳过。
- 只有**默认工作区**的对话参与同步：其它工作区的对话不会出现在「对话同步」列表里；会话「…」菜单只对默认工作区会话显示该子菜单（`sessionModeInfo().allowed === false` 的会话直接返回空菜单）；非默认工作区会话即使调用 API 也会收到 `403 只有默认工作区里的对话可以开启 WebDAV 同步`。
- 会话覆盖设置存于 `<DSH_HOME>/webdav-sync/sessions.json`：

  ```json
  { "format": 1, "sessions": { "<sessionId>": "off", "<sessionId2>": "files" } }
  ```

  **没有条目的会话按 `content` 处理**（默认全开）；`sessions.json` / `state.json` 是本机状态，不参与远端同步。
- 浏览器半与宿主通过同源 API 通信：

  | 路由 | 说明 |
  | --- | --- |
  | `GET /plugins/dsh-webdav-sync/api/sessions` | `{sessions: [{id, title, createdAt, mode}]}`，默认工作区可同步对话（最新在前，不含 subagent） |
  | `GET /plugins/dsh-webdav-sync/api/session-mode?sessionId=…` | `{sessionId, allowed, mode, workspace}` |
  | `POST /plugins/dsh-webdav-sync/api/session-mode` | `{sessionId, mode}`，`mode` ∈ `off` / `content` / `files` |

## 插件同步

在 **设置 → 同步 → 插件同步** 二级菜单里，可以逐项开关插件。**所有已安装插件默认都开启同步**（新装的插件也默认开启）；不想同步的可以单独关闭，关闭该插件自己的同步也不会把它从本机卸载。`@local/dsh-webdav-sync` 自己不在清单里。

清单来自 `pluginManager.listBundles()` 里 `installed === true` 的本机 profile 插件，按来源分两类：

| 类型 | 判定 | 同步内容 | 导入时怎么装 |
| --- | --- | --- | --- |
| `repo` | `package.json` 有 `repository`，或安装来源是 git 地址 | 仓库地址 + 版本 + 安装 spec | `pluginManager.installBundle(install)`（优先 `name@version`，否则仓库地址） |
| `upload` | 没有仓库地址（创造模式写的私人插件、`link:` 本地插件） | 上传插件目录本体（`lib/`、`package.json`、`cordis.patch.yml` 等）+ 内容哈希 | 下载到 `~/.dsh/webdav-sync/imported-plugins/<encName>/` 后 `installBundle(绝对路径, { enabled: true })`；已由本插件安装的副本哈希不同时，下到新目录、校验、`removeBundle` 后重装，失败自动用旧目录恢复 |

- 上传本体时跳过 `node_modules/`、`.git/`、`.DS_Store`、`*.log`、`*.tmp`、`.env*`、`.npmrc` 等，符号链接不跟随；上限 500 个文件 / 50 MiB。内容哈希按相对路径 + 文件字节计算，包含在 `plugins.json` 的 `contentHash` 字段里。
- `repo` 类型目前只保证缺机安装；已安装的同名仓库插件不强制升级/降级（交给 DSH 插件管理器自己的更新机制）。本地开发目录（非 `imported-plugins` 下）永远不会被远端同名插件自动覆盖。
- 插件自身的 `cordis.patch.yml` 行配置、启用/禁用开关、插件在 `DSH_HOME` 下的私有状态文件不随本体同步；这些是本机偏好，不在 `plugins.json` 里。
- 远端布局（每台设备只写自己的命名空间）：

  ```
  devices/<deviceId>/plugins.json                  # 本机已勾选插件的清单
  devices/<deviceId>/plugins/<encName>/<path>      # 仅 upload 类：插件文件
  ```

  `<encName>` = 包名里非 `[A-Za-z0-9._-]` 的字符换成 `_`，后接 `-` + 包名 sha1 前 8 位。`plugins.json`（`format: 1`，`kind: "dsh-webdav-sync/plugins"`）的条目示例：

  ```json
  { "name": "dsh-context", "version": "0.96.0", "kind": "repo",
    "repo": "https://github.com/bowenliang123/dsh-context",
    "install": "dsh-context@0.96.0", "description": "…" }

  { "name": "@local/dsh-compact-early", "version": "1.0.0", "kind": "upload",
    "description": "…", "contentHash": "sha256:…",
    "files": [{ "path": "package.json", "size": 475 }],
    "fileCount": 5, "bytes": 9868 }
  ```

- 导入：只看**其它设备**的 `plugins.json`，整体采用 `exportedAt` 最新的一份（旧设备遗留在那边的条目不会复活）。本机明确关闭同步的条目跳过；本机没装的按上表安装；已安装且是本插件导入管理的 `upload` 插件按 `contentHash` 判断是否更新（远端没有 `contentHash` 的旧清单不自动覆盖）。安装/更新失败（包不存在、GitHub 不可达、需要构建脚本等）只记录在该条目并汇总，不影响会话导出。新装插件为启用状态（`installBundle(..., { enabled: true })`）；更新保留原来的启用状态。
- 本机同步开关存于 `<DSH_HOME>/webdav-sync/plugins.json`：

  ```json
  { "format": 1, "plugins": { "dsh-context": false, "@local/dsh-compact-early": true } }
  ```

  **没有条目的插件默认开启同步**；显式 `false` 才是关闭。关闭某个插件的同步后，本机不会更新/安装它的远端新版本，也不会把它导出。
- `export` / `import` / `sync` 与自动同步都会带上插件；预演（`dryRun`）会输出「插件同步(预演): 远端 N 个（将安装 X，将更新 Y，本机已有 Z）」与逐条计划。
- 新设备安装好本插件并填好同一个 WebDAV 地址后，插件列表默认全开，点「查看远端插件」或直接等自动同步即可看到并拉取其它设备最新清单里的插件，再用「插件导入预演」「导入远端插件」或「执行同步」单独导入。
- API：`GET /api/state` 返回 `plugins: [{ name, version, kind, repo, install, description, enabled }]`；`POST /api/plugin-mode` `{ name, enabled }` 切换（`name` 必须是本机已安装的非自身插件）；`GET /api/remote-plugins` 返回 `{ ok, plugins: [{ name, version, kind, repo, install, device, installed }], errors }`。

## 固定默认工作区

- 首次解析默认工作区后，插件会把该工作区的路径写进 `config.json` 的 `workspacePath`（状态接口里 `workspace.pinned === true`）。之后即使工作区改了显示名/标题，仍按这个路径认同一个工作区，不会「改名就不认了」。
- 设置页的「工作区路径」字段会预填当前工作区；保存时留空＝重新自动选默认工作区并把它固定下来。
- 「只有默认工作区」的判定用的是这个固定下来的工作区（`workspace.sessionIds` 或会话 `cwd` 等于该路径）。
- 如果固定的路径已经不再登记为 DSH 工作区，`GET /api/state` 的 `workspaceError` 会给出提示：`已固定的工作区目录没有登记为 DSH 工作区：<path>（请在插件设置里重新填写工作区路径）`；把它清空重新保存即可。

## 自动同步

- 配置项 `autoSyncIntervalMinutes`：默认 `60`，`0` 关闭（也可以直接不填 WebDAV 地址，此时自动同步自然不触发）。
- 宿主半每 30 秒 tick 一次（`AUTO_SYNC_TICK_MS = 30_000`，`unref` 掉不阻塞退出）：距上次尝试满 `interval` 分钟（容差 15 秒）才执行，执行的是 `sync`（先导出、再导入，非预演）。
- 自动同步会导出未明确关闭的会话和插件；导入时新建「本机没有」的会话，对已存在但本机明确关闭/与远端模式不一致的会话跳过（见导入规则）。一次同步中若导入了新事件、新会话或新插件，会立即再导出一次，把合并结果尽快回传到自己的设备命名空间。
- 每次执行结果写入 `<DSH_HOME>/webdav-sync/state.json`（`lastAutoSyncAt` / `lastAutoSyncOk` / `lastAutoSyncSummary` / `lastAutoSyncError`），设置页会显示「下次自动同步」时间。失败不会抛到宿主，只记录在 `lastError`，下一周期按间隔重试（没有单独退避）。
- 单次自动同步的超时是 30 分钟（`AUTO_SYNC_TIMEOUT_MS`）；设置页「执行导入 / 执行同步」请求的超时同样是 30 分钟。
- **导出增量**：`state.json` 里的 `exportedSessions` 记录每个已导出会话的 `{base, mode, eventCount, hash}`，其中 `hash` 是完整事件数组的 SHA-256。同一 WebDAV 地址、同一模式和同一内容哈希才会跳过上传（`未变化(跳过上传)`）；事件数一样但内容变了也会重新上传。远端已存在的附件用 `HEAD` 跳过。新事件/改模式/换服务器时会重新上传。
- **大文件超时**：`timeoutMs` 只用于 PROPFIND/MKCOL/HEAD 等元数据请求；GET/PUT 传送会话或插件正文至少给 5 分钟（取 `timeoutMs` 与 300000ms 的较大值），避免 Koofr 等慢速服务在下载/上传大对话时被 20 秒默认值打断。
- **多设备快照**：同一会话可能同时存在多台设备的备份。导入时先按 `sessionId` 分组，只在「严格以本机日志为前缀」的远端快照里选最长的一份追加；旧设备的短副本被忽略，不会再追加两次造成重复事件。其它分支仍只报告冲突，不自动合并。
- 自动同步只捕捉「在 DSH 运行期间」的周期：没有常驻服务，DSH 关闭时不会跑；启动后会尽快补一次（受上次时间约束）。

## 图形化设置页

打开 **设置 → 同步**（`settings.section`，order 13，排在「插件」之前）。顶部卡片显示说明与当前状态（工作区路径、会话数、设备、配置文件）；下方是横向二级菜单，分成三个子页面：

- **对话同步**（默认打开）：选择要同步的对话。
  - 列出默认工作区里可同步的对话（最新在前，跳过 subagent），每行显示标题、创建时间和同步方式下拉框（`关闭同步` / `仅内容同步` / `包括文件同步`）；改动立即保存，并在二级菜单下方显示提示。
  - 显示已开启同步的数量（仅内容 / 包括文件），以及自动同步状态：间隔、上次运行结果与摘要、下次预计运行时间。
- **插件同步**：本机已安装插件清单（名称、版本、类型 `仓库`/`上传`、仓库地址或说明），逐项开关（`已开启` / `已关闭`）；**默认全部开启**，关闭即生效。卡片下方另有「查看远端插件」「插件导入预演」「导入远端插件」三个按钮与远端插件列表（`本机已安装` / `可导入`）。
- **连接与运行**：WebDAV 连接表单与同步动作。
  - 连接字段：WebDAV 地址、用户名、密码、远端根目录、设备名、超时、**自动同步间隔（分钟）**、工作区目录。
  - 「WebDAV 地址」填的是 GitHub / Gitee / GitLab 之类的**仓库地址**时，保存会附带警告、测试连接会直接报错「这个地址看起来是代码仓库地址，不是 WebDAV 服务地址…」；插件仓库地址由「插件同步」自动读取，不用填在这里。
  - 密码不回显，只显示 `a***6` 掩码；留空保存＝保留原密码。
  - 工作区路径预填**已固定的默认工作区路径**（留空保存＝重新自动选默认工作区并固定）；设备名留空＝主机名；自动同步间隔 `60` 默认、`0` 关闭、留空用默认。
  - 动作：测试连接 / 导出本机会话 / 导入预演 / 执行导入 / 同步预演 / 执行同步。预演只出计划，不写任何本地或远端数据；结果以纯文本回显在下方，和 `webdav_sync` 工具输出一致。

浏览器半通过同源 JSON 路由访问宿主：

| 路由 | 说明 |
| --- | --- |
| `GET /plugins/dsh-webdav-sync/api/state` | 脱敏配置 + 工作区摘要 + 会话模式 + 自动同步状态 + 插件清单 |
| `POST /plugins/dsh-webdav-sync/api/action` | `{action, ...}`，与工具同一套 `runAction` |
| `GET /plugins/dsh-webdav-sync/api/sessions` | 默认工作区可同步对话列表 `{sessions: [{id, title, createdAt, mode}]}`（最新在前，不含 subagent） |
| `GET /plugins/dsh-webdav-sync/api/session-mode` | 单个会话的 `allowed` / `mode` |
| `POST /plugins/dsh-webdav-sync/api/session-mode` | 开启/切换/关闭单个会话的同步模式 |
| `POST /plugins/dsh-webdav-sync/api/plugin-mode` | `{ name, enabled }` 开关单个插件的同步（默认全开） |
| `GET /plugins/dsh-webdav-sync/api/remote-plugins` | 其它设备清单里的插件及本机是否已安装 |

这些路由都要求自定义头 `x-dsh-webdav-sync: 1`，且 `Origin`（若存在）必须等于 `Host`；跨站页面无法带自定义头（会被预检拦下，而插件不应答 CORS），因此不需要额外令牌。

> 插件路由本身不参与 Cookie 鉴权（DSH 对插件路由的约定），上面这层校验就是设置页/菜单的写保护。

## 工具 `webdav_sync`

| 参数 | 说明 |
| --- | --- |
| `action` | `status` / `test` / `configure` / `export` / `import` / `import-plugins` / `sync` |
| `dryRun` | `import` / `sync` 时默认 `true`，只出计划不写入 |
| `url` / `username` / `password` | `configure` 时保存 WebDAV 连接 |
| `remoteRoot` | 远端根目录，默认 `/dsh-sync` |
| `workspacePath` | 同步哪个工作区，默认默认工作区；首次解析后自动固定写入（空字符串＝重新探测并固定） |
| `deviceName` | 设备显示名，默认主机名（空字符串＝重置） |
| `timeoutMs` | 元数据请求超时，默认 20000；GET/PUT 正文至少 300000 |
| `autoSyncIntervalMinutes` | 自动同步间隔（分钟），默认 60，0 关闭 |

> 对话的同步开关在 **设置 → 同步 → 对话同步**（或会话「…」菜单、`/api/session-mode`）里改；工具没有 `session-mode` 动作。

> `import-plugins` 只做插件导入（`dryRun` 默认 `true`，先预演），不会动会话；`import` / `sync` 仍会连带安装远端插件。

配置存放在 `<DSH_HOME>/webdav-sync/config.json`（默认 `~/.dsh/webdav-sync/config.json`），密码是明文，**仅限本地自用**。状态文件：`sessions.json`（会话覆盖开关，无条目＝默认仅内容全开）、`plugins.json`（插件开关，无条目＝默认全开）、`state.json`（自动同步结果与导出缓存）。

## 远端目录结构

```
/dsh-sync/
├── devices/
│   └── <deviceId>/
│       ├── device.json                 # 设备信息 + 最近导出时间
│       ├── sessions/
│       │   └── <sessionId>.jsonl       # 第 1 行 envelope，之后每行一个 SessionEvent
│       ├── plugins.json                # 本机已勾选插件清单（repo 或 upload）
│       └── plugins/<encName>/...       # 仅 upload 类插件本体：package.json、lib/ 等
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

`device.json`（format 2）记录 `deviceId` / `deviceName` / `workspacePath` / `sessionCount` / `pluginCount` / `lastExportAt`。

## 导入规则

对每个远端会话（排除本机自己的命名空间）先按 `sessionId` 把各设备的快照分组，同组只产生一个动作：

| 本地情况 | 动作 |
| --- | --- |
| 没有此会话 | 从该会话最长的远端快照**新建**（校验后挂进工作区；远端 `files` 模式会先下载附件；新会话本机模式继承远端 `syncMode`） |
| 本地是远端的前缀，远端更长 | 本机显式设为 `off` → **跳过**；模式与远端不一致 → **跳过**；否则选最长的一份**追加**远端尾部事件，忽略其它设备的较短副本 |
| 有远端快照与本地完全一致 | 无变化（即使另一台设备还有更旧的副本） |
| 所有远端快照都是本地前缀，本地更长 | 本地更新，不动 |
| 没有可追加的快照，且存在分叉 | **冲突**：只报告最接近的分叉位置，不写任何一方 |

- 运行中的会话写不动（单写者锁），会被记为「追加跳过」。
- 新建的会话会先 `readSession` 校验，再 `attachSession` 到工作区。
- 新事件按原样迁移（保留原 `seq`/`time`）；`content` 模式会话在远端本身就是占位文本，`files` 模式导入时会补回附件引用与附件字节。
- 默认所有对话都是 `content`；显式 `off` 或两端模式不一致的既有会话不会被远端自动改写。新建的会话会把远端模式写入本机 `sessions.json`。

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

v0.4.0 验证：

- ✅ 真实宿主 API：`GET /state` 返回 19 个本机已安装插件（默认全 `enabled:false`），`workspace.pinned:true`，`config.workspacePath` 已自动写入默认工作区路径；`POST /api/plugin-mode` 可开关 `dsh-context`（repo）与 `@local/dsh-compact-early`（upload），拒绝本插件自身与不存在的插件名；
- ✅ 真实 WebDAV 测试服务（临时内存 WebDAV，前缀 `/dav`，Basic 认证）：
  - `export` 输出「插件: 导出 2 个（仓库 1，上传 1，文件 5 个）」，远端 `devices/<id>/plugins.json` 与 `plugins/_local_dsh-compact-early-df6ef2a9/...` 文件齐全；
  - 把清单复制为第二台设备（`other-device`）后，导入预演输出「插件同步(预演): 远端 2 个（将安装 0，本机已有 2）」；
  - 在第二台设备上放了一个合成 upload 插件（`@local/dsh-sync-import-test`，3 个文件）：预演「将安装 1」，执行后真实 `pluginManager.installBundle` 安装成功（输出「已安装: @local/dsh-sync-import-test 0.0.1」「插件同步: 安装 1 个，已存在 2 个」），`/state` 列表出现 20 个插件；随后用 `plugin_manager remove_bundle` 卸载并清理了残留软链；
  - 工作区固定：清空 `workspacePath` 后首次 `GET /state` 自动把它写回默认工作区路径，`pinned:true`；
- ⚠️ 没有对真实第三方仓库做「换机安装」验证（仓库安装最终走 `pluginManager.installBundle`，其自身会做 GitHub 可达性与兼容性检查）；
- ⚠️ 浏览器里插件同步卡片 / 工作区字段的视觉与点击仍需刷新页面后人工确认。

v0.5.0 验证：

- ✅ 真实宿主 API（配置临时指向本地内存 WebDAV）：`GET /api/remote-plugins` 返回其它设备（`other-device`/`ipad9`）清单的 3 个插件（2 个 `installed:false`、1 个 `installed:true`）；`import-plugins` 预演输出「插件同步(预演): 远端 3 个（将安装 2，本机已有 1）」与逐条计划；
- ✅ `import-plugins` 执行（清单里只剩上传型测试插件 `@local/dsh-sync-import-test` 0.0.1 + 已安装的 `dsh-context`）：输出「已安装: @local/dsh-sync-import-test 0.0.1」「插件同步: 安装 1 个，已存在 1 个」；`/state` 的插件数变为 20，`remote-plugins` 里该插件 `installed` 变为 `true`；随后 `plugin_manager remove_bundle` 卸载并清理残留软链；
- ✅ 仓库地址误填提示：把 WebDAV 地址填成 GitHub 仓库 URL 时，`test` 返回「远端连接失败：这个地址看起来是代码仓库地址，不是 WebDAV 服务地址…」，`configure` 保存同样带警告；`import-plugins` 有错误时不再附带「远端没有可导入的插件」的误导文案；
- ✅ 测试后已把 `config.json` 里无效的 GitHub URL 与密码清空（保留固定工作区与用户名），恢复用户原有插件开关，删除 state 缓存与测试插件残留，停止测试服务器；
- ⚠️ 浏览器里远端插件列表 / 三个按钮的视觉与点击未人工确认（契约与 curl 已测）。

设置二级菜单（对话同步 / 插件同步 / 连接与运行）验证：

- ✅ 真实运行中的 Host + 无头 Chromium（zh-CN）加载 Web GUI：`设置 → 同步` 出现三个二级菜单按钮，默认打开「对话同步」，列出 26 个默认工作区对话（标题、创建时间、同步方式下拉框），不含 subagent；
- ✅ 把当前对话从 `关闭同步` 切到 `仅内容同步`：下拉框值、页面计数（已开启 1）、页面提示、`GET /api/state.modes` 与磁盘 `sessions.json` 全部同步更新；切回后全部恢复为关闭；
- ✅ 切到「插件同步」显示 14 个插件开关与远端插件按钮（无对话下拉框）；切到「连接与运行」显示连接表单与动作按钮；切换后不残留上一页提示；浏览器控制台无错误；
- ✅ `node --test` 覆盖新增的对话列表逻辑（跳过 subagent、按工作区过滤、标题/创建时间/模式映射）。
- ⚠️ 其余浏览器（Firefox）与窄屏布局未做人工视觉确认。

v0.6.0 验证（真实 Koofr + 运行中的 DSH 桌面宿主）：

- ✅ 修复前真实 `import` 预演返回 0 个远端会话/插件：Koofr 的 PROPFIND 目录 href 不带尾斜杠，旧代码把 `devices`、设备目录、`sessions` 都当成普通文件；修复后按 `resourcetype` 识别目录，真实预演立即看到 iPad 的 2 个会话与两个追加。
- ✅ 第一轮真实导入中 3.7 MiB 的 `session-522a…` 在默认 20 秒 GET 超时下被记为「解析失败」；把正文传输最低放宽到 5 分钟后，`import` 预演返回 `将追加: 2`（分别 +402 条、+1203 条），不再超时。
- ✅ `node --test` 9 项全部通过：Koofr 无尾斜杠目录解析、默认全开与显式关闭持久化、多设备快照只选最长可追加版本、真实 HTTP 模拟 DAV 的导入/哈希变更导出/预演只读/同步回传、上传型插件内容哈希更新与忽略旧设备清单。
- ✅ 在运行中的桌面 Host 执行真实全量同步：导出默认工作区 40 个对话（预演 230982.6 KiB，远端本机命名空间最终 40 个文件 / 246421570 字节），导入 iPad 的两个对话后本地事件数由 329/345 变为 731/1548，再把合并结果回传到本机命名空间；随后导入预演返回 `无变化: 2`，没有重复追加。
- ✅ 真实远端插件清单包含 17 个已安装插件（3 个 `upload` 条目含 `contentHash`）；把自动同步间隔恢复为 15 分钟后，后台 tick 自动完成并记录上次摘要（当轮 `导出 1，未变化 39，插件导出 17，导入新建 0`，多出的 1 个是仍在写入的本会话）。
- ⚠️ 未从真实 iPad 上点火验证新版 UI/插件更新链路（本机无法操作 iPad 的 DSH）；插件文件替换更新与恢复逻辑由模拟 `pluginManager` 的回归用例验证。
- ⚠️ 仓库型插件只保证缺机安装，不验证版本升降级；未做插件配置行、启用开关、附件 GC 或冲突合并。

## 已知限制 / 后续

- 只在两端日志是「前缀 + 新尾部」时自动合并；真正分叉只报告，不做三方合并或人工裁决。当前实现假定正常会话日志是追加式的。
- 只同步默认工作区，非默认工作区不处理。
- 自动同步仅在 DSH 运行期间生效；失败按间隔重试，没有指数退避与「对话结束即同步」触发。需要立即同步时点设置页「执行同步」。
- 默认全开会让首次同步上传默认工作区全部历史对话；只需部分对话时先在「对话同步」里把其它设为关闭。每个会话每次导出仍会读本地日志算哈希（未变化只是跳过 PUT，不省本地读）；超大会话首次上传仍偏慢，30 分钟总超时内的未完成上传会在下一轮重试（导出缓存整轮结束才落盘）。
- 附件远端只有上传、没有清理（孤儿附件不会自动 GC）；`off` 会话不导出，但历史远端数据保留。`files` 模式需要两端同一会话都选「包括文件同步」，否则只报告模式不一致。
- 插件安装交给 `pluginManager.installBundle`，兼容性检查与构建脚本审批由 DSH 插件管理器负责；本插件不做额外的 `engines.dsh` 校验。仓库型插件只保证缺机安装，不强制升级已安装版本。
- 上传型插件只做文件级搬运（跳过 `node_modules/` 等），不在目标机为它运行安装脚本；需构建的按 DSH 插件管理器的提示批准。仅本插件在 `DSH_HOME/webdav-sync/imported-plugins` 管理的已有副本会自动替换更新；本地开发目录（例如 `C:\dev\...`）和 iPad 之外的未托管副本不会被远端覆盖。
- 插件清单以 `exportedAt` 最新的整份为准，不合并旧设备名单；同名插件不做版本冲突裁决，也不在设备间同步插件启用/禁用开关、配置行或私有状态。
- 插件更新是「下载校验 → 卸载旧副本 → 装新副本 → 失败恢复旧目录」；依赖 DSH 插件管理器的 HMR/重载能力与实际网络，失败只计入「安装/更新失败」并给出原因，不会中断会话导出。
- 远端插件列表只能看到「其它设备已导出」的清单：最新一份清单为空时看不到更旧设备里的插件。
- 端到端加密未做（见状态）。偏好设置同步（设置条目的三方合并）待做。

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
