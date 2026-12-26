import { sleep } from '../core/format.js';
import { setTheme } from '../core/theme.js';

/** Compare computed styles against the live JSON tool, not a copied palette. */
export async function runResponseStyleSmoke({ router, openJosPage, record, restoreTheme }) {
  const value = { message: 'response sample', integer: 2, float: 3.14, success: true, empty: null, data: { rows: [{ id: 1 }] } };
  const raw = JSON.stringify(value);
  const styles = (host) => {
    const style = getComputedStyle(host);
    const color = (selector) => getComputedStyle(host.querySelector(selector)).color;
    return {
      background: style.backgroundColor, ink: style.color,
      font: style.fontFamily, size: style.fontSize, lineHeight: style.lineHeight,
      padding: style.padding,
      key: color('.json-tree__key'), number: color('.json-tree__value--number .json-tree__primitive'),
      string: color('.json-tree__value--string .json-tree__primitive'),
      boolean: color('.json-tree__value--boolean .json-tree__primitive'),
      null: color('.json-tree__value--null .json-tree__primitive'),
      toggle: color('.json-tree__toggle'),
      guide: getComputedStyle(host.querySelector('.json-tree__children')).borderLeftColor
    };
  };

  try {
    for (const theme of ['light', 'dark']) {
      setTheme(theme);
      router.go('json-tool');
      await sleep(180);
      const input = document.querySelector('.json-editor');
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      const emptyBackground = getComputedStyle(document.querySelector('.json-output-empty')).backgroundColor;
      input.value = raw;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      const expected = styles(document.querySelector('.json-output-tree'));
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));

      await openJosPage();
      record(`${theme} 响应空状态与JSON工具输出空状态同底色`, getComputedStyle(document.querySelector('.jos-response-empty')).backgroundColor === emptyBackground);
      const page = document.querySelector('.jos-page');
      page.__renderDemoResponse({ status: 200, body: raw, headers: { 'x-style-test': 'response-headers' } });
      const tree = document.querySelector('.jos-response-tree');
      const actual = styles(tree);
      record(`${theme} 响应JSON背景和正文与JSON工具一致`, actual.background === expected.background && actual.ink === expected.ink);
      record(`${theme} 响应JSON字体字号行距和缩进与JSON工具一致`, actual.font === expected.font && actual.size === expected.size && actual.lineHeight === expected.lineHeight && actual.padding === expected.padding);
      record(`${theme} 响应JSON所有类型颜色与JSON工具一致`, ['key', 'number', 'string', 'boolean', 'null'].every((key) => actual[key] === expected[key]));
      const numbers = [...tree.querySelectorAll('.json-tree__value--number .json-tree__primitive')];
      record(`${theme} 响应整数浮点数同色且字符串为不同颜色`, numbers.every((node) => getComputedStyle(node).color === actual.number) && actual.string !== actual.number);
      record(`${theme} 响应折叠按钮和层级引导线与JSON工具一致`, actual.toggle === expected.toggle && actual.guide === expected.guide);
      const source = page.__getDemoResponseSource();
      const copied = page.__getDemoCopyTexts().response;
      const root = tree.querySelector('.json-tree__node[data-json-depth="0"]');
      root.querySelector('.json-tree__toggle').click();
      record(`${theme} 同步样式后折叠不改变原文或复制内容`, root.getAttribute('aria-expanded') === 'false' && page.__getDemoResponseSource() === source && page.__getDemoCopyTexts().response === copied);
      root.querySelector('.json-tree__toggle').click();
      tree.closest('.panel').scrollIntoView({ block: 'center', behavior: 'instant' });
      await sleep(450);
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      await window.toolbox.smoke.capture(`jd-response-style-${theme}`);

      document.querySelector('[aria-label="压缩响应报文"]').click();
      const text = document.querySelector('.jos-response');
      record(`${theme} 压缩响应沿用同一配色且复制内容正确`, tree.hidden && !text.hidden && getComputedStyle(text).backgroundColor === expected.background && page.__getDemoCopyTexts().response === raw);
      document.querySelector('[data-testid="jos-response-format"]').click();
      const headers = document.querySelector('.jos-response--headers');
      const panel = headers.closest('.panel');
      [...panel.querySelectorAll('.tabs__btn')].find((button) => button.textContent === '响应头').click();
      record(`${theme} 响应头切换及配色保留`, !headers.hidden && headers.textContent.includes('x-style-test: response-headers') && getComputedStyle(headers).backgroundColor === expected.background);
      page.__renderDemoResponse({ status: 200, body: '<root><id>1</id></root>' });
      record(`${theme} 非JSON响应正常显示且使用同一背景`, !text.hidden && tree.hidden && getComputedStyle(text).backgroundColor === expected.background && page.__getDemoCopyTexts().response === '<root><id>1</id></root>');
      record(`${theme} 复制响应与新增展开入口可用`, Boolean(panel.querySelector('[aria-label="复制响应"]')) && Boolean(panel.querySelector('[data-testid="jos-response-expand"]')));
    }
  } finally {
    setTheme(restoreTheme || 'system');
    router.go('home');
    await sleep(100);
  }
}
