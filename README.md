# 个人工具箱 · Personal Toolbox

一个可扩展的 Windows 桌面工具箱。首个工具是**京东无界（JOS / SP-API）接口调试台**，并内置 JSON 工具；左侧菜单可持续加入新的个人小工具。

- 本地优先：凭据、草稿、请求历史只保存在本机
- 菜单化：工具注册表驱动侧栏、首页卡片、路由与快捷键
- 版本化：每次构建的安装包、exe 文件属性、应用内「关于」页都带 SemVer 版本
- 无需浏览器：主进程直连网关，没有本地代理服务、没有 CORS 问题

![首页](docs/screenshots/home.png)

![京东无界接口调试](docs/screenshots/jos-response.png)

<details>
<summary>更多界面截图</summary>

**凭据与签名抽屉**

![凭据与签名](docs/screenshots/jos-drawer.png)

**JSON 工具**

![JSON 工具](docs/screenshots/json-tool.png)

**命令面板（Ctrl+K）**

![命令面板](docs/screenshots/palette.png)

**请求历史**

![请求历史](docs/screenshots/jos-history.png)

**首页最近请求**

![首页最近请求](docs/screenshots/home-recent.png)

**深色主题**

![深色主题](docs/screenshots/jos-tester-dark.png)

**设置**

![设置](docs/screenshots/settings.png)

**关于（版本与构建信息）**

![关于](docs/screenshots/about.png)

</details>

## 功能

### 京东无界接口调试

- 接口目录：获取运单号 `postWaybill`、获取运单打印数据 `batchPostWaybillPrintData`
- 正式 / 预发域名切换，方法、后缀可改，按接口记住草稿
- Token / AppKey / AppSecret + 请求身份（`vender` / `supplier` / `userPin`）
- 自动生成 13 位时间戳与 MD5 签名，实时展示 9 个请求头与签名拼接原文
- 自动按网关口径剥离报文中的 `\r\n`（空格、缩进保留）
- 响应：状态码、耗时、体积、`requestId`、错误码条、JSON 高亮、大响应折叠、复制 / 保存
- 请求历史（最近 20 条，可回填报文）
- 生成 cURL、`Ctrl+Enter` 发送

> ⚠️ **真实环境**：填入完整且合法的报文后点击发送，就是真实下单 / 取号，会产生真实运单与费用。请先用示例 / 空报文验证流程。

### JSON 工具

格式化、压缩、校验 JSON，输出可复制或另存为文件；支持 `Ctrl+Enter`。

### 通用

- 浅色 / 深色 / 跟随系统主题，同步系统标题栏
- 命令面板 `Ctrl+K` 快速跳转
- 原生菜单（`Alt`）+ 应用内菜单
- 设置页查看数据位置、加密状态、清除本机数据
- 关于页显示版本、构建时间、commit、Electron / Chromium / Node 版本

## 下载与安装

当前交付版本：**v1.0.1**（安装包 / 便携版 / 安装包验收均已通过）。

构建产物在 `release/` 目录（该目录不提交到 Git，发布时上传到 GitHub Releases），文件名遵循：

```text
PersonalToolbox-Setup-<version>.exe        # NSIS 安装包
PersonalToolbox-<version>-Portable.exe     # 免安装便携版
```

例如当前版本 `v1.0.1`：

```text
PersonalToolbox-Setup-1.0.1.exe
PersonalToolbox-1.0.1-Portable.exe
```

安装说明：

1. 双击 `PersonalToolbox-Setup-<version>.exe`，按向导安装。默认安装到当前用户目录（`%LOCALAPPDATA%\Programs`），**不需要管理员权限**。
2. 或直接运行便携版（启动时会解压到临时目录，稍慢）。
3. 安装包未做代码签名，SmartScreen 可能提示「Windows 已保护你的电脑」；点击「更多信息 → 仍要运行」即可。若企业环境禁止未知发布者，需要自行签名。
4. 卸载：设置 → 应用 → 个人工具箱，或开始菜单中的卸载项。

## 版本规则

- 版本唯一来源：`package.json` 的 `version`（SemVer）
- 构建时写入 `src/build-info.json`（版本、commit、构建时间、发布通道）
- 安装包 / 便携版文件名包含版本号
- exe 文件属性、窗口标题、侧栏版本徽标、设置 / 关于页都显示同一版本
- 每次发版产出 `release/RELEASE-<version>.md` 与 `SHA256SUMS.txt`
- 不同版本不会互相覆盖：`PersonalToolbox-Setup-1.0.0.exe` 与 `PersonalToolbox-Setup-1.0.1.exe` 可以同时留在 `release/` 中

发版：

```bash
npm run release -- patch          # 1.0.0 → 1.0.1，跑测试 + 冒烟 + 构建 + 发布说明
npm run release -- minor          # 1.0.0 → 1.1.0
npm run release -- 2.0.0          # 指定版本
npm run release -- patch --skip-smoke
```

提交并打 tag 后推送到 GitHub，`.github/workflows/build.yml` 会按 tag 再构建一次并上传带版本的安装包。

## 开发

环境：Windows 10/11、Node.js 20+（开发使用 Node 25 / Electron 45）。

```bash
npm install
npm run dev          # 启动客户端
npm test             # 签名 / HTTP 转发 / 版本 / 接口目录 共 20 项单测
npm run smoke        # 真实 Electron 冒烟测试：28 项断言 + 截图，失败退出码非 0
npm run test:live    # 真实访问京东网关（假凭据，预期 400/503，不产生运单）
npm run dist         # 构建带版本的安装包与便携版
npm run verify:dist  # 静默安装 → 校验版本 → 启动 → 卸载
```

> 受限网络下 Electron 二进制可能无法从 GitHub 下载：
> `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ npm install`
> 构建安装器时如需镜像：
> `ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/ npm run dist`

### 测试说明

- `npm test`：MD5 已知向量 + Node crypto 对拍、签名串顺序、换行剥离、请求头、HTTP 转发（本地服务器：重定向 / gzip / 状态码 / 参数校验）、版本递增、接口目录
- `npm run smoke`：启动真实窗口，依次访问首页 / 命令面板 / 京东工具 / 凭据抽屉 / 模拟响应 / 请求历史 / JSON 工具 / 设置 / 关于 / 深色主题，断言 DOM 并生成 `docs/screenshots/*.png`；失败退出码非 0
- `npm run test:live`：只使用假凭据与空报文，网关返回 400/503 即视为连通；**不要**在自动化里填真实凭据

完整验收记录见 [docs/TEST-REPORT.md](docs/TEST-REPORT.md)。

## 项目结构

```text
.
├─ electron-builder.yml        # 打包 / NSIS / 版本化文件名
├─ CHANGELOG.md                # 版本变更记录
├─ build/icon.svg|png|ico      # 应用图标
├─ scripts/
│  ├─ build-info.mjs           # 版本 + commit + 构建时间
│  ├─ release.mjs              # 一键发版
│  ├─ verify-dist.ps1          # 安装包验收
│  └─ make-icon.mjs            # 由 SVG 生成 png/ico（需临时安装 sharp）
├─ src/main/                   # 主进程：窗口、协议、安全、IPC、HTTP
│  ├─ http-core.js             # 可单测的 HTTP 转发核心
│  └─ ipc/{http,store,app}.js
├─ src/preload/index.cjs       # contextBridge 白名单 API
├─ src/renderer/
│  ├─ app.js                   # 启动、路由、主题、侧栏
│  ├─ core/                    # 注册表 / 路由 / 状态 / DOM / JSON / 图标
│  ├─ components/              # 侧栏、顶栏、命令面板
│  ├─ styles/                  # 设计令牌 + 布局 + 组件 + 工具样式
│  ├─ tools/                   # 每个工具一个目录 + manifest
│  │  ├─ home/  jos-tester/  json-tool/  settings/  about/
│  └─ dev/smoke.js             # 仅 ?smoke=1 加载
└─ tests/                      # node:test 单测 + live 连通性脚本
```

## 新增一个工具

三步：

1. 新建 `src/renderer/tools/my-tool/index.js`，导出一个 manifest（`id/title/group/icon/mount`）。
2. 在 `src/renderer/tools/index.js` 里 import 并加入 `TOOLS` 数组。
3. （可选）在 `src/main/menu.js` 加原生菜单项；在 `src/renderer/index.html` 加样式文件。

详细模板与约定见 [docs/ADD_A_TOOL.md](docs/ADD_A_TOOL.md)，整体设计见 [docs/DESIGN.md](docs/DESIGN.md)。

## 数据与安全

- 所有数据保存在 `%APPDATA%\PersonalToolbox\`：
  - `settings.json`：主题、草稿、请求历史；AppSecret 使用 Windows DPAPI（Electron `safeStorage`）加密
  - `window-state.json`：窗口位置与大小
  - `logs/main.log`：运行日志（不含凭据）
- AppSecret 只在本地参与签名，不会出现在任何请求头或日志中
- 渲染进程启用 `contextIsolation` + `sandbox`，无 Node 权限；所有系统能力走白名单 IPC
- 严格 CSP，禁止页面导航 / 新窗口 / 权限申请
- 无遥测、无统计上报；仅在点击「发送」时访问接口域名（`api-cn.jd.com` / `api-cn-pre.jd.com`）
- 构建产物未做代码签名

## 提交到 GitHub

仓库已在本地初始化并提交。创建远程仓库后：

```bash
git remote add origin https://github.com/<你的账号>/personal-toolbox.git
git push -u origin main

# 发版（可选）
npm run release -- patch
git add -A
git commit -m "release: v1.0.1"
git tag -a v1.0.1 -m "个人工具箱 v1.0.1"
git push origin main --tags
```

推送 tag 后 Actions 会构建并上传 `PersonalToolbox-Setup-<version>.exe` 等产物，可直接创建 GitHub Release。

## 技术栈

Electron 45 · 原生 ES Modules · 自研轻量组件 · electron-builder（NSIS / Portable）· Node `node:test` · GitHub Actions。无前端框架、无打包器，改完代码重启即可生效。

## License

[MIT](LICENSE) © 2026 YYYYX
