# 京东物流云平台开发方案

## 目标与范围

在“接口调试”下、京东 SP-API 平台之后新增独立的“京东物流云平台”。复用现有冰川蓝、玻璃材质、请求页签、跨工具缓存、只读请求历史、报文格式化/展开/还原和请求详情能力。新增平台独立存储草稿、授权与请求历史，不迁移或清空 SP-API 数据。

用户已确认 LOP-DN 以官方文档为准，并授权后续常规实现选择自主完成，无需等待回复。

## 接口与环境

均使用 POST，正式基础地址 `https://api.jdl.com`，预发基础地址 `https://uat-api.jdl.com`，新页面默认预发。

| 接口 | API 名称 | 路径 | LOP-DN |
| --- | --- | --- | --- |
| 下单接口 | commonCreateOrderV1 | /ecap/v1/orders/create | ECAP |
| 获取打印数据 | pullData | /PullDataService/pullData | jdcloudprint |
| 获取打印模板列表 | getTemplates | /cloud/print/getTemplates | jdcloudprint |

依据：[下单](https://open.jdl.com/#/open-business-document/api-doc/267/841)、[打印数据](https://open.jdl.com/#/open-business-document/api-doc/157/191)、[模板](https://open.jdl.com/#/open-business-document/api-doc/157/1903)。文档为动态页面，使用网站公开的文档数据接口核实了 gateway URL 与 apiLopDN。

## 参数与报文

请求参数区依次显示 LOP-DN、access_token、app_key、method、param_json、timestamp、v、algorithm、sign、secret。用户主要填写 access_token、app_key、secret 和业务请求报文。secret 紧跟 sign，忽略传参且禁止发送；method、param_json 是签名用虚拟参数，分别关联实际 URL 路径和请求体，不重复放进 URL。sign 自动生成，旧值不能用于下一次发送。

timestamp 使用已有 standardTimestamp 控件，固定北京时间 yyyy-MM-dd HH:mm:ss，可切换自动/手动；发送前自动模式再次刷新。v 默认 2.0；LOP-DN 跟随接口切换。

业务报文为 JSON 数组，使用 UTF-8 发送。签名所用 param_json 必须与实际发送的 body 完全一致，不在签名之后另行格式化或压缩。缺授权、无效日期、非数组 JSON、重复保留参数、非法请求头、未知算法在发送前拦截。

## 签名

依据[非 SDK 调用文档](https://open.jdl.com/#/devSupport/53211)：签名串为 secret + access_token键值 + app_key键值 + method键值 + param_json键值 + timestamp键值 + v键值 + secret。LOP-DN、algorithm、sign 本身不加入该固定签名串。

默认 UI 选择 MD5（协议值 md5-salt），UTF-8 输入，小写十六进制输出。其他官方支持算法可由独立适配器处理，HMAC 使用 Base64，URL 参数统一通过 URLSearchParams 正确编码。主进程生成最终签名及不可变请求快照，前端不得独立拼出另一份实际请求。

实际运行时核验后，本期开放 MD5 与四种 HMAC；Electron 自带的密码库不支持 SM3，因此不开放 sm3-salt。系统 Node 与 Electron 的算法能力不同，验收同时运行两者的签名向量测试。

## 代码与数据设计

- 新建 src/platforms/jd-logistics-cloud/：目录配置、参数适配、校验和主进程签名。
- 新建工具 manifest，顺序紧跟 SP-API；公共请求工作区通过 context 注入平台适配器。
- 扩展公共参数面板，使系统参数也可放在 query 区，支持自动时间戳、授权保存、忽略发送和关联报文；保持 SP 默认行为。
- 新平台使用独立的加密数据文件及运行期会话，页签间仅共享已保存授权历史/请求历史；正在编辑的凭据与请求独立。
- 新存储使用 safeStorage、串行原子写入、数量/体积限制；加密失败禁止明文回退。全局清除数据须覆盖新平台。
- 详情显示实际 URL、Query、请求头、原始 body、签名算法与要素、响应和 cURL。历史查看不回填表单。

## 风险与兼容性

重点风险是将旧 SP 的请求头凭据模型直接套入 Query、错误地发送 secret、method/param_json 与请求不一致、MD5 大小写沿用 SP、标准时间戳受系统时区影响，以及不同平台间数据串用。

以平台适配和独立存储解决差异；SP 的原签名代码、原接口目录、迁移标记保持不变。通用界面改动通过旧接口冻结向量和完整 UI 回归验证。

## 验收与交付

1. 单元测试：三接口/双环境配置、北京时间、MD5/HMAC、报文原样一致、secret 不发送、参数冲突、非法输入、存储隔离与写入失败回滚。
2. 本地 HTTP 验证实际 URL、请求体、请求头和快照一致；不调用真实京东下单。
3. 三轮独立 Electron 内测：全部旧接口、多请求页签、跨平台/JSON/XML缓存、授权和只读历史、动态参数、搜索与展开、浅色/深色/最小窗口、新平台发送与错误场景。
4. 保存实际截图、机器可读结果和报告，更新 README 与根目录 HANDOVER。
5. 全部通过后仅通过命令行正常关闭并重启客户端，确认窗口响应。当前任务不自动提交 GitHub、不构建发布包、不改版本号。

工作量为中等偏大：新增平台协议适配，加上参数面板通用化、数据隔离和完整回归。主要兼容风险集中在共享面板，必须保留完整旧功能验收，不能只测试新平台。
