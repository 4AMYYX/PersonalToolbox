# 验收与测试报告

> 版本：v1.0.1　验收时间：2026-12-08　环境：Windows 10.0.26300 x64 / Node 25.2.1 / Electron 45.6.1 / Chromium 156.0.8078.129

## 1. 自动化测试

### 单元测试（`npm test`）

20 / 20 通过：

| 模块 | 覆盖 |
| --- | --- |
| `signing.js` | MD5 7 组已知向量、Node `crypto` 对拍（中文/emoji/1 万字符）、签名串顺序、空 body、GET 无 body、报文去换行（合法/非法 JSON）、请求头 9 项与顺序 |
| `http-core.js` | POST/GET、header 过滤、Content-Length 重算、302 方法降级、307 保留 body、gzip 解压、503 业务错误、非法 URL/方法、8 MB 限制 |
| `version.mjs` | SemVer 解析、patch/minor/major 递增、指定版本、非法版本、版本比较 |
| `apis.js` | 接口 id 唯一、示例报文为合法 JSON、域名配置、未知接口回退 |

### UI 冒烟测试（`npm run smoke`）

28 / 28 通过（真实 Electron 窗口）：

- 版本注入、工具注册表、侧栏菜单、首页路由与卡片
- 京东工具：接口目录、示例报文、元信息、地址预览
- 凭据抽屉：打开/关闭、9 个请求头、32 位大写 MD5、Esc 关闭
- 模拟响应：400 状态、错误码条、JSON 高亮
- 命令面板：Ctrl+K 打开、关键词过滤
- 请求历史：列表渲染、Esc 关闭
- 首页最近请求
- JSON 工具：格式化输出、高亮
- 设置：三个主题选项
- 关于：版本展示
- 运行时错误：0

截图输出：`docs/screenshots/`（11 张）。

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
