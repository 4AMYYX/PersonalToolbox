import { sleep } from '../core/format.js';
import { getVisibleTools } from '../core/registry.js';

/**
 * 渲染进程冒烟测试：只在 app://bundle/index.html?smoke=1 时加载。
 * 主进程负责截图、写入 smoke-report.json 并用退出码表达结果。
 */
export async function runSmoke({ store, router, errors, version, appInfo }) {
  const results = [];
  const record = (name, ok, detail = '') => {
    results.push({ name, ok: Boolean(ok), detail: String(detail) });
    console.log(`[smoke] ${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
  };
  const findButton = (text) => Array.from(document.querySelectorAll('button')).find((button) => button.textContent.includes(text));
  const clickTool = async (id) => {
    const link = document.querySelector(`.nav-item[data-tool="${id}"]`);
    if (link) link.click();
    else router.go(id);
    await sleep(280);
  };
  const capture = async (name) => {
    document.getElementById('boot')?.remove();
    for (const toastNode of document.querySelectorAll('.toast')) toastNode.remove();
    await sleep(260);
    try {
      await window.toolbox.smoke.capture(name);
    } catch (error) {
      console.error('[smoke] 截图失败', error);
    }
  };

  try {
    await sleep(700);
    record('版本号已注入', /^\d+\.\d+\.\d+/.test(version), version);
    record('工具注册表可用', getVisibleTools().length >= 4, `${getVisibleTools().length} 个可见工具`);
    record('侧栏菜单渲染', document.querySelectorAll('.nav-item').length >= 4, `${document.querySelectorAll('.nav-item').length} 个菜单项`);

    await clickTool('home');
    record('首页路由', Boolean(document.querySelector('.home-page')));
    record('首页工具卡片', document.querySelectorAll('.tool-card').length >= 3, `${document.querySelectorAll('.tool-card').length} 张`);
    await capture('home');

    await clickTool('jos-tester');
    record('京东工具挂载', Boolean(document.querySelector('.jos-page')));
    record('接口目录', document.querySelectorAll('[data-testid="jos-api"] option').length === 2);
    const sampleButton = findButton('示例');
    if (sampleButton) sampleButton.click();
    await sleep(160);
    const bodyValue = document.querySelector('[data-testid="jos-body"]')?.value || '';
    record('填充示例报文', bodyValue.includes('waybillDTO'), `${bodyValue.length} 字符`);
    record('报文元信息', /KB|B ·/.test(document.querySelector('.jos-page .panel__meta')?.textContent || ''));

    document.querySelector('[data-testid="jos-open-credentials"]')?.click();
    await sleep(320);
    record('凭据抽屉打开', document.querySelector('.drawer')?.classList.contains('is-open'));
    record('请求头表格', document.querySelectorAll('.drawer .kv-table tr').length >= 8, `${document.querySelectorAll('.drawer .kv-table tr').length} 行`);
    const signText = document.querySelector('.drawer .sign-value')?.textContent || '';
    record('MD5 签名生成', /^[0-9A-F]{32}$/.test(signText), signText);
    await capture('jos-drawer');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await sleep(300);
    record('凭据抽屉关闭', !document.querySelector('.drawer')?.classList.contains('is-open'));

    const suffix = document.querySelector('[data-testid="jos-suffix"]');
    if (suffix) suffix.dispatchEvent(new Event('input', { bubbles: true }));
    record('地址预览', (document.querySelector('.jos-urlpreview__url')?.textContent || '').includes('api-cn.jd.com'));
    await capture('jos-tester');

    const page = document.querySelector('.jos-page');
    if (page && typeof page.__renderDemoResponse === 'function') {
      page.__renderDemoResponse({
        status: 400,
        ms: 126,
        headers: {
          'content-type': 'application/json;charset=UTF-8',
          'x-jos-request-id': 'demo-2f4c9a7e',
          'content-length': '96'
        },
        body: {
          code: '99904000013',
          message: '验签失败',
          success: false,
          errorList: [{ code: '99904000013', message: '验签失败，请检查签名、Token 与时间戳' }]
        }
      });
      await sleep(160);
      record('响应渲染与错误条', document.querySelector('.jos-errors')?.children.length > 0);
      record('响应状态码', document.querySelector('[data-testid="jos-status"]')?.textContent === '400');
      await capture('jos-response');
    } else {
      record('响应渲染与错误条', false, 'demo hook 不存在');
    }

    await clickTool('json-tool');
    record('JSON 工具挂载', Boolean(document.querySelector('.json-editor')));
    const editor = document.querySelector('.json-editor');
    if (editor) {
      editor.value = '{"name":"toolbox","count":2,"ok":true}';
      editor.dispatchEvent(new Event('input', { bubbles: true }));
      await sleep(120);
      findButton('格式化')?.click();
    }
    await sleep(180);
    record('JSON 格式化输出', document.querySelector('.json-output')?.innerHTML.includes('j-key'));
    await capture('json-tool');

    await clickTool('settings');
    record('设置页挂载', Boolean(document.querySelector('.settings-page')));
    record('主题选项', document.querySelectorAll('.theme-option').length === 3);
    await capture('settings');

    await clickTool('about');
    record('关于页挂载', Boolean(document.querySelector('.about-page')));
    record('版本展示', (document.querySelector('.about-hero__title')?.textContent || '').includes(version));
    await capture('about');

    router.go('jos-tester');
    await sleep(320);
    document.documentElement.dataset.theme = 'dark';
    document.documentElement.style.colorScheme = 'dark';
    await capture('jos-tester-dark');
    document.documentElement.dataset.theme = 'light';
    document.documentElement.style.colorScheme = 'light';

    document.querySelector('.nav-item[data-tool="home"]')?.click();
    await sleep(280);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
    await sleep(260);
    record('命令面板打开', document.querySelector('.palette-overlay')?.classList.contains('is-open'));
    const paletteInput = document.querySelector('.palette__input');
    if (paletteInput) {
      paletteInput.value = 'JSON';
      paletteInput.dispatchEvent(new Event('input', { bubbles: true }));
    }
    await sleep(160);
    record('命令面板搜索', document.querySelectorAll('.palette__item').length === 1);
    await capture('palette');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await sleep(220);

    router.go('jos-tester');
    await sleep(320);
    await store.addHistory({
      apiId: 'postWaybill',
      apiName: '获取运单号',
      method: 'POST',
      url: 'https://api-cn.jd.com/rest/sp-order/v0/waybills',
      status: 400,
      ok: false,
      ms: 126,
      size: 210,
      body: '{}',
      error: '验签失败'
    });
    findButton('历史')?.click();
    await sleep(280);
    record('请求历史抽屉', document.querySelectorAll('.history-item').length >= 1);
    await capture('jos-history');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await sleep(200);
    router.go('home');
    await sleep(280);
    record('首页最近请求', document.querySelectorAll('.activity-item').length >= 1);
    await capture('home-recent');
    await store.clearHistory();

    record('运行时错误为零', errors.length === 0, errors.join(' | ').slice(0, 300));
    record('应用信息', Boolean(appInfo?.electron), `Electron ${appInfo?.electron || '?'}`);
  } catch (error) {
    record('冒烟测试异常', false, error?.stack || String(error));
  }

  const passed = results.filter((item) => item.ok).length;
  const failed = results.filter((item) => !item.ok).length;
  await window.toolbox.smoke.done({
    passed,
    failed,
    total: results.length,
    version,
    results
  });
}
