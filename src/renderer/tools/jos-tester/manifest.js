import { mountJosTester } from './view.js';

export default {
  id: 'jos-tester',
  title: '京东无界接口',
  group: '接口调试',
  icon: 'zap',
  order: 20,
  shortcut: 2,
  description: 'JOS / SP-API 签名调试，运单号与打印数据接口开箱即用',
  keywords: ['京东', 'jd', 'jos', 'sp-api', '运单', '接口', '签名', 'waybill'],
  mount: mountJosTester
};
