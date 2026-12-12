# 验收与测试报告

> 版本：v1.0.1　验收时间：2026-12-12　环境：Windows x64 / Node 25.2.1 / Electron 45.6.1

## 0. SP-API 平台改造回归状态

本次地址配置与平台目录改造的回归检查范围包括：

- 预发环境为默认环境
- 接口下拉框存在“请选择接口”空状态，且不会默认选中获取运单号
- 请求后缀初始为空，空后缀只预览网关根地址
- 5 个必需 SP-API 接口均在目录中，同时允许目录继续扩展
- 页面按通用 SP-API 请求调试台描述，不绑定单一运单接口
- 地址配置 JSON 驱动环境、接口、请求方法、后缀、示例报文和文档链接
- 未登记的 HTTPS host 可以编辑，但发送会被拦截
- 京东签名与请求校验留在独立平台模块，通用 HTTP 传输不依赖京东
- `app://` 只映射渲染、平台和共享代码目录，并拒绝跨目录路径穿越

真实网关请求和安装包构建未在本次验收中执行。

## 1. 自动化测试

### 单元测试（`npm test`）

本次执行：**91 / 91 通过**。

| 模块 | 覆盖 |
| --- | --- |
| 地址配置 / 升级迁移 | JSON 结构、接口元数据、环境匹配、未知 host、HTTPS 校验、一次性清理范围与重复启动保护 |
| 应用资源协议 | renderer/platforms/shared 路由解析、路径穿越拒绝、解码错误拒绝 |
| JD 平台 / 请求构建 | 签名向量、ASCII 排序、Query 参与签名、忽略参数、时间戳、请求快照与 cURL |
| HTTP 核心 | GET/POST、头过滤、302/307、gzip、状态码、请求校验与错误处理 |
| JSON 折叠 / 参数配置 | 深层和宽数组、原始数据不变、默认展开、手动折叠、接口默认参数 |
| 本机状态 | Query 与敏感草稿清理、授权去重、状态迁移 |

### UI 冒烟测试（`npm run smoke`）

本次真实 Electron 冒烟：**117 / 117 通过**，运行时错误为 0。

- 地址配置读取与 5 个接口目录、预发/正式地址、空接口和空后缀
- 请求地址卡片统一收纳接口行与实际地址行；卡片固定，参数和报文区域独立滚动
- 参数表标题加粗，参数名与参数值采用 Cascadia Code 字体栈
- 地址栏不再提供 cURL 按钮；请求详情中的 cURL 复用实际发送快照并可复制
- 请求头 / Query 编辑、草稿策略、请求地址 Query 导入与重复校验
- 授权历史、请求详情、搜索、cURL、发送快照
- JSON / XML 格式化与压缩、响应结构展开/折叠、复制内容一致性
- JSON 工具、设置、关于、命令面板、历史与最近请求
- 运行时错误：0（有一条抽屉关闭时的 Chromium `aria-hidden` 警告）

截图输出：`docs/screenshots/`（16 张）。

### 首次升级迁移

实际 Electron 启动时，`addressConfigMigrationVersion` 已写为 `1`；请求历史、接口草稿、授权历史和当前已保存凭据均已清理。其余设置未被迁移重置。后续启动会检查版本标记，不会再次清理。

### 真实网关连通性（`npm run test:live`）

使用假凭据 + 空报文请求 `https://api-cn.jd.com/rest/sp-order/v0/waybills`：

```text
HTTP 400
{"success":false,"errorList":[{"code":"99904000007","message":"请求参数缺失或无效",
 "details":"请求参数AppKey不存在..."}]}
```

网关可达，且严格校验 AppKey / 签名 / 参数；假凭据不会产生运单。

## 2. 安装包验收

`npm run verify:dist`（静默安装 → 版本校验 → 启动 → 卸载）：

```text
== PersonalToolbox installer acceptance v1.0.1 ==
[1/5] Silent install...
[2/5] Check exe version info...
  ProductVersion = 1.0.1.0
  FileVersion    = 1.0.1
  ProductName    = PersonalToolbox
[3/5] Launch app...
  Window title: 个人工具箱 v1.0.1
[4/5] Uninstall...
[5/5] Cleanup...
PASS: install / version / launch / uninstall all OK.
```

- 便携版 `PersonalToolbox-1.0.1-Portable.exe` 启动验证通过，窗口标题 `个人工具箱 v1.0.1`。
- 安装包与 exe 图标为自定义「工」图标，文件属性包含中文描述与版本。
- 历史版本 `v1.0.0` 的安装包 / 便携版同样保留在 `release/`，文件名与版本属性独立，验证了版本区分。

## 3. 交付产物

| 文件 | 大小 | SHA-256 |
| --- | ---: | --- |
| `PersonalToolbox-Setup-1.0.1.exe` | 116.1 MB | `4fb877ee95fa5b84dd5feb62d32ec97b492a914f0ba2c8b841540e74fdae38dc` |
| `PersonalToolbox-1.0.1-Portable.exe` | 105.7 MB | `8fb06d686a345ce686019305b3a13acfd748879142a78ea40a2628047c002331` |
| `PersonalToolbox-Setup-1.0.0.exe` | 116.1 MB | 历史版本，保留用于版本区分 |
| `PersonalToolbox-1.0.0-Portable.exe` | 105.7 MB | 历史版本，保留用于版本区分 |

校验和文件：`release/SHA256SUMS.txt`（已复核一致）。
发布说明：`release/RELEASE-1.0.1.md`。

## 4. 已知限制

1. 安装包未做代码签名：SmartScreen 会提示「未知发布者」，需手动「仍要运行」；企业内分发建议购买代码签名证书。
2. 未实现自动更新：更新方式是下载新版本安装包覆盖安装，数据保留在 `%APPDATA%\PersonalToolbox`。
3. 仅构建 Windows x64 目标；未提供 Windows ARM64 / macOS / Linux 包。
4. 主进程使用 Node `https` 直连，不读取系统 PAC/HTTP 代理；需要代理的办公网络需后续增加代理配置。
5. 真实签名联调需要有效的京东 AppKey / AppSecret；自动化只能验证算法向量与网关拒绝路径，避免产生真实运单。

## 5. 安全核对

- AppSecret 使用 Windows DPAPI（`safeStorage` 异步 API）加密，未写入日志 / 请求头 / cURL。
- 渲染进程 `contextIsolation + sandbox`，无 Node 权限；CSP 严格；禁止任意导航 / 新窗口 / 权限申请。
- `settings.json` 原子写入；HTTP 方法白名单、8 MB 请求体、64 MB 响应上限、60s 超时、5 次重定向。
- 无遥测；仅在点击发送时访问京东域名。
