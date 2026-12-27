import { jdLogisticsCloudPlatform as platform } from '../../src/platforms/jd-logistics-cloud/renderer/manifest.js';

export function logisticsPayload(overrides = {}) {
  const values = { token: 'token +中文', appKey: 'app-key', secret: 'test-secret', timestamp: '2026-12-28 02:00:00' };
  const resolved = platform.parameterConfig.resolve(platform.parameterConfig.default, 'getTemplates');
  return {
    platformId: platform.id, apiId: 'getTemplates', method: 'POST', urlBase: 'https://uat-api.jdl.com/cloud/print/getTemplates',
    headerRows: [], queryRows: resolved.queryConfig.map((row) => ({ ...row, kind: row.fieldId, enabled: !row.ignoreByDefault, value: values[row.fieldId] ?? row.defaultValue })),
    body: '[\n  {"remark":"中文 + &","count":1}\n]\n', contentType: resolved.contentType,
    sentAt: 1806343200000, ...overrides
  };
}
