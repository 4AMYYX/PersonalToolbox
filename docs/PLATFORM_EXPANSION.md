# 八个平台扩展说明

## 已确认范围

按用户提供的 ExpressApi.java、expressTemplate.vue 及其 ExpressUtils.js 调用规则接入 8 个平台、21 个业务接口。Token 手动填写，不增加授权码换 Token、续期或回调服务。京东既有接口保留，不增加华为、快手、唯品会或其他未列出的平台。

每个平台都有独立目录 `src/platforms/<平台ID>/`，包含 config.json、renderer/manifest.js、main/signer.js。签名规则写在自己的 signer.js；common 目录只处理参数校验、HTTP 序列化、通用界面和加密存储适配，不混合各平台的签名公式。

## 接口目录

| 平台 / ID | 接口 | 路径或业务方法 |
| --- | --- | --- |
| 抖音 / douyin | 获取自定义区域模板 | /logistics/getCustomTemplateList |
| 抖音 | 获取标准模板 | /logistics/templateList |
| 抖音 | 发货地址 | /logistics/listShopNetsite |
| 拼多多 / pinduoduo | 发货地址 | pdd.waybill.search |
| 拼多多 | 自定义模板 | pdd.cloudprint.customares.get |
| 拼多多 | 标准模板 | pdd.cloudprint.stdtemplates.get |
| 菜鸟 / cainiao | 获取模板 | cainiao.cloudprint.stdtemplates.get |
| 菜鸟 | 发货地址 | cainiao.waybill.ii.search |
| 美团 / meituan | 自定义模板 | /api/v1/gw/logistics/label/printTemplate/list |
| 美团 | 查询电子面单模板 | /api/v1/gw/health/logistics/open/queryLabelTemplateList |
| 美团 | 查询电子面单账号列表 | /api/v1/gw/health/logistics/open/queryLabelAccountList |
| 美团 | 查询快递公司及产品 | /api/v1/gw/health/logistics/open/queryLogisticsCompany |
| 小红书 / xiaohongshu | 查询电子面单模板列表 | express.queryEbillTemplates |
| 小红书 | 查询电子面单订购关系 | express.queryEbillSubscribes |
| 微信 / weixin | 获取面单模板信息 | /channels/ec/logistics/ewaybill/biz/template/get |
| 微信 | 查询开通的网点账号信息 | /channels/ec/logistics/ewaybill/biz/account/get |
| 爱库存 / aikucun | 查询标准模板信息 | mengxiang.logistics.lews.templateList |
| 爱库存 | 查询商家服务申请信息 | mengxiang.logistics.lews.waybillServiceApply |
| 爱库存 | 查询自定义模板信息 | mengxiang.logistics.lews.customTemplateList |
| 有赞 / youzan | 电子面单打印模板查询 | /api/youzan.logistics.waybill.get.template/1.0.0 |
| 有赞 | 查询商家和物流商的订购关系 | /api/youzan.logistics.waybill.query.netsite/1.0.0 |

上述接口默认 POST。地址及大小写采用参考项目；没有为只提供正式网关的平台猜测或虚构测试地址。正式发送保留确认提示。

## 传参与签名差异

| 平台 | 传输 | 签名 | 时间戳 | 手动授权字段 |
| --- | --- | --- | --- | --- |
| 抖音 | URL 编码表单，param_json 为排序后的业务 JSON | 固定五个要素排序、首尾 Secret，MD5 小写 | 北京时间标准格式 | access_token、app_key、secret |
| 拼多多 | Query 公共/业务参数及原始 JSON body | 非空参数排序、首尾 Secret，MD5 大写 | 10 位秒级 | access_token、client_id、secret |
| 菜鸟 | Query 参数及原始 JSON body | 参数排序、首尾 Secret，MD5 大写 | 北京时间标准格式 | app_key、session、secret |
| 美团 | URL 编码表单 | 完整接口地址 + ? + 排序键值串 + Secret，MD5 小写 | 10 位秒级 | app_id、secret |
| 小红书 | 公共字段合入业务 JSON | method、appId、timestamp、version 按协议拼接并追加 Secret，MD5 小写 | 10 位秒级 | appId、accessToken、appSecret |
| 微信 | Token 在 Query、业务 JSON 原样发送 | 无额外本地哈希 | 无 | access_token |
| 爱库存 | 公共参数在 Query、原始 JSON body | 参数连同 body、appsecret、每次新 nonce 排序拼接，SHA-1 小写 | 10 位秒级 | appid、accessToken、appsecret |
| 有赞 | Token 在 Query、业务 JSON 原样发送 | 无额外本地哈希 | 无 | access_token |

爱库存的原协议会发送 appsecret，界面按协议显示其实际传参状态。其他有 Secret 的平台默认仅本地签名。参考项目中的硬编码应用信息和服务器环境配置没有带入新工具，凭据默认留空。

抖音 JSON 在排序压缩后同时用于签名与实际表单 param_json，避免显示值与发送值不一致。拼多多的空参数过滤、菜鸟的标准时间格式、美团含完整地址的签名、小红书的 JSON 合并和微信/有赞仅 Token 授权分别处理。

## 界面、数据及兼容性

所有平台位于“接口调试”中，顺序为原 SP-API、京东物流云、上述八个平台。复用多请求页签、跨工具缓存、请求与响应展开还原、只读历史和 75% 宽详情。详情可展示 Query、表单参数、实际编码报文和签名要素。

每个平台独立保存 `userData/platforms/<id>.bin` 和 `<id>-history/*.bin`，均使用 safeStorage 加密。授权字段按平台实际所需保存，微信和有赞只需 Token，美团只需两项。历史数量及体积限制、原子写入和失败回滚沿用既有实现。全局清除包含所有已注册平台。

侧栏序号连续生成；1–9 使用 Ctrl+数字，10–18 使用 Ctrl+Shift+数字。原生菜单、设置说明与侧栏一致，避免 Ctrl+10 等无效组合。

全局通知改为实色底、白字：错误深红、成功深绿、警告棕黄、普通提示深蓝，浅色和深色均检查对比度。

## 测试与使用边界

新增独立 Python 固定向量及本地 HTTP 实发检查，覆盖全部 21 个接口。新增按平台授权数量、加密回读、历史隔离、去重删除和全局清除的 IPC 检查。Electron 专项覆盖 8 个页面、正式确认、实际报文、历史只读、页签及跨工具缓存和通知颜色。

真实业务网关没有用于自动测试；请使用自己的有效 Token 和应用授权完成业务联调。实现以本次提供的参考代码协议为依据，部分官方文档为动态页面或访问受限；未把本地模拟通过等同于真实平台业务成功。

最终结果、截图和重启证据见[平台扩展交付报告](reports/platform-expansion/REPORT.md)。
