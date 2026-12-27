import config from '../config.json' with { type: 'json' };
import { requestContext, jsonObject, finishRequest } from '../../common/main/request.js';

// These WeChat Channels endpoints use access_token, not an invented local hash.
export function prepareWeixinRequest(payload) {
  const ctx = requestContext(payload, config);
  jsonObject(ctx.logicalBody, true);
  const query = ctx.active;
  return finishRequest(ctx, { query, sortedEntries: [] });
}
