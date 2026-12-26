# PersonalToolbox · 个人工具箱

一个面向 Windows 的本地桌面工具箱。当前内置 **京东 SP-API 通用请求调试台**、**JSON 格式化** 和 **XML 格式化**，并采用模块化结构，便于继续扩展工具和平台。

## 功能一览

- **京东 SP-API 调试**：可配置接口、环境、请求头、Query、请求报文和签名。
- **请求详情与搜索**：查看最近一次发送快照；主界面和详情面板均支持 `Ctrl+F`。
- **JSON 格式化**：即时格式化和校验、多报文编辑、结构折叠；可右键字段名复制字段值或层级路径。
- **XML 格式化**：即时格式化和校验、多报文编辑、复制与保存格式化结果。
- **本地优先**：授权信息加密后保存在本机；自定义请求头和 Query 仅在当前运行期间保留。
- **桌面体验**：命令面板 `Ctrl+K`、浅色/深色主题、请求历史、重启客户端按钮。

## 界面预览

![京东 SP-API 请求调试（冒烟测试示例数据）](docs/screenshots/jos-tester-default.png)

![请求详情与搜索（冒烟测试示例数据）](docs/screenshots/jos-request-details-search.png)

![JSON 工具](docs/screenshots/json-tool.png)

![XML 格式化](docs/screenshots/xml-tool.png)

<details>
<summary>更多截图</summary>

![首页](docs/screenshots/home.png)

![响应报文与结构折叠](docs/screenshots/jos-response-expanded.png)

![请求历史](docs/screenshots/jos-history.png)

![设置](docs/screenshots/settings.png)

![命令面板](docs/screenshots/palette.png)

![深色主题](docs/screenshots/jos-tester-dark.png)

</details>

## 京东 SP-API 调试台

### 内置接口

| 接口名称 | 英文标识 | 默认方法 |
| --- | --- | --- |
| 获取运单号 | `postWaybill` | POST |
| 获取运单打印数据 | `batchPostWaybillPrintData` | POST |
| 获取签约网点信息 | `listContractCarrierOutlets` | GET |
| 获取全量承运商 | `listCarriers` | GET |
| 获取打印模板列表 | `listPrintTemplates` | GET |

接口选项会同时显示中文名和英文标识。选择接口后，“API 链接”会打开对应的京东官方文档。接口目录、环境地址、请求方法、后缀、示例报文和接口说明由地址配置驱动。

### 请求与签名

- 默认使用预发环境；接口和请求后缀初始为空。已登记环境之外的地址不能发送。
- 方法、后缀和请求报文可按接口调整；需要时可以恢复接口配置默认值。
- 请求头和 Query 以参数表编辑。Query 会拼入请求地址，并按京东签名规则参与签名；忽略传参的行不会发送或签名。
- 京东系统请求头和默认 Query 由平台参数配置生成；`Content-Type` 可单独选择。
- 时间戳、MD5 签名和验签流程由京东平台模块处理。`X-JOS-App-Secret` 默认忽略传参，但仍用于签名；取消忽略后会作为请求头发送。
- 请求详情记录最近一次发送的实际地址、请求头、Query、签名过程、cURL 和压缩报文。该快照只保留在当前运行内存。
- 请求报文和响应报文支持 JSON/XML 格式化、压缩；JSON 结构可展开或手动折叠。显示折叠状态不会改动原报文，复制内容遵循当前格式化/压缩显示模式。
- 请求历史最多保留 20 条；历史记录不保存 URL 查询参数，恢复时也不会回填 Query。

> **正式环境提示：** 正式接口请求可能产生真实业务影响，例如创建运单或产生费用。发送前请核对环境、地址和报文。

## 本地运行

环境要求：Windows 10/11、Node.js 20 或更高版本。

```powershell
git clone https://github.com/4AMYYX/PersonalToolbox.git
cd PersonalToolbox
npm install
npm run dev
```

常用命令：

```powershell
npm test             # Node.js 单元测试
npm run smoke        # Electron 界面冒烟检查并生成截图
npm run test:live    # 使用测试数据访问京东网关
npm run dist         # 构建 Windows 安装包和便携版
npm run verify:dist  # 安装、启动和卸载验收
```

`npm run test:live` 会连接真实京东网关。不要在自动化或测试流程中使用正式凭据或可能产生真实业务的请求报文。

测试范围和最近一次验收记录见[测试报告](docs/TEST-REPORT.md)。

## 项目结构

```text
src/
├─ main/                   # Electron 主进程、IPC、HTTP 传输和安全边界
│  ├─ signers/             # 按平台注册的签名器入口
│  └─ ipc/                 # 应用、请求和本机数据处理
├─ platforms/              # 平台隔离目录
│  └─ jd-sp-api/
│     ├─ address-config.json
│     ├─ main/              # 京东主进程逻辑
│     └─ renderer/          # 京东接口、参数、校验和签名逻辑
├─ preload/                 # 渲染进程可用的白名单 API
├─ renderer/                # 页面、通用组件、样式和工具
└─ shared/                  # 主进程与渲染进程共用模块
tests/                      # Node.js 自动化测试
docs/                       # 设计、验收报告、扩展指南和截图
```

京东地址配置和参数配置可在 **设置 → 本地数据** 中查看、编辑并保存；配置校验通过后立即生效。新增平台时，将平台规则放入独立目录，并通过平台注册入口接入公共请求流程。

新增普通工具的步骤和代码约定见[新增工具指南](docs/ADD_A_TOOL.md)；平台边界与请求流程见[技术设计](docs/DESIGN.md)。

## 本机数据与安全

应用数据位于 `%APPDATA%\PersonalToolbox\`，主要包括：

- `settings.json`：主题和应用设置、地址/参数配置、接口方法/后缀/报文草稿、请求历史及授权数据。
- `window-state.json`：窗口位置和大小。
- `logs/main.log`：应用运行日志。

授权凭据和授权历史使用 Electron `safeStorage` 加密后保存。自定义请求头和 Query 草稿不会写入本机文件；请求历史会移除 URL Query，但会保存请求报文及请求结果。设置页可以清除本机数据。

首次加载新版地址配置时会进行一次数据迁移：清理旧请求历史、接口草稿、授权历史和已保存凭据；迁移标记会阻止后续启动重复清理。其他设置保留。

`X-JOS-App-Secret` 默认不作为请求头发送，但可在参数表中取消忽略。请求详情显示实际发送快照且不遮罩敏感值；分享截图、cURL 或请求详情前请检查其中是否包含凭据。

渲染进程启用 `contextIsolation` 和 sandbox，通过白名单 IPC 调用系统能力；应用限制页面导航、外部窗口和权限申请。应用不发送遥测数据，仅在用户发起请求时连接目标网关。

## 版本与构建

版本号以 `package.json` 为准。当前项目版本为 **v1.0.3**；构建产物默认写入 `release/`，该目录不纳入 Git。

```powershell
npm run release -- patch          # 升级补丁版本并构建
npm run release -- minor          # 升级次版本
npm run release -- 2.0.0          # 指定版本
```

构建包含 Windows NSIS 安装包和便携版。安装包尚未进行代码签名，Windows SmartScreen 可能显示未知发布者提示。

## GitHub

仓库：[4AMYYX/PersonalToolbox](https://github.com/4AMYYX/PersonalToolbox)。主界面“关于”旁的 GitHub 图标也会打开此仓库。

## 技术栈与许可证

Electron 45、原生 ES Modules、Node.js `node:test`、electron-builder。界面不依赖前端框架或打包器。

项目采用 [MIT License](LICENSE)，版权归 YYYYX 所有（2026）。
