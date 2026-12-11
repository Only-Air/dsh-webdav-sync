# dsh-webdav-sync

基于 WebDAV 的 DeepSeek Harness 会话同步插件（M1 + M2 图形化设置页）。

把默认工作区的会话记录（仅对话内容）备份到 WebDAV，并从其它设备的备份中恢复会话；连接配置既可以用 `webdav_sync` 工具，也可以在 **DSH 设置 → 同步** 里图形化完成。

## 状态

- ✅ 会话导出：本机全部会话 → 远端 `devices/<本机设备ID>/sessions/<会话ID>.jsonl`
- ✅ 会话导入：其它设备备份中的会话 → 本地（新建 / 追加剧情；分叉冲突只报告不处理）
- ✅ 附件剔除：图片、文件附件不上传，远端以 `[图片未同步]` / `[附件未同步]` 占位
- ✅ 工具动作：`status` / `test` / `configure` / `export` / `import` / `sync`
- ✅ 图形化设置页：DSH 设置 → 同步（连接表单、测试、导出、导入预演/执行、同步预演/执行、结果回显）
- ⬜ 插件清单同步（M3）、外观与偏好设置同步（M3）、定时自动同步（M4）
- ⬜ 冲突人工裁决（配合条目级三方合并）

## 安装

### 环境要求

- 支持本地 bundle 安装的 DeepSeek Harness（需要 `plugin_manager` 工具， Desktop / Web 版本均可）；
- 插件不引入任何 npm 依赖：宿主半只用 Node 内置模块，浏览器半由 DSH 客户端模块机制自动加载；
- **无需 `npm install`，无需构建**。

### 从 GitHub 安装

1. 克隆仓库到本机（路径建议不含空格，例如 `C:\dev\dsh-webdav-sync`）：

   ```powershell
   git clone https://github.com/<你的用户名>/dsh-webdav-sync.git C:\dev\dsh-webdav-sync
   ```

2. 在 DSH 会话里安装（`plugin_manager` 需要 danger-full-access 权限）：

   ```js
   plugin_manager({ action: 'install_bundle', target: 'C:\\dev\\dsh-webdav-sync' })
   ```

3. 刷新页面（或重启 DSH）。之后：

   - 设置里出现 **「同步」** 页签；
   - 工具列表里出现 `webdav_sync`。

### 手动安装（等价操作）

如果不想用 `plugin_manager`：

1. 把插件目录放到 profile 的依赖里：`~/.dsh/profiles/<profile>/package.json` 的 `dependencies` 加一行
   `"@local/dsh-webdav-sync": "link:C:/dev/dsh-webdav-sync"`；
2. 在同一个 `package.json` 的 `dsh.profile.bundles` 里追加 `@local/dsh-webdav-sync`；
3. 重启 DSH，`plugin_manager({ action: 'list_plugins' })` 里能看到 `include:dsh-webdav-sync` 即安装成功。

### 首次使用

打开 **设置 → 同步**，填 WebDAV 地址、用户名、密码（远端根目录默认 `/dsh-sync`），点「测试连接」；看到 `远端连接正常` 后点「导出本机会话」即可。另一台设备同样安装本插件、填同一个 WebDAV 地址，点「导入预演」确认计划，再「执行导入」。

### 更新

```powershell
git -C C:\dev\dsh-webdav-sync pull
```

然后在 DSH 里重载插件或重启，刷新页面。注意：如果之前用 `plugin_manager` 安装过，更新后无需重新安装，重载即可生效。

## 图形化设置页

打开 **设置 → 同步**（`settings.section`，order 13，排在「插件」之前）。页面包含：

- **连接**：WebDAV 地址、用户名、密码、远端根目录、设备名、超时；
  - 密码不回显，只显示 `h***d` 掩码；留空保存＝保留原密码，点「清除密码」＝删除；
  - 工作区路径留空＝默认工作区；设备名留空＝主机名。
- **动作**：测试连接 / 导出本机会话 / 导入预演 / 执行导入 / 同步预演 / 执行同步；
  - «预演» 只出计划，不写任何本地或远端数据；
  - 结果以纯文本回显在页面下方，和 `webdav_sync` 工具输出一致。
- **状态**：页面顶部显示当前配置、工作区路径和会话数。

浏览器半通过同源 JSON 路由访问宿主：

| 路由 | 说明 |
| --- | --- |
| `GET /plugins/dsh-webdav-sync/api/state` | 脱敏配置 + 工作区摘要 |
| `POST /plugins/dsh-webdav-sync/api/action` | `{action, ...}`，与工具同一套 `runAction` |

两条路由都要求自定义头 `x-dsh-webdav-sync: 1`，且 `Origin`（若存在）必须等于 `Host`；跨站页面无法带自定义头（会被预检拦下，而插件不应答 CORS），因此不需要额外令牌。

> 插件路由本身不参与 Cookie 鉴权（DSH 对插件路由的约定），上面这层校验就是设置页的写保护。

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

配置存放在 `<DSH_HOME>/webdav-sync/config.json`（默认 `~/.dsh/webdav-sync/config.json`），密码是明文，**仅限本地自用**。

## 远端目录结构

```
/dsh-sync/
└── devices/
    └── <deviceId>/
        ├── device.json                 # 设备信息 + 最近导出时间
        └── sessions/
            └── <sessionId>.jsonl       # 第 1 行 envelope，之后每行一个 SessionEvent
```

每台设备只写自己的命名空间，因此设备之间不会并发覆盖同一个对象；WebDAV 没有服务端合并能力，这是绕开锁的最简单做法。

`session.jsonl` 第 1 行：

```json
{"format":1,"kind":"dsh-webdav-sync/session","deviceId":"…","deviceName":"…","sessionId":"…","createdAt":0,"isSeeded":false,"eventCount":12,"exportedAt":0}
```

## 导入规则

对每个远端会话（排除本机自己的命名空间）：

| 本地情况 | 动作 |
| --- | --- |
| 没有此会话 | **新建**（用远端事件建会话，校验后挂进工作区） |
| 本地是远端的前缀，远端更长 | **追加**远端尾部事件 |
| 两边一致 | 无变化 |
| 远端是本地前缀，本地更长 | 本地更新，不动 |
| 前缀之后分叉 | **冲突**：只报告分叉位置，不写任何一方 |

- 运行中的会话写不动（单写者锁），会被记为「追加跳过」。
- 新建的会话会先 `readSession` 校验，再 `attachSession` 到工作区。
- 新事件按原样迁移（保留原 `seq`/`time`）；占位文本会替换原附件块。

## 验证状态

宿主侧（M1 实测）：内存版 WebDAV 服务器 + 桩化 DSH 服务端到端通过，真实宿主里 `status`/`test`/`export` 均正常（36 个会话 / 40.4 MiB，附件 0 残留）。

图形化设置页（M2）验证：

- ✅ 离线冒烟测试（`vm` 载入 `lib/client.js`，桩化 `__ModuleLoader__`/`ctx`，用真实 `react` 假 hooks 渲染两遍）：slot 注册 `{name:'settings.section', id:'webdav-sync', order:13, locale:'webdavSync'}`、zh/en 词条对齐、label 走词典、空状态与有数据状态均渲染无异常；
- ✅ 共享核心端到端（`lib/core.js` + 内存 WebDAV + 桩化服务）：`test`/`export`/`import` 预演与执行（新建 + 追加）/幂等复跑/`status`/`sync` 全通过；
- ✅ 真实宿主 API（curl）：`GET /state` 正常；无自定义头 → 403；跨站 `Origin` → 403；`configure`/`test`（207）/`export`（36 个会话，44.8 MiB）/`import` 预演均正常，随后 `configure` 清空配置成功；
- ✅ 客户端模块图（`ctx.clientModules`）里已出现 `@local/dsh-webdav-sync`，其 `/plugins/??@local/dsh-webdav-sync/client.js&rev=…` 返回 200；
- ⚠️ 页面本身的视觉/点击验证需要在已登录的 GUI 里刷新确认（本环境无法读已认证页面）。

## 已知限制 / 后续

- 冲突目前只报告，不做条目级三方合并与人工裁决。
- 只同步默认工作区，非默认工作区不处理。
- 不校验远端插件清单的版本兼容性（M3 时做 `engines.dsh` 检查）。
- 每次 `export` 全量重传所有会话（40 MiB 在窄带上很慢）；自动同步与增量在 M4。
- 自动同步（启动/对话结束触发、退避重试）在 M4。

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
