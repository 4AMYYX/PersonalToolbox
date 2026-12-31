# PersonalToolbox · 接口测试工具箱

当前版本：**1.0.4**。

本版汇总菜单分级与折叠、品牌图标、环境管理、文本搜索与响应右键复制、CSV／RES 与加解密工具，以及新增的反编译、JAR 对比、JAR／WAR 更新工具。反编译代码区支持 Ctrl+F，搜索框内 ↑／↓ 或 Enter／Shift+Enter 切换匹配，Esc 关闭；JAR 代码对比通过显示留白对齐相同代码、突出差异，并同步水平和垂直滚动。目录可拖宽、右键复制点号路径，代码区可展开／还原。

一个面向 Windows 的本地桌面工具箱，客户端名称为“接口测试工具箱”。当前支持 **京东 SP-API**、**京东物流云**及抖音等十个平台的接口调试，同时提供 **JSON / XML 格式化**、**文本对比**和加解密工具，采用模块化结构，便于继续扩展。

## 功能一览

- **京东 SP-API 调试**：可配置接口、环境、请求头、Query、请求报文和签名。
- **京东物流云平台**：独立的物流下单、打印数据和打印模板调试；公共参数默认位于请求参数区，使用北京时间标准时间戳，默认 MD5，平台凭据及历史独立保存。
- **更多平台接口调试**：抖音、拼多多、菜鸟、美团、唯品会、快手、小红书、微信、爱库存、有赞，共 26 个模板及网点业务接口；各平台目录、签名、授权与历史独立。Token 手动填写，完整目录与传参说明见[平台扩展说明](docs/PLATFORM_EXPANSION.md)。
- **多个请求页签**：支持“请求 1、请求 2…”独立调试；参数、凭据、请求体、响应、折叠状态、滚动位置和光标各自保留。切换到 JSON/XML 再返回也保留原页面；后台请求完成后只更新所属页签。
- **请求详情与搜索**：查看最近一次发送快照或只读历史快照；详情从右侧展开，占窗口宽度的 75%，主界面和详情面板均支持 `Ctrl+F`。
- **动态路径参数**：支持 `{waybillCode}` 等地址占位符，发送前弹框填写，实际值自动参与签名并记录在请求详情中。
- **报文展开**：请求报文和响应报文均可展开至整个内容区域，点击还原或按 `Esc` 返回；响应 JSON 树与 JSON 格式化工具使用一致的主题样式。
- **响应字段复制**：所有快递平台的 JSON 响应树均可右键“复制值”或“复制路径”，与 JSON 格式化工具共用菜单；普通及展开视图均支持对象、数组元素、空字符串、数字、布尔值和 null。
- **文本查找**：JSON 格式化、XML 格式化、文本对比均支持 `Ctrl+F`，提供匹配计数、只读高亮、Enter 下一项、Shift+Enter 上一项和 Esc 关闭。查找限当前工具及当前页签，支持展开视图；刷新匹配不改报文、不抢编辑焦点，保留中文组合输入与原有编辑快捷键。
- **JSON 格式化**：即时格式化和校验、多报文编辑、结构折叠；可右键字段名复制字段值或层级路径。
- **XML 格式化**：即时格式化和校验、多报文编辑、复制与保存格式化结果。
- **文本对比**：粘贴两段文本即自动对比，双栏展示新增、删除、修改与行内差异；支持上下处导航、同步滚动、仅看差异，以及忽略行尾空白、忽略大小写、忽略空行。可逐块或批量把一侧内容合并到另一侧，支持撤销重做、复制与导出。文本内容只保留在运行内存，不写入本机。
- **加解密工具**：支持常用摘要、Base64 / Hex 编解码、AES / SM4 / RSA / SM2 加解密及 RSA / SM2 签名验签，可组合多个处理步骤。
- **本地优先**：授权信息与完整请求历史加密后保存在本机；自定义请求头和 Query 的编辑草稿仅在当前运行期间保留。
- **桌面体验**：清透玻璃面板、水晶胶囊按钮与页签，支持冰川蓝浅色主题及深色主题；报文区保留清晰的稳定底色。提供命令面板 `Ctrl+K`、请求历史、重启客户端按钮。
- **可折叠导航**：每次启动默认显示 72px 图标侧栏，可通过顶部箭头展开；“接口测试工具”下依次显示“国内平台物流”“国内快递直连”“海外快递平台”，三个二级目录启动默认收起。国内平台物流保留现有平台，国内快递直连及海外目录暂为空，不新增接口。所有层级的目录均可独立折叠，平台和工具保持原有顺序；导航快捷键只分配给一级目录，具体工具及国内/海外目录不分配快捷键。截图与验收见[导航折叠报告](docs/reports/sidebar-navigation/REPORT.md)。
- **清晰提示**：通知使用与状态对应的实色背景和白字，提升浅色、深色及玻璃背景下的可读性。

## 界面预览

![当前默认图标侧栏与工作台](docs/reports/sidebar-navigation/startup.png)

![国内平台物流目录展开](docs/reports/sidebar-navigation/wide-directory-open.png)

以上为国内目录折叠功能的阶段截图，下面为独立工具示例；当前导航层级以“菜单与快捷键”说明为准，国内快递直连及海外目录暂为空。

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

## 菜单与快捷键

目录与具体工具明确分开：首页是独立的一级直达入口，不带折叠按钮和快捷键；接口测试工具、文本工具、加解密工具、环境管理是四个一级目录；国内平台物流、国内快递直连、海外快递平台是接口测试工具下的二级目录。JSON 格式化、XML 格式化、文本对比、各个平台和设置等是具体工具入口，点击直接打开，不提供折叠按钮。

所有层级的目录都可展开/折叠，父目录收起时保留下级的展开状态。启动时侧栏仍默认显示 72px 图标模式，一级目录默认展开，三个二级目录默认折叠；本次运行内保留各目录的开关状态，重启恢复默认。目录收起后不会重置当前工具、报文、页签、响应、滚动或光标，通过快速跳转打开隐藏工具也不会自动展开目录。

| 一级目录 | Windows 导航快捷键 | 行为 |
| --- | --- | --- |
| 接口测试工具 | Ctrl+1 | 展开/折叠接口测试工具 |
| 文本工具 | Ctrl+2 | 展开/折叠文本工具 |
| 加解密工具 | Ctrl+3 | 展开/折叠加解密工具 |
| 环境管理 | Ctrl+4 | 展开/折叠环境管理 |

上述快捷键只切换目录，不进入具体工具，也不改变侧栏整体的宽度。具体工具的旧数字导航组合、环境变量的 Ctrl+Alt+E 和设置的 Ctrl+, 已取消；界面中不再在具体工具旁显示导航序号或快捷键。Ctrl+F、Ctrl+K、复制粘贴、请求发送等操作快捷键保持原有逻辑。

- 首页：独立一级入口，直接打开，不提供折叠或快捷键。
- 接口测试工具 → 国内平台物流：京东 SP-API、京东物流云、抖音、拼多多、菜鸟、美团、唯品会、快手、小红书、微信、爱库存、有赞。
- 接口测试工具 → 国内快递直连：暂无快递公司，空目录，不新增平台或接口。
- 接口测试工具 → 海外快递平台：暂无平台。
- 文本工具：JSON 格式化、XML 格式化、文本对比。
- 加解密工具：加密、解密。
- 系统：环境变量；设置统一通过侧栏底部齿轮打开，目录中不再重复显示。

顶部箭头控制整个侧栏，各目录按钮控制各自的后代入口。图标模式下目录按钮仍可点击，悬停显示名称及一级目录快捷键；折叠的当前工具祖先目录会保留选中提示。原生“工具”菜单提供四个目录开关，并在“打开具体工具”下保留所有工具的鼠标入口。侧栏底部保留设置和版本信息入口；顶部保留主题、关于、GitHub 和重启操作。

导航使用明确的目录/工具节点与递归渲染，新增下级目录自动复用折叠能力，不会将具体实现当作目录。一级目录及其快捷键集中定义在 `src/shared/navigation.js`，新增一级目录可继续分配 Ctrl+5～9。

本轮目录行为、快捷键迁移及测试证据见[目录折叠与一级目录快捷键报告](docs/reports/sidebar-directories/REPORT.md)。

当前浅色主题使用一级目录深蓝 `#1E40AF`、下级目录青蓝 `#0369A1`、具体功能黑色 `#111111`；首页使用一级入口样式。深色主题对应使用浅蓝、浅青蓝和浅色功能文字，背景保持原有设置。目录层次与品牌图标的最新调整见[导航与品牌一致性报告](docs/reports/navigation-brand-hierarchy/REPORT.md)。

首页、快速跳转和侧栏具体功能入口共用同一套图标选择逻辑，12 个平台均使用同源品牌图片；侧栏和页面标题保留品牌标识；京东 SP-API 与京东物流云统一使用京东商城 JOY 图标，侧栏、页面标题、首页卡片和快速跳转入口保持一致。图片来自[京东官方 App 页面](https://apps.apple.com/cn/app/id414245413)，随代码本地保存，显示时无需联网。唯品会、快手的五个接口及图标说明见[完善报告](docs/reports/vipshop-kuaishou/REPORT.md)。

## 更新工具

新增“更新工具”一级目录，依次包含“反编译工具”“JAR 包对比”“更新 JAR 包”和“更新 WAR 包”；沿用现有冰川蓝界面、目录折叠和会话缓存。

- **反编译工具**：导入单个 class、JAR 或 WAR，左侧逐级展开包内目录及多层内嵌 JAR，选中 class 后在右侧查看只读反编译代码。支持 Java 8 与 Java 17 编译的 class，并为 Java 代码提供语法着色。类名和方法名支持跳转，包含 WAR 内不同 JAR 的跨包方法调用；左／右导航按钮及 Alt+←／Alt+→ 可回到调用位置或前进。分隔线可拖动调整目录宽度，深层文件名在目录内横向滚动查看；右键复制点号路径，class 使用不带 `.class` 的完整类名。代码区支持 Ctrl+F、展开／还原和 Escape 还原。支持内部类、资源文本预览、代码复制、撤销导入及路径定位。切换工具后保留目录与代码，切换已查看文件保留其滚动位置；原包不修改。
- **JAR 包对比**：左右各选一个有效 JAR，只读比较包内文件内容，汇总新增、删除、修改及相同文件。通过文件名／包内路径筛选和差异类型筛选，选中单个文件后打开双栏对比，不自动展开全部差异。class 显示反编译代码，UTF-8 文本显示文本差异，二进制及超出预览限制的文件显示大小与 SHA-256。选错类型或损坏 JAR 时弹框并保留原选择；支持撤销导入、路径定位及切换工具后缓存。
- **更新 JAR 包**：左侧选择 class，右侧选择目标 JAR，按字节码完整类名自动匹配路径；同名类替换，不存在则新增，并自动收集内部类。
- **更新 WAR 包**：支持 Class 更新和整 JAR 更新。Class 可匹配 `WEB-INF/classes` 及内嵌 JAR，多处匹配须选落点；整 JAR 按名称匹配，无匹配时弹框选择“覆盖指定已有 JAR”或“增加新 JAR”，未选择不可执行。
- 默认输出 `.patched` 新包，可选择备份为 `.bak` 后覆盖原包；临时重打包和校验通过后提交，失败回滚。
- class 提供更新前后的只读反编译双栏对比、差异高亮、独立/同步滚动；覆盖后保留旧快照。整 JAR 提供条目清单差异。
- 源文件、原包、输出包、备份路径均可一键打开所在目录；左右均支持撤销导入、清空及再次导入。导入变化会使旧计划失效。

开发时执行 `npm run build:update-core`，需要 JDK 17+，可通过 `TOOLBOX_BUILD_JDK` 指定。应用运行时使用本地精简 Java 环境，打包后无需额外安装 Java 或 CodeDiffTools。

检查命令：`node --test tests/archive-update.test.mjs tests/jar-compare.test.mjs tests/java-decompile.test.mjs`；界面专项：`npm run smoke -- --smoke-update --smoke-output-dir=<独立绝对目录>`。范围、限制及证据见[更新工具报告](docs/reports/archive-update/REPORT.md)、[JAR 包对比报告](docs/reports/jar-compare/REPORT.md)与[反编译报告](docs/reports/java-decompile/REPORT.md)。

## 京东 SP-API 调试台

### 内置接口

| 接口名称 | 英文标识 | 默认方法 |
| --- | --- | --- |
| 获取运单号 | `postWaybill` | POST |
| 获取运单打印数据 | `batchPostWaybillPrintData` | POST |
| 更新运单 | `patchWaybill` | PATCH |
| 获取签约网点信息 | `listContractCarrierOutlets` | GET |
| 获取全量承运商 | `listCarriers` | GET |
| 获取打印模板列表 | `listPrintTemplates` | GET |

接口选项会同时显示中文名和英文标识。选择接口后，“API 链接”会打开对应的京东官方文档。接口目录、环境地址、请求方法、后缀、示例报文和接口说明由地址配置驱动。

### 请求与签名

- 点击“新增请求”打开空白页签，各页签独立编辑，已保存的请求历史及授权历史仍可共用。有内容的页签关闭前会要求确认，发送中的页签需等待完成后关闭；方向键、Home/End 可在聚焦的页签间切换。
- 页签及工具页面缓存保留在当前客户端运行内存中，关闭客户端或重启会释放缓存；新页签不会自动复制其他页签的凭据。原有接口草稿和加密请求历史继续按既有规则保存。
- 默认使用预发环境；接口和请求后缀初始为空。已登记环境之外的地址不能发送。
- 方法、后缀和请求报文可按接口调整；需要时可以恢复接口配置默认值。
- 更新运单的默认后缀为 `sp-order/v0/waybills/{waybillCode}`。从其他接口或空选项重新选择更新运单时，地址恢复占位符模板，请求报文清空；其他接口保留原有草稿恢复规则。
- 地址中的 `{参数名}` 在两排地址栏均保持可读。尚未替换时，发送会弹出填写框，左侧显示参数名、右侧输入实际值；支持多个路径参数。应用后先核对地址，再点击发送。
- 请求头和 Query 以参数表编辑。Query 会拼入请求地址，并按京东签名规则参与签名；忽略传参的行不会发送或签名。
- 动态路径参数按模板提取名称和实际值，与固定签名请求头、Query 和 body 一起按参数名 ASCII 顺序排序参与签名，不额外添加到 Query 或请求头。路径值缺失、模板不匹配或签名参数重名冲突时会阻止发送。
- 京东系统请求头和默认 Query 由平台参数配置生成；`Content-Type` 可单独选择。
- 时间戳、MD5 签名和验签流程由京东平台模块处理。`X-JOS-App-Secret` 默认忽略传参，但仍用于签名；取消忽略后会作为请求头发送。
- 请求详情记录最近一次发送的地址模板、实际地址、路径参数、请求头、Query、签名过程、cURL、请求报文及响应内容。当前请求详情保留在运行内存；持久化历史通过独立加密快照查看。
- 请求报文和响应报文支持 JSON/XML 格式化、压缩；JSON 结构可展开或手动折叠。显示折叠状态不会改动原报文，复制内容遵循当前格式化/压缩显示模式。
- 请求和响应标题栏的展开按钮与 JSON 工具一致；展开后可继续编辑请求、折叠响应 JSON、切换响应头和搜索，恢复时保留内容与显示状态。
- 请求历史最多保留 20 条。点击记录直接打开当时请求及响应的只读详情，不回填或覆盖当前编辑界面。旧记录未保存的字段显示“未记录”，不会用当前界面的值补齐。

> **正式环境提示：** 正式接口请求可能产生真实业务影响，例如创建运单或产生费用。发送前请核对环境、地址和报文。

## 京东物流云平台

入口位于 **接口测试工具 → 国内平台物流 → 京东物流云平台**，紧跟京东 SP-API 平台。新平台具有独立的请求页签、凭据、草稿和请求历史，跨平台及 JSON/XML 工具切换会保留当前页面。

| 接口名称 | API 名称 | POST 路径 | LOP-DN |
| --- | --- | --- | --- |
| 下单接口 | `commonCreateOrderV1` | `/ecap/v1/orders/create` | `ECAP` |
| 获取打印数据 | `pullData` | `/PullDataService/pullData` | `jdcloudprint` |
| 获取打印模板列表 | `getTemplates` | `/cloud/print/getTemplates` | `jdcloudprint` |

预发地址为 `https://uat-api.jdl.com`，正式地址为 `https://api.jdl.com`，默认预发。正式发送保留确认提示。

第一排 URI 统一带前导 `/`，与请求参数中的 `method` 路径一致。接口默认 POST，可手动选择其他请求方式进行调试；实际发送、详情与 cURL 使用所选方法，GET/HEAD/TRACE 不发送请求体。接口对具体方式的支持由服务端决定。侧栏序号按可见菜单顺序递增，物流云为 3，后续工具及设置顺延，快捷键同步。

使用时选择接口，填写请求参数中的 `access_token`、`app_key` 和 `secret`，然后在请求报文区填写 **JSON 数组**。可点击“示例”加载结构参考，示例中的占位信息需要自行替换。`timestamp` 自动生成北京时间 `yyyy-MM-dd HH:mm:ss`，也可关闭自动后手动填写；`v` 固定为 `2.0`。

`secret` 紧跟 `sign`，固定忽略传参，只在本机参与签名，不进入实际 URL、请求头或 cURL。`method`、`param_json` 分别自动显示当前调用路径和原始请求报文，是签名用的关联字段，不重复发送为 Query。`LOP-DN` 随接口切换；`sign` 由主进程按实际请求重新生成。

默认算法为 **MD5（`md5-salt`，小写十六进制）**；也支持 `HMacSHA1`、`HMacSHA256`、`HMacSHA512`、`HMacMD5`。客户端运行时不支持 SM3，因此本期未开放该选项。签名要素顺序为 `access_token`、`app_key`、`method`、`param_json`、`timestamp`、`v`，首尾加 Secret；签名使用的 body 与实际发送的 UTF-8 报文保持完全一致。

物流云签名代码独立位于 `src/platforms/jd-logistics-cloud/main/signer.js`，SP-API 签名仍位于原目录，公共签名入口只负责按平台 ID 分发。依据见[官方非 SDK 调用文档](https://open.jdl.com/#/devSupport/53211)，开发范围及验收设计见[平台新增方案](docs/JD_LOGISTICS_CLOUD_PLAN.md)。

物流云首次接入时通过 194 项单元测试、12 项 IPC 补充测试、20 项客户端内置 Node 专项，以及三轮各 462 项完整内测；该阶段的截图、结果及重启记录见[物流云交付报告](docs/reports/jd-logistics-cloud/REPORT.md)。当前完整回归结果以本页下方的最新验收记录为准。测试使用模拟响应和本地 HTTP，未发送真实京东业务请求。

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

历史与新平台 IPC 补充测试：

```powershell
node --experimental-test-module-mocks --test tests/request-history-ipc.mjs tests/credential-history.mjs tests/logistics-ipc.mjs tests/expanded-platform-ipc.mjs
```

专项检查可使用 `--smoke-logistics`（物流云）、`--smoke-expanded`（扩展平台）或 `--smoke-sidebar`（侧栏与目录），例如 `npm run smoke -- --smoke-sidebar --smoke-output-dir=<独立绝对输出目录>`；完整 `npm run smoke` 同时覆盖原有工具和全部平台。

文本查找与响应字段复制的专项命令为 `npm run smoke -- --smoke-text --smoke-output-dir=<独立绝对输出目录>`，覆盖真实键盘、中文组合输入、焦点与光标、页签切换、展开视图及 12 个平台的字段复制。冒烟进程使用独立数据目录和内存剪贴板，不覆盖用户的系统剪贴板。

本轮功能、输入保护和检查结果见[文本查找与响应字段复制报告](docs/reports/text-interactions/REPORT.md)。

此前完整导航版本通过 **347 项单元测试、22 项侧栏专项和三轮各 797 项完整界面回归**，三轮运行时错误均为零，范围包括 12 个平台、JSON/XML、文本对比、加解密、页签缓存、请求历史、折叠目录及浅色/深色主题，详见[导航验收报告](docs/reports/sidebar-navigation/REPORT.md)。新增海外空目录的增量检查为三轮各 **29/29 项侧栏检查通过**，不新增任何业务接口。以下报告保留各阶段的历史结果。

`npm run test:live` 会连接真实京东网关。不要在自动化或测试流程中使用正式凭据或可能产生真实业务的请求报文。

测试范围见[测试报告](docs/TEST-REPORT.md)。本轮京东改动的[交付报告与测试证据](docs/reports/jd-sp-api-update/REPORT.md)记录了 167 项单元测试、9 项历史及授权 IPC 补充测试、283 项 Electron 冒烟检查全部通过；包含五个旧接口的 30 组原版签名兼容数据和本地 HTTP 转发验证。测试未使用真实京东凭据或发送真实业务请求。

多请求页签、跨工具缓存及液态玻璃界面的实现与三轮内测证据见[页面重构交付报告](docs/reports/request-workspace-glass/REPORT.md)。

后续按 A/B/D 参考增强的透明、折射和高光效果，以及背景配色保持、像素对照和性能检查，见[透明折射材质报告](docs/reports/liquid-material/REPORT.md)。

当前浅色主题采用用户选定的 A「冰川蓝」配色，背景为 `#DCEBFA`、主色为 `#2864DC`，深色主题保持原样。配色与回归记录见[冰川蓝交付报告](docs/reports/glacier-blue/REPORT.md)。

## 项目结构

```text
src/
├─ main/                   # Electron 主进程、IPC、HTTP 传输和安全边界
│  ├─ signers/             # 按平台注册的签名器入口
│  └─ ipc/                 # 应用、请求和本机数据处理
├─ platforms/              # 平台隔离目录
│  ├─ jd-sp-api/             # 原 SP-API 平台，签名规则保持独立
│  │  ├─ address-config.json
│  │  ├─ main/signer.js
│  │  └─ renderer/
│  ├─ jd-logistics-cloud/    # 京东物流云平台，独立目录
│  │  ├─ address-config.json
│  │  ├─ protocol.js
│  │  ├─ main/signer.js      # 仅物流云签名
│  │  └─ renderer/           # 物流云参数、授权与存储适配
│  ├─ <平台ID>/              # 抖音等十个平台，各自 config / main/signer / renderer
│  └─ common/               # 仅复用校验、HTTP、界面和存储适配
├─ preload/                 # 渲染进程可用的白名单 API
├─ renderer/                # 页面、通用组件、样式和工具
│  ├─ components/sidebar.js # 两层折叠导航，运行期状态
│  ├─ tools/diff-tool/      # 文本对比界面、合并、撤销重做
│  └─ tools/crypto-tool/    # 加密、解密页面与处理步骤
└─ shared/                  # 主进程与渲染进程共用模块
   └─ diff/                 # 文本对比纯逻辑：拆行、Myers 差异、差异块、行内差异、合并
tests/                      # Node.js 自动化测试
docs/                       # 设计、验收报告、扩展指南和截图
```

京东地址配置和参数配置可在 **设置 → 本地数据** 中查看、编辑并保存；配置校验通过后立即生效。新增平台时，将平台规则放入独立目录，并通过平台注册入口接入公共请求流程。

新增普通工具的步骤和代码约定见[新增工具指南](docs/ADD_A_TOOL.md)；平台边界与请求流程见[技术设计](docs/DESIGN.md)。

## 本机数据与安全

应用数据位于 `%APPDATA%\PersonalToolbox\`，主要包括：

- `settings.json`：主题和应用设置、地址/参数配置、接口方法/后缀/报文草稿、请求历史索引及授权数据。
- `request-history/*.bin`：使用 Electron `safeStorage` 加密的完整请求及响应历史快照。
- `platforms/jd-logistics-cloud.bin`：物流云独立的加密配置、草稿、授权历史及请求历史索引。
- `platforms/jd-logistics-cloud-history/*.bin`：物流云独立的完整加密请求/响应快照；修改草稿不会重写大响应快照。
- `platforms/<平台ID>.bin`、`platforms/<平台ID>-history/*.bin`：其他平台各自的加密授权、草稿和历史快照，互不覆盖。
- `window-state.json`：窗口位置和大小。
- `logs/main.log`：应用运行日志。

授权凭据和授权历史使用 Electron `safeStorage` 加密后保存。自定义请求头和 Query 草稿不会持久化，但实际发送的参数（包括 Query 和敏感请求头）会进入加密历史快照；`settings.json` 中的历史摘要 URL 继续移除 Query。完整历史最多 20 条，单条快照 JSON 上限 128 MiB，总快照文件预算 256 MiB，超过总预算会淘汰较旧记录。加密或写入失败时提示，本次快照仅保留在运行内存。设置页可以清除本机数据。

新增更新运单接口采用增量目录升级，保留已有接口、自定义配置、草稿和授权数据，不提高原有清理迁移的版本标记。

京东物流云及其他新平台不清理、迁移或复用 SP 平台的数据。各平台独立保留最近 20 条请求历史和最多 100 组授权，单条快照上限 128 MiB，总快照文件预算 256 MiB；加密失败不回退为明文，索引写入失败会回滚新快照。全局“清除本机数据”覆盖 SP 及全部已注册平台。完整详情包含签名串及敏感请求参数，分享前同样需要核对。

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

仅打包当前版本、保留旧产物时，可指定独立目录：

```powershell
npm run dist -- --publish never --config.directories.output=release/current-build
```

`PersonalToolbox-1.0.3-Portable.exe` 为 Windows x64 免安装版，直接运行；`PersonalToolbox-Setup-1.0.3.exe` 为安装版。EXE 与构建日志保存在 `release/`，不作为源码提交到 Git；参考工程、本机临时文件及交接文档也不纳入本轮提交。

## GitHub

仓库：[4AMYYX/PersonalToolbox](https://github.com/4AMYYX/PersonalToolbox)。主界面“关于”旁的 GitHub 图标也会打开此仓库。

## 技术栈与许可证

Electron 45、原生 ES Modules、Node.js `node:test`、electron-builder。界面不依赖前端框架或打包器。

项目采用 [MIT License](LICENSE)，版权归 YYYYX 所有（2026）。
