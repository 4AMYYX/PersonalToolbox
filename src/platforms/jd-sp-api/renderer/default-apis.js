import { DEFAULT_ADDRESS_CONFIG, getConfiguredApis, getConfiguredEnvironments, JD_SP_API_ID, METHODS } from './address-config.js';

// Compatibility helpers for tooling that reads the shipped defaults.
export { METHODS };
export const APIS = getConfiguredApis(DEFAULT_ADDRESS_CONFIG, JD_SP_API_ID);
export const DOMAINS = Object.fromEntries(getConfiguredEnvironments(DEFAULT_ADDRESS_CONFIG, JD_SP_API_ID)
  .map(({ id, label, url }) => [id, { id, label, url }]));

export function getApi(id) {
  return APIS.find((api) => api.id === id);
}
