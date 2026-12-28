import { h } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { environmentSettingsCard } from '../settings/environment.js';

export default {
  id: 'environment',
  title: '环境变量',
  group: '环境管理',
  icon: 'sliders',
  order: 890,
  description: '管理环境、普通变量与敏感密钥',
  keywords: ['环境变量', '密钥', '参数', 'environment'],
  mount(container) {
    container.appendChild(h('div', { class: 'page settings-page' },
      h('header', { class: 'page-head' }, h('div', { class: 'page-head__main' },
        h('span', { class: 'page-head__icon' }, icon('sliders', 20)),
        h('div', {}, h('h1', { text: '环境变量' }), h('p', { text: '管理当前环境及可在工具中引用的变量和密钥。' })))),
      environmentSettingsCard()));
  }
};
