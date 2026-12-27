import crypto from 'node:crypto';
import config from '../config.json' with { type: 'json' };
import { requestContext, sorted, entriesWithout, finishRequest } from '../../common/main/request.js';

export function preparePinduoduoRequest(payload) {
  const ctx = requestContext(payload, config);
  const entries = entriesWithout(ctx, ['secret', 'sign']).filter(({ value }) => value.length > 0);
  const sortedEntries = sorted(entries).map((row) => ({ ...row, source: 'query' }));
  const secret = ctx.get('secret');
  const signString = secret + sortedEntries.map(({ key, value }) => key + value).join('') + secret;
  const sign = crypto.createHash('md5').update(signString, 'utf8').digest('hex').toUpperCase();
  return finishRequest(ctx, { query: [...entries, { key: 'sign', value: sign }], sign, signString, sortedEntries });
}
