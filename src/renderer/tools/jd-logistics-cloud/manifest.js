import { jdLogisticsCloudPlatform } from '../../../platforms/jd-logistics-cloud/renderer/manifest.js';
import { getLogisticsStore } from '../../../platforms/jd-logistics-cloud/renderer/store.js';
import { mountRequestWorkspace } from '../jos-tester/workspace.js';
import { toast } from '../../core/toast.js';

export default {
  id: 'jd-logistics-cloud', title: '京东物流云平台', group: '接口测试工具', order: 21,
  icon: 'cloud', brandMark: jdLogisticsCloudPlatform.brandMark, keepAlive: true,
  logoUrl: jdLogisticsCloudPlatform.logoUrl, entryLogoUrl: jdLogisticsCloudPlatform.logoUrl,
  description: '京东物流下单、打印数据与打印模板调试',
  keywords: ['京东物流', 'JDL', '云打印', 'ECAP', 'jdcloudprint'],
  async mount(container, ctx) {
    const platformStore = await getLogisticsStore((error) => toast(`物流云草稿保存失败：${error.message}`, { tone: 'error' }));
    let session = { headers: null, queriesByApi: {} };
    const cleanup = mountRequestWorkspace(container, {
      ...ctx, store: platformStore, requestStore: platformStore, platform: jdLogisticsCloudPlatform,
      parameterSession: { get: () => structuredClone(session), save: (rows) => { session.headers = structuredClone(rows); } }
    });
    const dispose = () => { cleanup(); return platformStore.flush(); };
    dispose.activate = cleanup.activate;
    dispose.deactivate = cleanup.deactivate;
    return dispose;
  }
};
