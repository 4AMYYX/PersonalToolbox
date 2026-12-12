import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { resolveAppResourcePath } from '../src/main/app-resource-path.js';

const roots = {
  renderer: path.resolve('src/renderer'),
  platforms: path.resolve('src/platforms'),
  shared: path.resolve('src/shared')
};

test('app resources resolve within renderer, platform, and shared source roots', () => {
  assert.equal(resolveAppResourcePath('/app.js', roots), path.join(roots.renderer, 'app.js'));
  assert.equal(
    resolveAppResourcePath('/platforms/jd-sp-api/address-config.json', roots),
    path.join(roots.platforms, 'jd-sp-api', 'address-config.json')
  );
  assert.equal(
    resolveAppResourcePath('/shared/http-methods.js', roots),
    path.join(roots.shared, 'http-methods.js')
  );
});

test('app resource mapping rejects traversal from every exposed root', () => {
  assert.equal(resolveAppResourcePath('/platforms/../shared/http-methods.js', roots), null);
  assert.equal(resolveAppResourcePath('/shared/../../main/ipc/store.js', roots), null);
  assert.equal(resolveAppResourcePath('/%2e%2e/main/ipc/store.js', roots), null);
  assert.equal(resolveAppResourcePath('/platforms/%2e%2e/%2e%2e/main/index.js', roots), null);
  assert.equal(resolveAppResourcePath('/%E0%A4%A', roots), null);
});
