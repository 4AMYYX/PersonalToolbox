import { mountRequestWorkspace } from './workspace.js';
import { jdSpApiPlatform } from '../../../platforms/jd-sp-api/renderer/manifest.js';

export default {
  id: 'jos-tester',
  title: '京东 SP-API 平台',
  group: '接口测试工具',
  icon: 'zap',
  logoUrl: jdSpApiPlatform.logoUrl,
  entryLogoUrl: jdSpApiPlatform.logoUrl,
  order: 20,
  description: '京东 SP-API 平台通用请求调试，支持接口选择、签名和预发环境验证',
  keywords: ['京东', 'jd', 'jos', 'sp-api', 'SP平台', '运单', '接口', '签名', 'waybill'],
  keepAlive: true,
  mount: mountRequestWorkspace
};
