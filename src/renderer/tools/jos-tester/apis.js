import { DEFAULT_ADDRESS_CONFIG, getConfiguredApis, getConfiguredEnvironments, JD_SP_API_ID } from '../../../platforms/jd-sp-api/renderer/address-config.js';
import { METHODS } from '../../../platforms/jd-sp-api/renderer/default-apis.js';

// Compatibility exports for smoke scripts and older consumers. The settings
// page and live request UI resolve the persisted address config directly.
export { METHODS };
export const APIS = getConfiguredApis(DEFAULT_ADDRESS_CONFIG, JD_SP_API_ID);
export const DOMAINS = Object.fromEntries(getConfiguredEnvironments(DEFAULT_ADDRESS_CONFIG, JD_SP_API_ID)
  .map(({ id, label, url }) => [id, { id, label, url }]));

export function getApi(id) {
  return APIS.find((api) => api.id === id);
}
