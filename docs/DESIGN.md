# 个人工具箱（PersonalToolbox）· 技术设计

> 状态：v1.0.3；当前已接入 12 个平台、文本对比及加解密工具，采用两层折叠导航。各阶段验收记录见 README 与 docs/reports。
> 定位：Windows 桌面工具箱；首个工具为京东 SP-API 平台通用请求调试台，菜单可持续扩展其他个人工具。

---

## 1. 目标

| 需求 | 实现 |
| --- | --- |
| 把网页版京东调试工具变成客户端 | Electron 客户端，主进程直连网关，界面重写为桌面布局 |
| 可安装的 exe | electron-builder 产出 NSIS 安装包 + 免安装便携版 |
| 菜单化、可扩展 | 工具注册表驱动侧栏、首页卡片、路由、原生菜单与快捷键 |
| 界面美观、布局清晰 | 设计令牌 + 浅/深色主题 + 分组侧栏 + 两栏调试台 + 抽屉/命令面板 |
| 模块化、可维护 | 主进程 / preload / 渲染进程分层；工具独立目录；纯函数抽离可单测 |
| 每次 exe 有版本区分 | 文件名、exe 文件属性、窗口标题、侧栏、关于页统一 SemVer；发版脚本 + CI |

**非目标**：自动更新、账号体系、云同步、多语言、macOS/Linux 安装包。

---

## 2. 技术选型

| 方案 | 结论 | 理由 |
| --- | --- | --- |
| **Electron 45 + electron-builder 26** | 采用 | 直接复用原 HTML/CSS/JS；主进程 Node HTTP 直连网关，彻底去掉本地代理与 CORS；一条命令产出带版本 NSIS 安装包 |
| Tauri 2 | 放弃 | 本机无 Rust 工具链，首次编译成本高；仍需重写通信层 |
| .NET WPF | 放弃 | 界面全部重写，迭代成本高，视觉与 Web 版差距大 |
| PySide6 | 放弃 | 打包体积、杀软误报、维护成本更高 |

渲染层：**原生 ES Modules + 自研轻量组件**，不引入 Vue/React，不使用打包器。

- 工具页交互不复杂，零构建链让改完重启即生效；
- 依赖只有 Electron + electron-builder，供应链面小；
- 模块边界靠目录、manifest、core 层约束，足够支撑长期扩展。

运行基线：Windows 10 1809+ / Windows 11，x64。

---

## 3. 运行时架构

```text
┌──────────────────────── Renderer（app://bundle）────────────────────────┐
│ app.js → tools/index.js → registry → router → tools/<id>               │
│   ├─ platforms/<platform-id>/renderer  平台界面与校验适配                │
│   └─ shared/                           多平台共享纯逻辑                   │
│ 页面组件 / 工具 UI（无 Node 权限，contextIsolation + sandbox）            │
└──────────────────────────────┬──────────────────────────────────────────┘
                     window.toolbox（preload contextBridge 白名单）
┌──────────────────────────────┴──────────────────────────────────────────┐
│ Main Process                                                            │
│  window.js / protocol.js / security.js / menu.js                        │
│  http-core.js   Node https 转发：超时、重定向、gzip/br、大小限制           │
│  ipc/store.js   settings.json；AppSecret 用 safeStorage 异步加密           │
│  ipc/app.js     另存为 / 外链 / 剪贴板 / 打开目录 / 版本信息               │
└─────────────────────────────────────────────────────────────────────────┘
```

关键决策：

1. **取消原 `server.mjs` 本地代理**：请求由主进程发出，没有端口、没有 CORS、没有杀软对本地端口的误报。
2. **自定义 `app://` 协议**：ES Modules、fetch、clipboard 都处于安全上下文；可返回严格 CSP；比 `file://` 更接近真实 Web 运行环境。
3. **渲染进程零 Node 能力**：`contextIsolation`、`sandbox`、`nodeIntegration: false`，系统能力只走 IPC。
4. **HTTP 核心与 IPC 解耦**：`http-core.js` 不依赖 Electron，可直接用 Node `node:test` 起本地服务器测试重定向、gzip、状态码与参数校验。
5. **平台代码隔离**：平台签名、参数规则和接口适配器放进 `src/platforms/<platform-id>/`；通用请求编排不硬编码 JD。

---

## 4. 目录结构

```text
PersonalToolbox/
├─ package.json                 # 版本唯一来源 + 脚本
├─ electron-builder.yml         # 安装器 / 图标 / 版本化文件名
├─ build/icon.svg|png|ico       # 品牌图标
├─ scripts/
│  ├─ build-info.mjs            # 版本 + commit + 构建时间 → src/build-info.json
│  ├─ release.mjs               # 升版本 → 测试 → 构建 → 发布说明 + SHA-256
│  ├─ verify-dist.ps1           # 静默安装 → 校验版本 → 启动 → 卸载
│  └─ make-icon.mjs             # SVG → png/ico（按需临时安装 sharp）
├─ src/main/
│  ├─ index.js  window.js  window-state.js  protocol.js  app-resource-path.js  security.js  menu.js
│  ├─ http-core.js
│  ├─ version.js  logger.js
│  └─ ipc/{index,http,store,app}.js
├─ src/preload/index.cjs
├─ src/platforms/
│  ├─ renderer-registry.js       # 前端平台适配器注册表
│  └─ jd-sp-api/
│     ├─ address-config.json     # 默认平台、环境与接口目录
│     ├─ migration.js            # 首次升级的一次性数据迁移
│     ├─ main/signer.js           # JD 主进程签名器
│     └─ renderer/                # JD 参数、地址和签名适配
├─ src/shared/                    # HTTP 方法等跨平台共享逻辑
├─ src/renderer/
│  ├─ index.html  app.js
│  ├─ core/      # dom / registry / router / store / theme / toast / modal /
│  │             # clipboard / json / icons / format
│  ├─ components/ # sidebar / topbar / palette
│  ├─ styles/     # tokens / base / layout / components / tools/*
│  └─ tools/
│     ├─ index.js
│     ├─ home/  jos-tester/  json-tool/  settings/  about/
│     ├─ jos-tester/             # 通用请求页面与共享参数表 UI
│     └─ diff-tool/              # 文本对比：原文区 + 双栏虚拟列表 + 中缝合并按钮
├─ src/shared/diff/              # 文本对比纯逻辑（拆行 / Myers / 差异块 / 行内 / 合并），不依赖 DOM
├─ src/renderer/dev/smoke.js    # 仅 ?smoke=1 加载的 UI 冒烟脚本
└─ tests/                       # 签名 / HTTP / 版本 / 接口目录 + live 脚本
```

---

## 5. 工具插件模型

每个工具导出一个 manifest：

```js
export default {
  id: 'my-tool',            // 唯一，kebab-case，路由 #/my-tool
  title: '我的工具',
  group: '文本工具',         // 工作台 / 接口调试 / 文本工具 / 系统
  icon: 'sparkles',         // core/icons.js 中的图标名
  order: 40,
  shortcut: 6,              // 实际序号按可见工具顺序生成；快捷键映射见 shared/navigation.js
  description: '一句话说明',
  keywords: ['搜索', '关键词'],
  mount(container, ctx) {}, // ctx = { store, version, router }
  // 返回 cleanup 函数，用于清理定时器/监听/外部节点
};
```

- `tools/index.js` 显式 import 并注册，注册顺序即侧栏顺序（再按 `group` / `order` 排序）。
- `registry.js` 校验 id 格式、必填字段、重复 id。
- 侧栏、首页卡片、命令面板、路由都从注册表读取；新增工具无需改框架。
- 工具之间禁止互相 import；共享逻辑放 `core/`。
- 清理函数在路由切换时执行，避免抽屉/弹窗/定时器泄漏。

详细模板见 [ADD_A_TOOL.md](ADD_A_TOOL.md)。

---

## 6. 京东 SP-API 平台工具实现

模块拆分：

| 文件 | 职责 |
| --- | --- |
| `jd-sp-api/address-config.json` | 环境地址、接口名、方法、后缀、文档链接、示例报文与请求体规则；设置页可编辑和校验 |
| `jd-sp-api/main/signer.js` | 主进程 JD 签名器；按 JD 规则排序计算，不改写 UI 参数顺序 |
| `jd-sp-api/renderer/*` | JD 参数默认值、签名元数据与请求校验 |
| `renderer-registry.js` | 前端平台适配器注册；只有已实现的平台模块才可用 |
| `request-builder.js` / `transport.js` | 通用请求载荷与 IPC HTTP 传输 |
| `view.js` | 通用调试 UI；从配置读取目录、环境、示例和 API 元数据 |
| `migration.js` | 首次升级时清理已批准的数据，使用版本标记避免重复执行 |

当前目录至少覆盖以下 5 个接口：

| 接口 ID | 用途 |
| --- | --- |
| `postWaybill` | 获取运单号 |
| `batchPostWaybillPrintData` | 获取运单打印数据 |
| `listContractCarrierOutlets` | 获取签约承运商网点 |
| `listCarriers` | 获取承运商列表 |
| `listPrintTemplates` | 获取打印模板列表 |

页面是通用 SP-API 请求调试台，而不是某一个运单接口的专用表单：接口目录提供可选的元数据和示例，用户仍可编辑请求方法、请求后缀、请求体与环境。初始状态使用预发域名，接口选择和请求后缀均为空；空状态不应偷偷回退到获取运单号。

签名口径（与网关一致）：

```text
signStr = AppSecret
        + "X-JOS-Access-Token" + token
        + "X-JOS-App-Key"      + appKey
        + "X-JOS-Timestamp"    + 13 位毫秒时间戳
        + "body"               + 去换行后的报文
        + AppSecret
X-JOS-Sign = MD5(signStr).toUpperCase()
```

- 网关验签前剥掉 `\r\n`，空格/缩进保留；`effectiveBody()` 只对合法 JSON 去换行。
- `GET/HEAD` 不发 body，签名串也不含 body 段。
- 时间戳按配置持续更新；签名只在发送时由主进程计算，请求详情只保留最近一次发送快照。
- JSON 响应格式化后默认展开结构；用户可手动折叠节点，折叠不会更改原文或复制内容。
- 状态码语义：2xx 绿、4xx 黄、5xx/网络错误红；京东业务校验失败常见 503，同时展示 `errorList`。

---

## 7. 版本与构建

**唯一版本源**：`package.json` 的 `version`（SemVer）。构建前 `scripts/build-info.mjs` 生成：

```json
{ "version": "1.0.0", "commit": "abc1234", "builtAt": "2026-12-08T...", "channel": "stable" }
```

**版本出现的位置**：

| 位置 | 示例 |
| --- | --- |
| 安装包文件名 | `PersonalToolbox-Setup-1.0.0.exe` |
| 便携版文件名 | `PersonalToolbox-1.0.0-Portable.exe` |
| exe 文件属性 | ProductVersion `1.0.0.0` / FileVersion `1.0.0` |
| 窗口标题 | `首页 · 个人工具箱 v1.0.0` |
| 侧栏版本徽标 | `v1.0.0` |
| 设置 / 关于 | 版本、构建时间、commit、Electron/Chromium/Node |
| 发布目录 | `RELEASE-1.0.0.md`、`SHA256SUMS.txt` |

**发版流程**：

```bash
npm run release -- patch
```

内部顺序：单元测试 → Electron 冒烟测试 → 写入新版本（package.json + lock）→ build-info → electron-builder → 发布说明 + SHA-256。失败自动回滚版本文件。

**CI**：`.github/workflows/build.yml`。PR 跑测试；推送 `v*` tag 或手动触发时构建并上传带版本的 exe、发布说明与校验和。

**签名**：当前未配置代码签名，`CSC_IDENTITY_AUTO_DISCOVERY=false`；企业分发需自行购买证书，README 已说明 SmartScreen 提示。

---

## 8. 安全设计

- `contextIsolation: true`、`sandbox: true`、`nodeIntegration: false`、`webSecurity: true`。
- 严格 CSP：`default-src 'self'`，脚本仅本地；禁止 `object-src`、`base-uri`、`form-action`。
- 自定义协议按路径前缀只读映射 `src/renderer`、`src/platforms`、`src/shared`；每个根目录独立校验边界并拒绝路径穿越。
- 禁止任意导航、新窗口、`webview`、权限申请；外链仅允许 `https` 且交给系统浏览器。
- 请求头和 Query 草稿只留在运行内存，不写入本机设置或请求历史；授权历史与选择记住的凭据使用 Electron `safeStorage` 加密。
- AppSecret 在界面明文显示；默认忽略发送但参与签名，用户取消忽略后可作为请求头发送。最近发送快照按用户要求明文展示，不会写入本机历史。
- 主进程 HTTP：方法白名单、8 MB 请求体、64 MB 响应体、60s 超时、最多 5 次重定向、剥离 `Host/Content-Length` 等危险头。
- 配置原子写入（临时文件 + rename）；单实例锁；日志不含凭据。

---

## 9. 测试与验收

| 层级 | 内容 | 结果 |
| --- | --- | --- |
| 单元测试 | 地址配置/迁移、资源路径边界、签名、HTTP、参数、JSON 折叠 | 91 / 91 通过 |
| UI 冒烟 | 真实 Electron：地址卡片/固定布局、字体、cURL 详情、地址配置、签名快照、历史、搜索、JSON/XML 折叠、设置 | 117 / 117 通过；运行时错误 0 |
| 真实网关 | 假凭据 + 空报文请求预发网关，预期 400/503 | 不在本次回归中伪造或代替真实联调 |
| 安装包 | 静默安装 → ProductVersion 校验 → 启动窗口标题 → 卸载 | 沿用 v1.0.1 历史基线，未因本次文档/测试改动重跑 |

冒烟测试由 `npm run smoke` 运行，失败退出码非 0；本次截图写入 `docs/screenshots/`，可直接用于 README。

---

## 10. 交付物

- 安装包：`release/PersonalToolbox-Setup-<version>.exe`
- 便携版：`release/PersonalToolbox-<version>-Portable.exe`
- 发布说明与校验和：`release/RELEASE-<version>.md`、`release/SHA256SUMS.txt`
- 完整源码、README、设计文档、扩展指南、MIT License、GitHub Actions
- 界面截图（首页 / 京东工具 / 响应 / 抽屉 / 历史 / JSON / 设置 / 深色）

---

## 11. 后续可扩展方向

1. 更多接口：在地址配置 JSON 中新增接口元数据；需要新增默认 Query 时同步编辑参数配置 JSON。
2. 新工具：按 `ADD_A_TOOL.md` 新增目录 + manifest，菜单自动生成。
3. 自动更新：接入 electron-updater 与私有/公开更新源（当前未做）。
4. 代理支持：当前主进程 Node HTTP 直连；如有企业代理需求可增加 PAC/HTTP 代理配置。
5. 代码签名：购买证书后配置 electron-builder 签名，消除 SmartScreen 提示。
