# 新增一个工具

工具箱的菜单、首页卡片、路由和 `Ctrl+1..9` 快捷键都由**工具注册表**驱动。新增工具不需要改框架代码，按下面三步即可。

## 1. 创建工具目录与 manifest

新建 `src/renderer/tools/my-tool/index.js`：

```js
import { h } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { store } from '../../core/store.js';

export default {
  id: 'my-tool',                 // 唯一，kebab-case，用于路由 #/my-tool
  title: '我的工具',
  group: '文本工具',              // 现有分组：工作台 / 接口调试 / 文本工具 / 系统
  icon: 'sparkles',              // 必须是 core/icons.js 里存在的图标名
  order: 40,                     // 同组内排序，越小越靠前
  shortcut: 6,                   // 可选：Ctrl+6（记得在 main/menu.js 加同名菜单项）
  description: '一句话说明这个工具做什么',
  keywords: ['示例', 'demo'],     // 命令面板搜索关键词

  mount(container, ctx) {
    // ctx: { store, version, router }
    const page = h(
      'div',
      { class: 'page' },
      h('h1', { text: '我的工具' }),
      h('p', { class: 'text-muted', text: `当前版本 v${ctx.version}` }),
      h('button', {
        class: 'btn btn--primary',
        type: 'button',
        onclick: () => ctx.router.go('home'),
        text: '回到首页'
      })
    );
    container.appendChild(page);

    // 返回清理函数：移除定时器 / 全局监听 / 外部 DOM
    return () => {};
  }
};
```

## 2. 注册

编辑 `src/renderer/tools/index.js`：

```js
import myTool from './my-tool/index.js';

const TOOLS = [home, josTester, jsonTool, myTool, settings, about];
```

保存后重启客户端（`npm run dev`），左侧菜单与首页卡片会自动出现。

## 3. 可选：原生菜单与快捷键

编辑 `src/main/menu.js` 的 `NAV_ITEMS`，追加：

```js
{ id: 'my-tool', label: '我的工具', accelerator: 'CmdOrCtrl+6' },
```

这样菜单栏（`Alt`）和全局快捷键都能进入工具。`shortcut: 6` 只是侧栏上的提示数字。

## 样式

- 通用组件样式在 `src/renderer/styles/components.css`，优先复用 `.card` `.panel` `.btn` `.input` `.badge` 等类。
- 工具专属样式建议新建 `src/renderer/styles/tools/my-tool.css`，并在 `src/renderer/index.html` 的 `<head>` 中加一行：

```html
<link rel="stylesheet" href="./styles/tools/my-tool.css">
```

- 颜色、圆角、阴影只使用 `styles/tokens.css` 里的 CSS 变量，自动兼容深色主题。

## 状态与持久化

- 全局设置：`store.setSettings({ myTool: { ... } })`，会自动防抖保存到 `settings.json`。
- 读取：`store.settings.myTool`。
- 需要加密的凭据：`window.toolbox.state.saveCredentials({ token, appKey, secret, remember })`（主进程用 DPAPI 加密）。**不要把密钥直接写进 settings。**
- 请求：`window.toolbox.http.request({ url, method, headers, body })`，由主进程转发，无 CORS 限制。

## 约定

- 工具之间不要互相 `import`；共享能力放 `src/renderer/core/`。
- `mount()` 中注册的 `document` / `window` 监听、定时器、追加到 `body` 的节点，必须在返回的清理函数里移除，否则切换工具会泄漏。
- 动态文本一律用 `h(..., { text })` 或 `textContent`，不要拼接 `innerHTML`（用户输入会 XSS）。
- 工具 id 一旦发布就不要改，历史记录与草稿以 id 关联。
- 新分组需要在 `src/renderer/core/registry.js` 的 `GROUP_ORDER` 中登记排序。

## 测试

- 纯逻辑（签名、格式化、解析）抽成无 DOM 的模块，放 `tests/*.test.mjs`，用 `node:test` 覆盖。
- 界面行为加到 `src/renderer/dev/smoke.js`：进入工具、断言关键 DOM、截图。
- 运行：

```bash
npm test
npm run smoke
```

冒烟测试失败会返回非 0 退出码，截图输出到 `docs/screenshots/`。

## 打包

不需要额外配置。`electron-builder.yml` 的 `files` 已包含整个 `src/`；重新执行：

```bash
npm run dist
```

产物会自动带当前 `package.json` 版本号。
