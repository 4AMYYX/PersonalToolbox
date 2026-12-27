import crypto from 'node:crypto';
import config from '../config.json' with { type: 'json' };
import { requestContext, jsonObject, sorted, entriesWithout, finishRequest } from '../../common/main/request.js';

export function prepareAikucunRequest(payload, nonceFactory = () => crypto.randomUUID()) {
  const ctx = requestContext(payload, config);
  jsonObject(ctx.logicalBody, true);
  const nonce = nonceFactory();
  // This protocol explicitly includes appsecret in Query, matching ExpressApi.
  const entries = entriesWithout(ctx, ['sign', 'noncestr']);
  entries.push({ key: 'noncestr', value: nonce });
  const sortedEntries = sorted([...entries, { key: 'body', value: ctx.logicalBody }]).map((row) => ({ ...row, source: row.key === 'body' ? 'body' : 'query' }));
  const signString = sortedEntries.map(({ key, value }) => key + '=' + value).join('&');
  const sign = crypto.createHash('sha1').update(signString, 'utf8').digest('hex');
  return finishRequest(ctx, { query: [...entries, { key: 'sign', value: sign }], sign, signString, sortedEntries, computedValues: { nonce } });
}
