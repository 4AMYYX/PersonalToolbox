# 唯品会与快手完善报告

本轮在共享工作区已有的两平台基础代码上完善五个接口，并保留另一会话的文本对比、其他平台图标及界面修改。没有覆盖、回退或自动提交其他修改。

| 平台 | 接口 | 默认传输 |
| --- | --- | --- |
| 唯品会 | getPrintTemplate | POST 根路径 `/`，公共 Query + 原始 JSON body |
| 唯品会 | query_store_send_info | POST 根路径 `/`，公共 Query + 原始 JSON body |
| 快手 | open.express.custom.tempate.list.query | GET，业务 JSON 放 Query 的 param |
| 快手 | open.express.standard.template.list.get | GET，业务 JSON 放 Query 的 param |
| 快手 | open.express.subscribe.query | GET，业务 JSON 放 Query 的 param |

唯品会独立签名器仍采用 HMAC-MD5 大写，快手独立签名器仍采用 MD5 小写；Token 手动填写，secret 忽略外发。实现遵循用户提供的 ExpressApi、ExpressTemplateService 与 Vue 调用协议，官方动态文档仍需在平台实际授权条件下联调。

修复内容：

- 唯品会根路径被地址重新解析为空后缀，造成发送前多出错误的空后缀确认；现在已登记根路径接口保留 `/`，通用空后缀的原确认逻辑继续保留。
- 唯品会切换 GET / HEAD / TRACE 后，只签名实际发送的空 body，保留编辑器草稿；POST 等有 body 的方式保留原始文本，详情显示 body 签名要素。
- 快手 method 与实际路径绑定，订购关系使用正确的方法名；param 保留原始 JSON 字符串与特殊字符，校验非对象报文，拒绝不支持的 signMethod。
- 快手即使切换方法也不发送隐藏 body；有 body 能力的方法沿用表单 Content-Type。两平台过滤参考代理的 templateUrl / targetPlatform，不把这些字段外发或加入签名。
- 两平台加入本地品牌图标：唯品会玫红字标、快手橙色相机。图标来源及原始链接保存在各自 config.json 的 logoSource 中。

测试使用假凭据、独立临时用户目录、模拟响应和本地 HTTP；没有使用真实授权调用平台网关。测试通过表示工具协议和交互回归通过，不代表真实账号已获平台业务权限。

## 验收结果

| 检查 | 通过 | 失败 |
| --- | --- | --- |
| 全部单元测试 | 347 / 347 | 0 |
| IPC 补充检查 | 23 / 23 | 0 |
| Electron 内置 Node 专项 | 112 / 112 | 0 |
| 平台界面专项 | 265 / 265 | 0 |
| 完整界面回归第一轮 | 768 / 768 | 0 |
| 完整界面回归第二轮 | 768 / 768 | 0 |
| 完整界面回归第三轮 | 768 / 768 | 0 |

三轮完整回归均无运行时错误，覆盖既有 SP、物流云、其他平台、JSON / XML、文本对比及加解密工具。186 个源码文件语法检查通过；三轮测试前后 225 项源码及资源 SHA-256 摘要保持一致。没有改动其他会话的文本对比、加解密或其他平台图标实现。

新增 16 个独立 Python 固定向量，覆盖两平台各 8 种 HTTP 方法、中文与特殊字符、空参数、忽略字段、旧代理字段、过期 method、原始 body 与无 body 请求。每组也通过本地 HTTP 验证实际发送的字节、方法、Content-Type 和签名。真实平台是否接受调试时更改的方法，由相应 API 规则决定。

客户端专项验证五接口发送、正式环境确认、service / method 联动、根路径、param 原文、签名与详情、密钥不外发、加密历史、只读回看、空白页签关闭、页签及跨工具缓存、浅色和深色图标尺寸。IPC 日志中的模拟写入异常用于验证失败回滚，是预期测试场景。

测试通过后已通过命令行正常关闭原客户端并重新启动，窗口标题为“接口测试工具箱 v1.0.3”，Responding=true。没有使用 Computer Use，没有强制终止其他应用。版本仍为 1.0.3，没有构建安装包或自动提交 GitHub，交接文档未纳入提交。

证据：[验证汇总](verification-summary.json)、[单元测试](unit-tests.txt)、[IPC](ipc-tests.txt)、[客户端 Node 专项](electron-node-tests.txt)、[平台界面专项](platform-ui-smoke.json)、[完整第一轮](smoke-round-1.json)、[完整第二轮](smoke-round-2.json)、[完整第三轮](smoke-round-3.json)、[语法检查](syntax-check.json)、[源码摘要](verified-source-hashes.json)、[命令行重启](client-restart.json)。

## 界面截图

截图使用假凭据；品牌图标保存在平台自己的目录内，浅色与深色共用同一原图。

![唯品会浅色页面](glass-expanded-vipshop.png)

![快手浅色页面](glass-expanded-kuaishou.png)

深色截图：[唯品会](glass-vipshop-dark.png)、[快手](glass-kuaishou-dark.png)。图标来源：[唯品会官方 App Store 页面](https://apps.apple.com/cn/app/id417200582)、[快手电商开放平台图标](https://p2-ec.eckwai.com/kos/nlav12333/web-assets/kwaishop-open-platform-portal-homepage-pc/favicon.ico)。
