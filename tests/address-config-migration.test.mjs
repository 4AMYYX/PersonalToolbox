import test from 'node:test';
import assert from 'node:assert/strict';
import { planAddressConfigMigration } from '../src/platforms/jd-sp-api/migration.js';

test('地址配置首次迁移只清理已批准的旧请求和凭据数据，保留其他本机设置', () => {
  const oldState = {
    settings: {
      theme: 'dark',
      jos: {
        api: 'listCarriers',
        domain: 'pre',
        drafts: { listCarriers: { method: 'GET', suffix: 'old', body: '{}' } },
        parameterConfig: { schemaVersion: 1 },
        addressConfig: { schemaVersion: 1 }
      }
    },
    credentials: { enc: 'safeStorage', data: 'encrypted-current-credentials' },
    credentialHistory: [{ id: 'credential-history-1' }],
    history: [{ id: 'request-history-1' }],
    meta: { createdAt: 1 }
  };

  const plan = planAddressConfigMigration(oldState);
  assert.equal(plan.required, true);
  assert.deepEqual(plan.next.settings.jos.drafts, {});
  assert.equal(plan.next.settings.jos.addressConfigMigrationVersion, 1);
  assert.deepEqual(plan.next.settings.jos.parameterConfig, { schemaVersion: 1 });
  assert.deepEqual(plan.next.settings.jos.addressConfig, { schemaVersion: 1 });
  assert.equal(plan.next.settings.theme, 'dark');
  assert.equal(plan.next.credentials, null);
  assert.deepEqual(plan.next.credentialHistory, []);
  assert.deepEqual(plan.next.history, []);
  assert.deepEqual(plan.next.meta, { createdAt: 1 });
  assert.deepEqual(oldState.history, [{ id: 'request-history-1' }], 'plan building does not mutate the loaded state');
});

test('地址配置迁移版本已完成时不会再次清理新数据', () => {
  const current = {
    settings: { jos: { addressConfigMigrationVersion: 1, drafts: { api: { overrides: { suffix: 'custom' } } } } },
    credentials: { token: 'new-token' },
    credentialHistory: [{ id: 'new-record' }],
    history: [{ id: 'new-history' }]
  };
  const plan = planAddressConfigMigration(current);
  assert.equal(plan.required, false);
  assert.equal(plan.next, current);
});
