import { sleep } from '../core/format.js';
import { setTheme } from '../core/theme.js';
import { runDecompilePaneSmoke } from './decompile-pane-smoke.js';
import { runCodeReviewSmoke } from './code-review-smoke.js';

export async function runJavaDecompileSmoke({router,record}){
 const check=(name,ok,detail='')=>record(`反编译 · ${name}`,ok,detail);
 const button=id=>document.querySelector(`[data-testid="decompile-${id}"]`);
 const wait=async(predicate,label)=>{for(let i=0;i<500;i++){if(predicate())return;await sleep(30);}throw Error(`等待超时：${label}`);};
 router.go('java-decompile');await wait(()=>Boolean(button('pick')),'反编译界面');
 const idle=()=>wait(()=>!button('pick').disabled,'反编译操作');
 const editor=()=>button('editor').querySelector('.CodeMirror').CodeMirror;
 const pick=async key=>{await window.toolbox.smoke.updateFixtures({pick:[key]});button('pick').click();await idle();};
 const node=(name,host=button('tree'))=>[...host.querySelectorAll('.decompile__node')].find(n=>n.getAttribute('aria-label')===name);
 const click=async element=>{if(!element)throw Error('树节点不存在');element.click();await idle();};
 const expand=async name=>{const n=node(name);if(n.getAttribute('aria-expanded')!=='true')await click(n);return n;};
 const clickLink=async link=>{if(!link)throw Error('跨类跳转链接不存在');const rect=link.getBoundingClientRect();link.dispatchEvent(new MouseEvent('mousedown',{bubbles:true,cancelable:true,button:0,clientX:rect.left+Math.max(1,rect.width/2),clientY:rect.top+rect.height/2}));await idle();};
 const entries=[...document.querySelectorAll('.nav-item')].map(n=>n.dataset.tool);
 check('反编译菜单在JAR包对比之前',entries.indexOf('java-decompile')<entries.indexOf('jar-compare'));
 check('空状态只读且无文件可复制',editor().getOption('readOnly')&&button('copy').disabled);
 await pick('newClass');check('单class导入立即反编译Java8代码',editor().getValue().includes('new-0')&&button('tree').textContent.includes('Sample.class'));
 await runCodeReviewSmoke(editor(),check);
 button('copy').click();await idle();check('复制代码与右侧内容一致',(await window.toolbox.clipboard.read())===editor().getValue());
 await pick('compareLeft');check('JAR仅展开顶层目录且保留原始文件名',Boolean(node('example'))&&!node('Sample.class'));
 await expand('example');await expand('deep');await click(node('Sample.class'));
 check('逐级展开后选择class只反编译所选文件',editor().getValue().includes('old-0')&&document.querySelector('.decompile__title').textContent.includes('Sample.class'));
 const cm=editor();cm.scrollTo(0,700);const beforeScroll=cm.getScrollInfo().top;
 await click(node('Sample$Inner.class'));check('内部类可独立查看',/class\s+(?:Sample[.$])?Inner/.test(editor().getValue())&&editor().getValue().includes('return 1;'));
 await click(node('Sample.class'));check('切回已查看文件保留滚动位置',editor().getScrollInfo().top>=beforeScroll-2);
 await pick('browserWar');await expand('WEB-INF');await expand('lib');await expand('library.jar');await expand('example');await expand('deep');await click(node('Sample.class'));
 check('WAR内嵌JAR可展开并显示其class',editor().getValue().includes('new-0')&&document.querySelector('.decompile__title').textContent.includes('library.jar!/'));
 await expand('nested');await expand('deeper.jar');
 const nestedHost=node('deeper.jar').nextElementSibling;
 const nestedExample=node('example',nestedHost);await click(nestedExample);await click(node('deep',nestedExample.nextElementSibling));await click(node('Other.class',nestedHost));
 check('多层内嵌JAR可以逐级展开查看',editor().getValue().includes('class Other'));
 await click(node('web.xml'));check('资源文件作为文本查看',editor().getValue()==='<web-app/>');
 await click(node('image.bin'));check('二进制文件明确提示不预览',editor().getValue().includes('二进制'));
 router.go('jar-compare');await sleep(80);router.go('java-decompile');await wait(()=>Boolean(button('pick')),'切回反编译');
 check('跨工具切换保留目录展开和当前代码',Boolean(node('Other.class'))&&editor().getValue().includes('二进制'));
 for(const key of ['malformed','invalidJar','notJava']){await pick(key);const popup=document.querySelector('[role="alertdialog"][open]');check(`${key}弹框且保留当前目录及代码`,Boolean(popup)&&Boolean(node('Other.class'))&&editor().getValue().includes('二进制'));popup?.querySelector('button').click();}
 await runDecompilePaneSmoke({router,check,node,click,editor,button,idle});
 for(const theme of ['light','dark']){setTheme(theme);await window.toolbox.smoke.viewport({width:1120,height:700});await sleep(120);
  await click(node('Sample.class'));check(`${theme}左右布局适应窄窗口且代码区可滚动`,document.body.scrollWidth<=innerWidth&&button('editor').clientHeight>=140&&editor().getScrollInfo().height>editor().getScrollInfo().clientHeight);
  document.querySelectorAll('.toast').forEach(n=>n.remove());await window.toolbox.smoke.capture(`java-decompile-${theme}`);
 }
 setTheme('light');await window.toolbox.smoke.viewport({width:1440,height:900});
 button('collapse').click();check('收起目录不改变当前代码',node('browser.war').getAttribute('aria-expanded')==='false'&&editor().getValue().includes('new-0'));
 button('clear').click();await idle();check('清空导入移除目录和代码',!node('browser.war')&&button('copy').disabled);
 button('undo').click();await idle();check('撤销清空可重新展开原WAR',Boolean(node('WEB-INF')));
 await pick('crossJarWar');await expand('WEB-INF');await expand('lib');await expand('caller-17.jar');await expand('example');await expand('deep');await click(node('Caller.class'));
 check('Java 17 caller 与 Java 8 helper 跨 JAR 方法引用可解析',editor().getValue().includes('!=')&&Boolean(document.querySelector('.decompile-linkable[title*="HelperFactory.make"]')));
 check('Java 运算符按源码显示，禁用 != 连字',getComputedStyle(button('editor').querySelector('.CodeMirror')).fontVariantLigatures==='none');
 const helperLink=[...button('editor').querySelectorAll('.decompile-linkable')].find(item=>item.title.includes('HelperFactory.make'));
 await clickLink(helperLink);check('从 JAR caller 跳转到另一 JAR 的静态方法声明',document.querySelector('.decompile__title').textContent.includes('helper-8.jar')&&editor().getValue().includes('static String make'));
 await button('history-back').click();await idle();check('左箭头回到静态方法调用处',document.querySelector('.decompile__title').textContent.includes('caller-17.jar')&&editor().getValue().includes('HelperFactory.make'));
 await button('history-forward').click();await idle();check('右箭头前进回静态方法声明',document.querySelector('.decompile__title').textContent.includes('helper-8.jar')&&editor().getValue().includes('static String make'));
 check('反编译专项未残留弹窗',!document.querySelector('[role="alertdialog"][open]'));
}
