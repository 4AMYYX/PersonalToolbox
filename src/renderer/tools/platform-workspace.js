import { mountRequestWorkspace } from './jos-tester/workspace.js';
import { getPlatformStore } from '../../platforms/common/renderer/store.js';
import { toast } from '../core/toast.js';

export function platformTool(platform, order) {
  return {
    id: platform.id, title: platform.name, group: '接口测试工具', order, icon: 'cloud', keepAlive: true,
    logoUrl: platform.logoUrl,
    description: `${platform.name}模板和网点接口调试`, keywords: [platform.id, platform.name, '模板', '网点'],
    async mount(container, ctx) {
      const store = await getPlatformStore(platform.id, (error) => toast(`平台草稿保存失败：${error.message}`, { tone: 'error' }));
      let session = { headers: null, queriesByApi: {} };
      const cleanup = mountRequestWorkspace(container, {
        ...ctx, store, requestStore: store, platform,
        parameterSession: { get: () => structuredClone(session), save: (rows) => { session.headers = structuredClone(rows); } }
      });
      const dispose = () => { cleanup(); return store.flush(); };
      dispose.activate = cleanup.activate; dispose.deactivate = cleanup.deactivate;
      return dispose;
    }
  };
}
