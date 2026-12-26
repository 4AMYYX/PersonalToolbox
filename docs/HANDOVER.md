# PersonalToolbox 项目交接文档

## 1. 项目现状

PersonalToolbox 是 Windows 桌面工具箱，使用 Electron 45、原生 ES Modules 和 electron-builder。当前内置京东 SP-API 请求调试台、JSON 工具、首页、设置和关于页面。工具通过注册表接入菜单、路由和命令面板。

- 当前版本为 **1.0.2**，版本来源为 `package.json`。
- GitHub 仓库为 [4AMYYX/PersonalToolbox](https://github.com/4AMYYX/PersonalToolbox)。
- 版本提交为 `d1392fa`（`release: v1.0.2`）。本地 `main` 与 `origin/main` 在交接时一致。
- Windows x64 安装包和便携版已在本机 `release/` 生成。该目录由 Git 忽略，发布时需单独上传到 GitHub Releases。
- 1.0.2 打包时已核对 exe 版本和 SHA-256。此次打包跳过了单元测试和界面冒烟，最新完整测试结果需重新运行确认。

## 2. 本地启动

需要 Windows 10/11 x64、Node.js 20 或更高版本以及 npm。在仓库根目录执行以下命令。

```powershell
npm install
npm run dev
```

开发启动会生成 `src/build-info.json`，该文件由 Git 忽略。客户端支持从顶部按钮重启。默认启用单实例锁，启动新版本前可先退出已有客户端。

常用命令如下。

| 命令 | 用途 |
| --- | --- |
| `npm test` | 运行 Node.js 单元测试 |
| `npm run smoke` | 启动 Electron 检查界面并生成截图 |
| `npm run test:live` | 使用假凭据访问真实京东网关 |
| `npm run dist` | 按当前版本构建安装包和便携版 |
| `npm run verify:dist` | 静默安装、核对版本、启动并卸载 |

真实网关测试需要网络连接。正式凭据和真实下单报文可能产生业务影响，联调前核对环境和请求内容。

## 3. 代码入口与职责

| 位置 | 职责 |
| --- | --- |
| `src/main/` | Electron 生命周期、窗口、协议、安全、HTTP 传输和 IPC |
| `src/main/signers/` | 主进程签名器注册入口 |
| `src/preload/index.cjs` | 向渲染进程暴露白名单 API |
| `src/renderer/core/` | DOM、路由、状态、主题、弹窗、JSON 展示等公共能力 |
| `src/renderer/tools/` | 各工具页面及请求调试界面 |
| `src/platforms/jd-sp-api/` | 京东地址和参数配置、签名、校验及迁移逻辑 |
| `src/shared/` | 主进程和渲染进程共用的纯逻辑 |
| `tests/` | Node.js 测试和真实网关连通性脚本 |
| `scripts/` | 构建信息、发版和安装包验收脚本 |

渲染进程通过 preload 调用主进程。HTTP 传输和平台签名在主进程处理。平台适配器负责接口元数据、默认参数和平台规则。新增平台时，需同时接入渲染端平台注册表和主进程签名器。

## 4. 京东调试台

内置接口包括 `postWaybill`、`batchPostWaybillPrintData`、`listContractCarrierOutlets`、`listCarriers` 和 `listPrintTemplates`。默认使用预发环境，接口和后缀初始为空。选择接口后可调整方法、地址、请求头、Query 和报文。

- 地址配置位于 `src/platforms/jd-sp-api/address-config.json`，包含环境地址、接口标识、方法、后缀、示例和文档链接。
- 参数默认配置位于 `src/platforms/jd-sp-api/renderer/parameter-config.js`。用户可在设置的本地数据区域编辑并保存地址和参数 JSON 配置。
- 只有已登记环境的地址允许发送。时间戳根据配置生成，京东签名在发送时计算。`X-JOS-App-Secret` 默认忽略传参，仍参与签名。
- 请求详情展示最近一次发送的地址、请求头、Query、签名过程、cURL 和报文。详情支持搜索，快照仅保留在当前运行内存。
- JSON/XML 支持格式化与压缩。JSON 节点可手动折叠，复制内容遵循当前显示模式。
- 请求历史最多保留 20 条，保存时移除 URL Query。恢复历史不会回填 Query。

## 5. 本机数据与安全

数据目录通常为 `%APPDATA%\PersonalToolbox\`，主要文件为 `settings.json`、`window-state.json` 和 `logs/main.log`。设置包含界面偏好、地址和参数配置、接口草稿、请求历史及授权数据。授权凭据和授权历史通过 Electron `safeStorage` 加密保存。

自定义请求头和 Query 草稿只保留在运行内存。请求历史可包含请求报文，分享日志、截图、cURL 和请求详情前请检查敏感内容。请求详情按现有设计显示明文。

首次加载地址配置时，一次性清理旧请求历史、接口草稿、授权历史和已保存凭据。迁移版本标记保存在本机，后续启动不会重复清理。排查数据问题时先备份本机数据目录。

## 6. 构建与发布

仅构建当前版本时执行 `npm run dist`。升级版本并生成发布说明可执行 `npm run release -- 1.0.3`，脚本默认先执行单元测试和界面冒烟，再更新版本并构建。发版脚本支持跳过测试的参数，使用时需记录实际执行范围。

`release/` 中的主要产物如下。

- `PersonalToolbox-Setup-1.0.2.exe`，Windows 安装包
- `PersonalToolbox-1.0.2-Portable.exe`，便携版
- `RELEASE-1.0.2.md`，发布说明
- `SHA256SUMS.txt`，校验和

安装包尚未配置代码签名，Windows SmartScreen 可能显示未知发布者。`release/` 不纳入 Git。正式发布时根据需要创建版本标签和 GitHub Release，单独上传产物。

## 7. 维护与排查

- 请求失败时先检查环境、地址、请求详情中的实际参数、时间戳与签名。京东可能返回 HTTP 成功状态及业务错误码。
- 配置保存失败时检查 JSON 语法和页面校验提示。修改配置前可先导出或备份现有内容。
- 页面改动集中在对应工具目录和 `src/renderer/styles/tools/`。平台规则优先放在独立平台目录。
- 新工具接入步骤见 [ADD_A_TOOL.md](ADD_A_TOOL.md)，架构说明见 [DESIGN.md](DESIGN.md)，历史验收见 [TEST-REPORT.md](TEST-REPORT.md)。
- 当前限制包括 Windows x64 构建、无自动更新、主进程直连网络。企业代理和代码签名需要后续配置。

## 8. 交接检查

接手后建议先运行 `npm test` 和 `npm run smoke`，核对本机环境。需要验收安装包时运行 `npm run verify:dist`。涉及真实京东请求时使用预发环境和经授权的测试凭据，核对业务影响后再发送。
