import config from '../config.json' with { type: 'json' };
import { requestContext, jsonObject, finishRequest } from '../../common/main/request.js';

// The selected Youzan gateway endpoints authenticate with a manually supplied token.
export function prepareYouzanRequest(payload) {
  const ctx = requestContext(payload, config);
  jsonObject(ctx.logicalBody, true);
  return finishRequest(ctx, { query: ctx.active, sortedEntries: [] });
}
