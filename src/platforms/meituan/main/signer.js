import crypto from 'node:crypto';
import config from '../config.json' with { type: 'json' };
import { requestContext, sorted, entriesWithout, finishRequest } from '../../common/main/request.js';

export function prepareMeituanRequest(payload) {
  const ctx = requestContext(payload, config);
  const entries = entriesWithout(ctx, ['secret', 'sig']);
  const sortedEntries = sorted(entries).map((row) => ({ ...row, source: 'form' }));
  const signString = ctx.url.toString() + '?' + sortedEntries.map(({ key, value }) => key + '=' + value).join('&') + ctx.get('secret');
  const sign = crypto.createHash('md5').update(signString, 'utf8').digest('hex');
  return finishRequest(ctx, { form: [...entries, { key: 'sig', value: sign }], sign, signString, sortedEntries });
}
