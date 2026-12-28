import { sleep } from '../core/format.js';
import { invalidateEnvironment } from '../core/environment-input.js';

export async function runCryptoSmoke({ router, record }) {
  router.go('crypto-encrypt'); await sleep(300);
  const page = document.querySelector('.crypto-page');
  record('加解密工具独立侧栏入口', Boolean(document.querySelector('.nav-item[data-tool="crypto-encrypt"]')) &&
    Boolean(document.querySelector('.nav-item[data-tool="crypto-decrypt"]')) && page?.querySelector('h1')?.textContent === '加密工具');
  const find = name => {
    const search = document.querySelector('.crypto-search');
    search.value = name; search.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const add = name => {
    find(name);
    Array.from(document.querySelectorAll('.crypto-card')).find(el => el.querySelector('strong')?.textContent === name)?.click();
    find('');
  };
  const tabs = [...document.querySelectorAll('.crypto-category-tab')];
  tabs.find(tab => tab.textContent === 'HMAC')?.click();
  record('算法分类切换显示全部 HMAC', document.querySelectorAll('.crypto-card').length === 17 &&
    document.querySelector('.crypto-category-tab.is-active')?.textContent === 'HMAC');
  const cards = [...document.querySelectorAll('.crypto-card')];
  record('算法卡片等宽且文字居中', cards.every(card =>
    Math.abs(card.getBoundingClientRect().width - cards[0].getBoundingClientRect().width) < 1 &&
    getComputedStyle(card).textAlign === 'center' && !card.querySelector('.crypto-card__plus')));
  find('SHA256');
  record('算法跨分类搜索', [...document.querySelectorAll('.crypto-card')].some(card => card.textContent.includes('SHA-256')) &&
    [...document.querySelectorAll('.crypto-card')].some(card => card.textContent.includes('HMAC-SHA256')));
  find('');
  tabs.find(tab => tab.textContent === '摘要')?.click();
  const input = document.querySelector('.crypto-input');
  input.value = 'hello'; input.dispatchEvent(new Event('input', { bubbles: true }));
  add('MD5');
  const javaPanel = document.querySelector('.crypto-java');
  const javaToggle = javaPanel.querySelector('button');
  javaToggle.click();
  const singleCode = javaPanel.querySelector('textarea').value;
  record('Java 单算法只显示 MD5 实现', singleCode.includes('MessageDigest.getInstance("MD5")') &&
    !/SHA-|SM3|Hmac|RSA|Base64/.test(singleCode) && javaPanel.querySelector('.crypto-java-key-options').hidden);
  add('Base64 编码'); await sleep(750);
  record('加密页面多步 MD5 后 Base64', document.querySelectorAll('.crypto-step').length === 2 &&
    document.querySelector('.crypto-output')?.value === 'NWQ0MTQwMmFiYzRiMmE3NmI5NzE5ZDkxMTAxN2M1OTI=');
  const javaCode = javaPanel.querySelector('textarea').value;
  record('Java 示例按当前步骤生成 main', javaCode.includes('public static void main') &&
    javaCode.includes('MessageDigest.getInstance("MD5")') && javaCode.includes('Base64.getEncoder()') &&
    javaCode.includes('System.out.println(result2)') && !javaCode.includes('SHA-256') && !javaPanel.querySelector('.crypto-java-body').hidden);
  javaToggle.click();
  const links = [...document.querySelectorAll('.crypto-step-nav__link')];
  record('步骤导航按顺序显示算法', links.length === 2 && links[0].textContent.includes('MD5') && links[1].textContent.includes('Base64'));
  links[1].click(); await sleep(850);
  const view = document.querySelector('.view'), nav = document.querySelector('.crypto-step-nav');
  // Hidden smoke windows can retain the page's 6px entrance transform.
  record('步骤导航滚动吸顶并高亮目标', view.scrollTop > 0 && Math.abs(nav.getBoundingClientRect().top - view.getBoundingClientRect().top) < 8 &&
    links[1].getAttribute('aria-current') === 'step', JSON.stringify({ scrollTop: view.scrollTop, scrollHeight: view.scrollHeight,
      viewHeight: view.clientHeight, navTop: nav.getBoundingClientRect().top, viewTop: view.getBoundingClientRect().top,
      active: links.findIndex(link => link.getAttribute('aria-current') === 'step'), position: getComputedStyle(nav).position }));
  links[0].click(); await sleep(850);
  record('步骤导航可返回第一步', links[0].getAttribute('aria-current') === 'step');
  const first = document.querySelector('.crypto-step');
  first.querySelector('[aria-label="字符长度"]')?.dispatchEvent(new Event('change', { bubbles: true }));
  router.go('crypto-decrypt'); await sleep(300);
  record('解密页面仅包含可解码解密或验签算法', document.querySelector('.crypto-page h1')?.textContent === '解密工具' &&
    !Array.from(document.querySelectorAll('.crypto-card')).some(el => /MD5|SHA|SM3/.test(el.textContent)));
  const decryptInput = document.querySelector('.crypto-input');
  decryptInput.value = '5Lit5paH'; decryptInput.dispatchEvent(new Event('input', { bubbles: true }));
  add('Base64 解码'); await sleep(650);
  record('解密页面 Base64 本地计算', document.querySelector('.crypto-output')?.value === '中文');
  decryptInput.value = 'bad!'; decryptInput.dispatchEvent(new Event('input', { bubbles: true })); await sleep(650);
  record('解密错误清除旧结果', !document.querySelector('.crypto-output')?.value && Boolean(document.querySelector('.crypto-step-message.is-error')?.textContent));
  router.go('crypto-encrypt'); await sleep(300);
  record('加密解密分别保留运行期间状态', document.querySelector('.crypto-input')?.value === 'hello' && document.querySelectorAll('.crypto-step').length === 2);
  const result = await window.toolbox.crypto.run('run', { input: 'abc', inputFormat: 'utf8', steps: [{ id: 1, algorithm: 'sm3', parameters: {} }] });
  record('Electron 本地计算 SM3 向量', result.results?.[0]?.text === '66c7f0f462eeedd9d1f2d46bdc10e4e24167c4875cf2f7a2297da02b8f4ba8e0');
  const invoke = (input, algorithm, parameters) => window.toolbox.crypto.run('run', {
    input, inputFormat: 'utf8', steps: [{ id: 1, algorithm, parameters }]
  });
  for (const [kind, key] of [['aes', '11'.repeat(32)], ['sm4', '0123456789abcdeffedcba9876543210']]) {
    const encrypted = await invoke('中文 round trip', kind + '-encrypt', { key });
    const decrypted = await invoke(encrypted.results?.[0]?.text || '', kind + '-decrypt', { key });
    record('Electron ' + kind.toUpperCase() + ' 加解密往返', !encrypted.error && !decrypted.error &&
      decrypted.results?.[0]?.text === '中文 round trip');
  }
  const smKeys = await window.toolbox.crypto.run('keys', { kind: 'sm2' });
  const smSigned = await invoke('hello', 'sm2-sign', { key: smKeys.privateKey });
  const smVerified = await invoke('hello', 'sm2-verify', { key: smKeys.publicKey, signature: smSigned.results?.[0]?.text });
  record('Electron SM2 签名验签', !smSigned.error && smVerified.results?.[0]?.text === 'true');
  const envApi = window.toolbox.environment;
  const initial = await envApi.action('list');
  let testEnv = null;
  try {
    const created = await envApi.action('save-env', { name: 'HMAC 冒烟环境' });
    testEnv = created.active;
    await envApi.action('save-var', { envId: testEnv, name: 'apiSecret', secret: true, value: 'Jefe' });
    invalidateEnvironment();
    const metadata = await envApi.action('list');
    record('环境变量列表不返回密钥', !JSON.stringify(metadata).includes('Jefe') && metadata.environments
      .find(e => e.id === testEnv)?.variables[0]?.secret === true);
    const mac = await invoke('what do ya want for nothing?', 'hmac-sha256', { key: '{apiSecret}', keyFormat: 'utf8' });
    record('HMAC 引用密钥符合标准向量', mac.results?.[0]?.text === '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843');
    add('HMAC-SHA256');
    const key = [...document.querySelectorAll('.crypto-step [aria-label="密钥"]')].at(-1);
    record('HMAC 卡片显示独立密钥输入', Boolean(key && key.type === 'password'));
    key?.focus();
    if (key) { key.value = '{'; key.dispatchEvent(new Event('input', { bubbles: true })); }
    await sleep(200);
    const suggestion = [...document.querySelectorAll('.env-suggestions__item')].find(el => el.textContent.includes('{apiSecret}'));
    suggestion?.click();
    record('花括号补全填入变量引用', key?.value === '{apiSecret}' && document.querySelector('.env-suggestions')?.hidden === true);
    key?.closest('.crypto-step')?.querySelector('[aria-label="删除步骤"]')?.click();
    router.go('environment'); await sleep(350);
    record('系统环境变量独立页面', document.querySelector('.settings-page h1')?.textContent === '环境变量' &&
      Boolean(document.querySelector('.env-manager__toolbar select')));
  } finally {
    await envApi.action('select', { envId: initial.active });
    if (testEnv) await envApi.action('delete-env', { envId: testEnv });
    invalidateEnvironment();
  }
}
