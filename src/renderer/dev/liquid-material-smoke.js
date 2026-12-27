import { h } from '../core/dom.js';
import { sleep } from '../core/format.js';
import { setTheme } from '../core/theme.js';

export async function runLiquidMaterialSmoke({ router, store, record, glass }) {
  const check = (name, ok, detail = '') => record(`透明折射材质 · ${name}`, ok, detail);
  const originalTheme = store.settings.theme;
  const go = async (id) => { router.go(id); await sleep(220); };
  const wait = async (condition) => {
    for (let i = 0; i < 100; i++) { if (condition()) return; await sleep(20); }
    throw new Error('等待玻璃材质挂载超时');
  };
  const proof = h('div', { style: { position: 'fixed', left: '300px', top: '180px', width: '310px', height: '200px', zIndex: '9999', background: 'repeating-linear-gradient(90deg, #172f46 0 8px, #d2e8f8 8px 16px)' } });
  const pane = h('div', { class: 'card', id: 'glass-optics-pane', style: { position: 'absolute', left: '30px', top: '30px', width: '250px', height: '140px', borderRadius: '26px', background: 'transparent', border: '0', boxShadow: 'none' } });
  proof.append(pane);
  try {
    for (const mode of ['light', 'dark']) {
      setTheme(mode); await go('jos-tester');
      const rootStyle = getComputedStyle(document.documentElement);
      const sidebar = document.querySelector('.sidebar');
      const address = document.querySelector('.jos-address-card');
      await wait(() => address.dataset.liquidGlass === 'surface' && getComputedStyle(address).backdropFilter.includes('url'));
      check(`${mode} 背景符合已确认的配色`, rootStyle.getPropertyValue('--bg').trim().toLowerCase() === (mode === 'light' ? '#dcebfa' : '#0d1b28'));
      check(`${mode} 主色符合已确认的配色`, rootStyle.getPropertyValue('--brand').trim().toLowerCase() === (mode === 'light' ? '#2864dc' : '#70b6ff'));
      check(`${mode} 背景仍使用原有两处蓝青柔光`, getComputedStyle(document.body).backgroundImage.split('radial-gradient').length === 3 && !getComputedStyle(document.body).backgroundImage.includes('url('));
      const alpha = (color) => Number(color.match(/,\s*([.\d]+)\)$/)?.[1] ?? 1);
      check(`${mode} 面板与侧栏透明度明显提高`, alpha(getComputedStyle(address).backgroundColor) <= 0.2 && alpha(getComputedStyle(sidebar).backgroundColor) <= 0.2);
      check(`${mode} 面板使用真实SVG位移滤镜`, getComputedStyle(address).backdropFilter.includes('url') && Boolean(document.querySelector('filter feDisplacementMap')) && document.querySelector('filter feImage').getAttribute('href').startsWith('data:image/png;base64,'));
      const requestTab = document.querySelector('.request-tab-group');
      check(`${mode} 请求页签使用胶囊玻璃材质`, requestTab.dataset.liquidGlass === 'control' && getComputedStyle(requestTab).borderTopLeftRadius === '999px' && getComputedStyle(requestTab).backgroundImage.includes('gradient'));
      const editor = document.querySelector('[data-testid="jos-body"]');
      check(`${mode} 报文编辑区不参与折射，文字可选`, !editor.hasAttribute('data-liquid-glass') && getComputedStyle(editor).filter === 'none' && getComputedStyle(editor).backdropFilter === 'none' && getComputedStyle(editor).backgroundColor !== 'rgba(0, 0, 0, 0)');
      const editorStyle = getComputedStyle(editor);
      const responseStyle = getComputedStyle(document.querySelector('.jos-response-surface'));
      const sendStyle = getComputedStyle(document.querySelector('[data-testid="jos-send"]'));
      if (mode === 'light') {
        check('冰川蓝请求与响应使用选定的编辑区底色', editorStyle.backgroundColor === 'rgb(234, 242, 253)' && responseStyle.backgroundColor === 'rgb(234, 242, 253)');
        check('冰川蓝正文颜色与选定预览一致', editorStyle.color === 'rgb(23, 51, 83)' && responseStyle.color === 'rgb(43, 72, 104)');
        check('冰川蓝主按钮沿用选定的蓝色渐变', sendStyle.backgroundImage.includes('rgb(40, 100, 220)') && sendStyle.backgroundImage.includes('rgb(40, 143, 192)'));
      } else {
        const originalDark = { '--bg': '#0d1b28', '--bg-soft': '#122536', '--surface': '#142a3b', '--surface-2': '#183144', '--surface-3': '#203c50', '--ink': '#e8f4fc', '--ink-2': '#cbdfea', '--ink-3': '#b0cadb', '--muted': '#9db8cb', '--muted-2': '#819eb3', '--brand': '#70b6ff', '--brand-2': '#49ced8' };
        check('浅色调整不覆盖原有深色配色', Object.entries(originalDark).every(([key, value]) => rootStyle.getPropertyValue(key).trim().toLowerCase() === value));
        check('深色响应区和主按钮保留原有颜色', responseStyle.backgroundColor === 'rgb(23, 34, 53)' && sendStyle.backgroundImage.includes('rgb(35, 110, 214)') && sendStyle.backgroundImage.includes('rgb(8, 124, 154)'));
      }
      const luminance = (color) => {
        const values = color.match(/[\d.]+/g).slice(0, 3).map(Number).map(x => { const s = x / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
        return values[0] * 0.2126 + values[1] * 0.7152 + values[2] * 0.0722;
      };
      const foreground = luminance(editorStyle.color), background = luminance(editorStyle.backgroundColor);
      const contrast = (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
      check(`${mode} 请求报文正文对比度满足4.5比1`, contrast >= 4.5, String(contrast));
      document.querySelector('[data-testid="jos-open-credentials"]').click(); await sleep(220);
      const drawer = document.querySelector('[data-testid="jos-request-details"]');
      await wait(() => drawer.dataset.liquidGlass === 'surface');
      check(`${mode} 详情抽屉保持右侧75%及可读底色`, Math.abs(drawer.getBoundingClientRect().width - innerWidth * 0.75) < 1 && alpha(getComputedStyle(drawer).backgroundColor) >= 0.7);
      await window.toolbox.smoke.capture(`glass-clear-details-${mode}`);
      drawer.querySelector('[aria-label="关闭"]').click();
      await go('home');
      await window.toolbox.smoke.capture(`glass-clear-home-${mode}`);
      await go('jos-tester');
      await window.toolbox.smoke.capture(`glass-clear-workspace-${mode}`);
      await go('xml-tool');
      const xmlStyle = getComputedStyle(document.querySelector('.xml-output'));
      check(`${mode} XML输出区配色与当前主题一致`, xmlStyle.backgroundColor === (mode === 'light' ? 'rgb(234, 242, 253)' : 'rgb(23, 34, 53)') && xmlStyle.color === (mode === 'light' ? 'rgb(43, 72, 104)' : 'rgb(220, 230, 243)'));
    }

    // A high-contrast test scene is temporary. Normal application wallpaper stays untouched.
    await go('home');
    document.body.append(proof);
    await wait(() => pane.dataset.liquidGlass === 'surface');
    pane.style.backdropFilter = 'none';
    const flat = await window.toolbox.smoke.glassSamples();
    pane.style.backdropFilter = 'var(--liquid-filter)';
    const refracted = await window.toolbox.smoke.glassSamples();
    const difference = (a, b) => a.reduce((sum, value, i) => sum + Math.abs(value - b[i]), 0) / a.length;
    const rimDifference = difference(flat.rim, refracted.rim);
    const centreDifference = difference(flat.centre, refracted.centre);
    check('像素对照确认边缘实际折射而非只有CSS声明', rimDifference > 3, JSON.stringify({ rimDifference, centreDifference }));
    check('折射集中在边缘，中心保持清晰', centreDifference < Math.max(2, rimDifference * 0.5), JSON.stringify({ rimDifference, centreDifference }));
    await window.toolbox.smoke.capture('glass-refraction-proof');
    proof.remove();
    const preference = await window.toolbox.smoke.glassPreferences();
    check('减少透明度偏好停用折射与模糊', preference.reduced.effects === 'reduced' && preference.reduced.filter === 'none', JSON.stringify(preference.reduced));
    check('减少透明度偏好使用实色侧栏但保持页面背景', preference.reduced.background.startsWith('rgb(') && preference.reduced.pageBackground === preference.before.pageBackground);
    check('恢复偏好后重新启用真实折射', preference.restored.effects === 'full' && preference.restored.filter.includes('url('), JSON.stringify(preference.restored));
    const before = glass.diagnostics();
    for (let i = 0; i < 3; i++) {
      await go('json-tool'); await go('xml-tool'); await go('jos-tester');
    }
    const after = glass.diagnostics();
    check('反复切换工具后滤镜缓存有界', after.unused <= 24 && after.targets < 140, JSON.stringify({ before, after }));
    const generated = after.generated;
    await sleep(1200);
    check('静止页面不持续生成纹理', glass.diagnostics().generated === generated, JSON.stringify(glass.diagnostics()));
    check('所有已连接玻璃目标都有有效的SVG滤镜引用', [...document.querySelectorAll('[data-liquid-glass]')].every((node) => {
      const id = node.style.getPropertyValue('--liquid-filter').match(/#([^"\)]+)/)?.[1];
      return id && document.getElementById(id);
    }));
  } finally {
    proof.remove(); setTheme(originalTheme); await go('home');
  }
}
