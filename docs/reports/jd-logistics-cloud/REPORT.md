# 京东物流云平台交付报告

## 完成范围

新增独立的“京东物流云平台”，位于侧栏“接口调试”中、京东 SP-API 平台下方。三个接口均为 POST，默认预发，保留正式发送确认：

| 接口 | 路径 | LOP-DN |
| --- | --- | --- |
| 下单 commonCreateOrderV1 | /ecap/v1/orders/create | ECAP |
| 获取打印数据 pullData | /PullDataService/pullData | jdcloudprint |
| 获取打印模板列表 getTemplates | /cloud/print/getTemplates | jdcloudprint |

正式基础地址 `https://api.jdl.com`，预发 `https://uat-api.jdl.com`。LOP-DN 和环境来自用户提供的三个官方接口文档，用户已确认按查到的官方值配置。

请求参数区默认优先展示公共字段。用户填写 access_token、app_key、secret 和业务 JSON 数组报文；timestamp 自动生成北京时间标准格式，也可手动输入。secret 紧跟 sign，锁定忽略发送；method/param_json 自动关联实际路径和原始 body，不作为重复的 Query 发送。签名使用与实际发送完全一致的 UTF-8 文本，不在签名后另行压缩。

默认 MD5 对应 md5-salt、小写十六进制；四种 HMAC 输出 Base64。实际 Electron 内置密码库不支持 SM3，所以没有开放该选项，也没有引入额外依赖。系统 Node 和实际客户端运行时分别验证，避免仅系统测试通过却在客户端失败。

复用独立请求页签、跨工具页面缓存、只读请求历史、请求详情、报文格式化/压缩和整页展开还原。新平台的凭据、草稿及历史与 SP 独立，切换平台不覆盖当前页面。

## 平台边界和数据保护

物流云签名器独立位于 `src/platforms/jd-logistics-cloud/main/signer.js`，原 SP-API 签名代码未修改。公共签名入口仅新增平台注册，规则没有混合。界面通过平台上下文复用，系统参数支持位于 Query；SP 仍沿用请求头模式。

新平台配置/草稿/授权及历史索引在 `userData/platforms/jd-logistics-cloud.bin` 中加密保存，完整请求响应另存 `userData/platforms/jd-logistics-cloud-history/*.bin`。修改草稿不重写大响应文件。每个平台最近 20 条历史、100 组授权，单快照 128 MiB、总快照预算 256 MiB；原子串行写入、索引失败回滚、加密失败拒绝明文降级。全局清除覆盖新平台。

本轮仅使用局部补丁添加所需能力，未执行 reset/clean、批量格式化、全量提交或推送。工作区原有的多页签、玻璃、冰川蓝改动及无关未跟踪文件均保留。最终测试前后比对源码摘要，结果见本目录的验证汇总。

## 内测中修复的问题

- Query/算法修改后立即发送可能被旧地址覆盖：请求参数变更时立即同步地址，不再仅等待 debounce。
- 授权弹窗原来直接使用全局 SP store：改为注入所属平台 store，删除和填入保持隔离。
- Electron 45 异步解密返回对象：兼容 result/shouldReEncrypt，避免历史回读失败。
- 新平台固定高度/独立滚动及 Content-Type 选择值：添加平台专属布局和有效默认选项。
- 发现系统 Node 与 Electron 的 SM3 能力不同：移除不支持的选项并增加拒绝测试。

## 验证方式

单元测试包含原有 30 组旧接口冻结向量、六个 SP 接口本地 HTTP 验证，以及新平台的独立签名向量、时间戳/参数/报文校验、独立存储、并发写入、失败回滚和文件隔离。

完整 Electron 内测包括旧工具、旧接口、动态参数、授权和只读历史、多页签并发、跨 SP/物流云/JSON/XML 缓存、搜索、展开还原、玻璃材质、浅色/深色与最小窗口，以及新平台三接口、正式取消、参数快速修改后立即发送和密钥不发送。

所有发送均使用独立临时用户数据目录、模拟响应或本地 HTTP 服务，**没有发送真实京东订单或使用真实凭据**。正常客户端的数据没有用于测试。

## 最终结果

| 检查 | 通过 / 总数 | 失败 |
| --- | --- | --- |
| 系统 Node 全部单元测试 | 194 / 194 | 0 |
| 历史与平台 IPC 补充测试 | 12 / 12 | 0 |
| Electron 内置 Node 平台专项 | 20 / 20 | 0 |
| 最终完整内测第一轮 | 462 / 462 | 0 |
| 最终完整内测第二轮 | 462 / 462 | 0 |
| 最终完整内测第三轮 | 462 / 462 | 0 |

三轮均无运行时错误，均在最后的算法兼容调整后重新执行。92 个源码文件语法检查通过，文档本地链接与 Git 差异检查通过，测试前后源码 SHA-256 摘要一致。原 SP 签名文件的 Git 差异为空。IPC 日志中的模拟写入失败是断言失败回滚能力的预期场景，并非未解决的失败。

测试通过后，已通过 CLI 正常关闭原客户端并启动新客户端，确认窗口标题为“个人工具箱 v1.0.3”、Responding=true。没有使用 Computer Use，没有强制终止其他应用。版本保持 1.0.3，未构建安装包，未自动提交 GitHub。

证据：[验证汇总](verification-summary.json)、[单元测试](unit-tests.txt)、[IPC 测试](ipc-tests.txt)、[客户端内置 Node 测试](electron-node-tests.txt)、[第一轮](smoke-round-1.json)、[第二轮](smoke-round-2.json)、[第三轮](smoke-round-3.json)、[源码摘要](verified-source-hashes.json)、[重启记录](client-restart.json)。

## 实际界面

以下截图使用冒烟演示数据，展示默认请求参数区、secret 位置及最小窗口布局。

![物流云浅色界面](glass-logistics-light.png)

![sign 后方的本地 secret 与 Content-Type](glass-logistics-light-parameters.png)

![物流云深色界面](glass-logistics-dark.png)

![最小窗口](glass-logistics-minimum.png)

开发方案：[JD_LOGISTICS_CLOUD_PLAN.md](../../JD_LOGISTICS_CLOUD_PLAN.md)。
