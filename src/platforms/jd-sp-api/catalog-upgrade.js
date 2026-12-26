import defaults from './address-config.json' with { type: 'json' };

/** Add the new built-in once without resetting credentials, drafts or custom APIs. */
export function upgradeJdCatalog(settings = {}) {
  if (settings.jos?.patchWaybillCatalogVersion >= 1) return settings;
  const next = structuredClone(settings);
  next.jos ||= {};
  const apis = next.jos.addressConfig?.platforms?.['jd-sp-api']?.apis;
  if (apis && !Object.hasOwn(apis, 'patchWaybill')) {
    const result = {};
    for (const [key, value] of Object.entries(apis)) {
      if (key === 'listContractCarrierOutlets' && !Object.hasOwn(result, 'patchWaybill')) {
        result.patchWaybill = structuredClone(defaults.platforms['jd-sp-api'].apis.patchWaybill);
      }
      result[key] = value;
      if (key === 'batchPostWaybillPrintData' && !Object.hasOwn(result, 'patchWaybill')) {
        result.patchWaybill = structuredClone(defaults.platforms['jd-sp-api'].apis.patchWaybill);
      }
    }
    result.patchWaybill ||= structuredClone(defaults.platforms['jd-sp-api'].apis.patchWaybill);
    next.jos.addressConfig.platforms['jd-sp-api'].apis = result;
  }
  next.jos.patchWaybillCatalogVersion = 1;
  return next;
}
