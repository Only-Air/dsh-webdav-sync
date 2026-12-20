# dsh-webdav-sync

基于 WebDAV 的 DeepSeek Harness 会话同步插件（v0.5.0：图形化设置页（二级菜单：对话同步 / 插件同步 / 连接与运行）+ 按会话同步开关 + 每小时自动同步 + 附件同步 + 插件同步 + 远端插件列表/独立导入 + 默认工作区锁定）。

把默认工作区的会话记录备份到 WebDAV，并从其它设备的备份中恢复会话。连接配置既可以用 `webdav_sync` 工具，也可以在 **DSH 设置 → 同步** 里图形化完成。

**默认所有对话都关闭同步**；只有你在 **设置 → 同步 → 对话同步**（或会话行「…」菜单）里开启过的会话才会被导出/自动同步（`仅内容同步` 或 `包括文件同步`）。非默认工作区的会话不参与同步。

**默认所有插件也都关闭同步**；在 **设置 → 同步 → 插件同步** 里逐项勾选。有仓库地址的插件只记仓库与版本，没有仓库的私人插件（创造模式写的、`link:` 本地插件）直接上传插件本体。

## 状态

- ✅ 按会话同步开关：**设置 → 同步 → 对话同步** 二级菜单里为默认工作区的每个对话选择 `关闭同步` / `仅内容同步` / `包括文件同步`（默认全关）；会话行「…」菜单 → **WebDAV 同步** 仍保留为快捷入口
- ✅ 会话导出（增量）：已开启的会话 → 远端 `devices/<本机设备ID>/sessions/<会话ID>.jsonl`；事件数没变则跳过上传
- ✅ 附件同步：`包括文件同步` 模式上传图片/文件附件（内容寻址 `attachments/<sha256[0:2]>/<sha256>`，远端已存在则跳过）；`仅内容同步` 模式以 `[图片未同步]` / `[附件未同步]` 占位，不传字节
- ✅ 每小时自动同步：默认 60 分钟一次，可配（`autoSyncIntervalMinutes`，0 关闭）；只同步已开启的会话；结果记入 `state.json`
- ✅ 会话导入：其它设备备份中的会话 → 本地（新建 / 追加剧情；分叉冲突只报告不处理；未开启同步/模式不一致的会话跳过）
- ✅ **插件同步**：已安装插件逐个开关（**默认全关**），有仓库的记仓库地址与版本，没有仓库的私人插件直接上传本体；导入时用 `pluginManager.installBundle` 装回
- ✅ **远端插件可见**：设置页有「查看远端插件」与独立的「插件导入预演 / 导入远端插件」按钮——新设备本机还没勾任何插件时，也能先看到其它设备带过来的插件清单并单独导入
- ✅ **固定默认工作区**：首次解析后把工作区路径写进 `config.json`（`workspacePath`），改名后仍认同一个工作区
- ✅ 工具动作：`status` / `test` / `configure` / `export` / `import` / `import-plugins` / `sync`
- ✅ 图形化设置页：DSH 设置 → 同步（二级菜单：对话同步 / 插件同步 / 连接与运行；对话列表与模式选择、自动同步间隔与状态、插件同步清单、连接表单、测试、导出、导入预演/执行、同步预演/执行、结果回显）
- ⬜ 外观与偏好设置同步（设置条目的三方合并）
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
2. 切到 **对话同步**，在对话列表里为想同步的对话选择 `仅内容同步` 或 `包括文件同步`（也可以继续用会话行「…」→ **WebDAV 同步**）。**默认所有对话都是「关闭同步」**，不开启就不会被导出，自动同步也不会带上它。
3. 在 **连接与运行** 点「导出本机会话」，或开启后等自动同步（每小时一次，默认整点起算：距上次同步满 60 分钟后的 30 秒内触发）。
4. 另一台设备同样安装本插件、填同一个 WebDAV 地址；对要补进来的会话，在 **连接与运行** 点「导入预演」确认计划，再「执行导入」。导入新建的会话会继承远端记录的模式（`content` / `files`）并在本机开启同步。
5. 需要把插件也带过去：在 **设置 → 同步 → 插件同步** 里开启要同步的插件（默认全关），导出后另一台设备切到 **插件同步** 点「查看远端插件」确认能看到清单，再点「插件导入预演」→「导入远端插件」（或直接「执行导入」/「执行同步」），缺失的插件会按仓库地址（或上传的本体）自动安装。
6. 只有默认工作区的对话能开启同步；首次解析后插件会把该工作区路径固定写入 `workspacePath`，所以给工作区改名不会导致「不认工作区、开不了同步」。其它工作区的对话不会出现在「对话同步」列表里，直接调 API 也会被 `403` 拒绝。

### 更新

```powershell
git -C C:\dev\dsh-webdav-sync pull
```

然后在 DSH 里重载插件或重启，刷新页面。注意：如果之前用 `plugin_manager` 安装过，更新后无需重新安装，重载即可生效。

## 会话同步开关

- 入口（首选）：**设置 → 同步 → 对话同步**。二级菜单的「对话同步」列出默认工作区里可同步的对话（最新在前，跳过 subagent），每行显示标题、创建时间和同步方式下拉框；改动立即保存，并在菜单下方显示 `对话同步设置已更新: …` 提示。列表由 `GET /api/sessions` 提供。
- 快捷入口（仍保留）：会话行右侧 `…`（三点）菜单 → **WebDAV 同步** → 三个选项；菜单当前模式前带 ✓，点击后立即生效并弹 toast（`已开启 WebDAV 同步：仅内容同步` 等）。
- 三种模式：
  - `关闭同步`：不导出、不自动同步（默认）；
  - `仅内容同步`：会话事件里所有图片/文件附件块替换为 `[图片未同步]` / `[附件未同步]` 占位文本，不上传附件字节；
  - `包括文件同步`：保留附件引用，并额外上传附件字节到远端 `attachments/<sha256[0:2]>/<sha256>`；导入时按引用下载回本机附件库。
- 只有**默认工作区**的对话可以开启同步：其它工作区的对话不会出现在「对话同步」列表里；会话「…」菜单只对默认工作区会话显示该子菜单（`sessionModeInfo().allowed === false` 的会话直接返回空菜单）；非默认工作区会话即使调用 API 也会收到 `403 只有默认工作区里的对话可以开启 WebDAV 同步`。
- 会话开关存于 `<DSH_HOME>/webdav-sync/sessions.json`：

  ```json
  { "format": 1, "sessions": { "<sessionId>": "files", "<sessionId2>": "content" } }
  ```

  没有条目的会话即 `off`。`sessions.json` / `state.json` 是本机状态，不参与远端同步。
- 浏览器半与宿主通过同源 API 通信：

  | 路由 | 说明 |
  | --- | --- |
  | `GET /plugins/dsh-webdav-sync/api/sessions` | `{sessions: [{id, title, createdAt, mode}]}`，默认工作区可同步对话（最新在前，不含 subagent） |
  | `GET /plugins/dsh-webdav-sync/api/session-mode?sessionId=…` | `{sessionId, allowed, mode, workspace}` |
  | `POST /plugins/dsh-webdav-sync/api/session-mode` | `{sessionId, mode}`，`mode` ∈ `off` / `content` / `files` |

## 插件同步

在 **设置 → 同步 → 插件同步** 二级菜单里，逐项开关要同步的插件。**默认所有插件都是关闭的**（新装的插件也默认关），只有开启过的才会导出。`@local/dsh-webdav-sync` 自己不在清单里。

清单来自 `pluginManager.listBundles()` 里 `installed === true` 的本机 profile 插件，按来源分两类：

| 类型 | 判定 | 同步内容 | 导入时怎么装 |
| --- | --- | --- | --- |
| `repo` | `package.json` 有 `repository`，或安装来源是 git 地址 | 仓库地址 + 版本 + 安装 spec | `pluginManager.installBundle(install)`（优先 `name@version`，否则仓库地址） |
| `upload` | 没有仓库地址（创造模式写的私人插件、`link:` 本地插件） | 上传插件目录本体（`lib/`、`package.json`、`cordis.patch.yml` 等） | 下载到 `~/.dsh/webdav-sync/imported-plugins/<encName>/` 后 `installBundle(绝对路径, { enabled: true })` |

- 上传本体时跳过 `node_modules/`、`.git/`、`.DS_Store`、`*.log`、`*.tmp`、`.env*`、`.npmrc` 等，符号链接不跟随；上限 500 个文件 / 50 MiB。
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
    "description": "…", "files": [{ "path": "package.json", "size": 475 }],
    "fileCount": 5, "bytes": 9868 }
  ```

- 导入：只看**其它设备**的 `plugins.json`（同名取 `exportedAt` 最新的一份）。本机已安装的跳过并列在输出里；本机没装的按上表安装。安装失败（包不存在、GitHub 不可达、需要构建脚本等）只记录在该条目并汇总，不影响会话导出。安装成功后插件为启用状态（`installBundle(..., { enabled: true })`）。
- 本机勾选状态存于 `<DSH_HOME>/webdav-sync/plugins.json`：

  ```json
  { "format": 1, "plugins": { "dsh-context": true, "@local/dsh-compact-early": true } }
  ```

  没有条目的插件＝关闭。
- `export` / `import` / `sync` 与自动同步都会带上插件；预演（`dryRun`）会输出「插件同步(预演): 远端 N 个（将安装 X，本机已有 Y）」与逐条计划。
- 新设备上「插件同步」卡片默认是空列表（本机还没勾过任何插件）。点「查看远端插件」会列出**其它设备**清单里的插件（名称、版本、仓库地址或上传文件数、来自哪台设备、本机是否已安装），再用「插件导入预演」「导入远端插件」单独导入，不需要先有本机插件可勾。
- API：`GET /api/state` 返回 `plugins: [{ name, version, kind, repo, install, description, enabled }]`；`POST /api/plugin-mode` `{ name, enabled }` 切换（`name` 必须是本机已安装的非自身插件）；`GET /api/remote-plugins` 返回 `{ ok, plugins: [{ name, version, kind, repo, install, device, installed }], errors }`。

## 固定默认工作区

- 首次解析默认工作区后，插件会把该工作区的路径写进 `config.json` 的 `workspacePath`（状态接口里 `workspace.pinned === true`）。之后即使工作区改了显示名/标题，仍按这个路径认同一个工作区，不会「改名就不认了」。
- 设置页的「工作区路径」字段会预填当前工作区；保存时留空＝重新自动选默认工作区并把它固定下来。
- 「只有默认工作区」的判定用的是这个固定下来的工作区（`workspace.sessionIds` 或会话 `cwd` 等于该路径）。
- 如果固定的路径已经不再登记为 DSH 工作区，`GET /api/state` 的 `workspaceError` 会给出提示：`已固定的工作区目录没有登记为 DSH 工作区：<path>（请在插件设置里重新填写工作区路径）`；把它清空重新保存即可。

## 自动同步

- 配置项 `autoSyncIntervalMinutes`：默认 `60`，`0` 关闭（也可以直接不填 WebDAV 地址，此时自动同步自然不触发）。
- 宿主半每 30 秒 tick 一次（`AUTO_SYNC_TICK_MS = 30_000`，`unref` 掉不阻塞退出）：距上次尝试满 `interval` 分钟（容差 15 秒）才执行，执行的是 `sync`（先导出、再导入，非预演）。
- 自动同步只导出**已开启同步**的会话；导入时只新建「本机没有」的会话，对已存在但本机模式为 `off`/与远端不一致的会话跳过（见导入规则）。
- 每次执行结果写入 `<DSH_HOME>/webdav-sync/state.json`（`lastAutoSyncAt` / `lastAutoSyncOk` / `lastAutoSyncSummary` / `lastAutoSyncError`），设置页会显示「下次自动同步」时间。失败不会抛到宿主，只记录在 `lastError`，下一周期按间隔重试（没有单独退避）。
- 单次自动同步的超时是 30 分钟（`AUTO_SYNC_TIMEOUT_MS`）；设置页「执行导入 / 执行同步」请求的超时同样是 30 分钟。
- **导出增量**：`state.json` 里的 `exportedSessions` 记录每个已导出会话的 `{base, mode, eventCount}`。同一 WebDAV 地址、同一模式和事件数都没变时会话不会再上传（`未变化(跳过上传)`）；远端已存在的附件用 `HEAD` 跳过。新事件/改模式/换服务器时会重新上传。
- 自动同步只捕捉「在 DSH 运行期间」的周期：没有常驻服务，DSH 关闭时不会跑；启动后会尽快补一次（受上次时间约束）。

## 图形化设置页

打开 **设置 → 同步**（`settings.section`，order 13，排在「插件」之前）。顶部卡片显示说明与当前状态（工作区路径、会话数、设备、配置文件）；下方是横向二级菜单，分成三个子页面：

- **对话同步**（默认打开）：选择要同步的对话。
  - 列出默认工作区里可同步的对话（最新在前，跳过 subagent），每行显示标题、创建时间和同步方式下拉框（`关闭同步` / `仅内容同步` / `包括文件同步`）；改动立即保存，并在二级菜单下方显示提示。
  - 显示已开启同步的数量（仅内容 / 包括文件），以及自动同步状态：间隔、上次运行结果与摘要、下次预计运行时间。
- **插件同步**：本机已安装插件清单（名称、版本、类型 `仓库`/`上传`、仓库地址或说明），逐项开关（`已开启` / `已关闭`）；**默认全部关闭**，开启即生效。卡片下方另有「查看远端插件」「插件导入预演」「导入远端插件」三个按钮与远端插件列表（`本机已安装` / `可导入`）。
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
| `POST /plugins/dsh-webdav-sync/api/plugin-mode` | `{ name, enabled }` 开关单个插件的同步（默认全关） |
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
| `timeoutMs` | 单请求超时，默认 20000 |
| `autoSyncIntervalMinutes` | 自动同步间隔（分钟），默认 60，0 关闭 |

> 对话的同步开关在 **设置 → 同步 → 对话同步**（或会话「…」菜单、`/api/session-mode`）里改；工具没有 `session-mode` 动作。

> `import-plugins` 只做插件导入（`dryRun` 默认 `true`，先预演），不会动会话；`import` / `sync` 仍会连带安装远端插件。

配置存放在 `<DSH_HOME>/webdav-sync/config.json`（默认 `~/.dsh/webdav-sync/config.json`），密码是明文，**仅限本地自用**。状态文件：`sessions.json`（会话开关）、`plugins.json`（插件开关，默认空＝全关）、`state.json`（自动同步结果与导出缓存）。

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

## 已知限制 / 后续

- 冲突目前只报告，不做条目级三方合并与人工裁决。
- 只同步默认工作区，非默认工作区不处理。
- 自动同步仅在 DSH 运行期间生效；失败按间隔重试，没有指数退避与「对话结束即同步」触发。
- 每个已开启会话导出时仍需读本地日志计算事件数与哈希（未变化时只是跳过 PUT，不省本地读）；超大会话首次上传仍偏慢。
- 附件远端只有上传、没有清理（孤儿附件不会自动 GC）；`off` 会话不导出，但历史远端数据保留。
- 插件安装交给 `pluginManager.installBundle`，兼容性检查与构建脚本审批由 DSH 插件管理器负责；本插件不做额外的 `engines.dsh` 校验。
- 上传型插件只做文件级搬运（跳过 `node_modules/` 等），不在目标机为它运行安装脚本；如插件需要构建，按 DSH 插件管理器的提示批准。
- 插件清单只记录「是否勾选」；同名插件按各设备清单里 `exportedAt` 最新的一份处理，不做版本冲突裁决。
- 插件导入依赖目标机的网络与 DSH 插件管理器（GitHub 可达性、构建脚本审批等）；失败只计入「安装失败」并给出原因，不会中断会话同步。
- 远端插件列表只能看到「其它设备已导出」的清单：先有一台设备勾选并导出插件，新设备才能看到/导入。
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
