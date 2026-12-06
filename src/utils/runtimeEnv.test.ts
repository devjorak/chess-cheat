import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPhoneJoinUrl,
  isStaticGitHubPagesHost,
  resolveApiUrl,
  resolveWsUrl,
  validateBackendServerUrl,
} from './runtimeEnv';

test('validateBackendServerUrl accepts http/https and rejects unsafe schemes', () => {
  assert.deepEqual(validateBackendServerUrl(''), { valid: true, normalizedUrl: '' });
  assert.deepEqual(validateBackendServerUrl('https://my-chess.onrender.com/'), {
    valid: true,
    normalizedUrl: 'https://my-chess.onrender.com',
  });
  assert.deepEqual(validateBackendServerUrl('http://192.168.1.42:3000'), {
    valid: true,
    normalizedUrl: 'http://192.168.1.42:3000',
  });

  const jsResult = validateBackendServerUrl('javascript:alert(1)');
  assert.equal(jsResult.valid, false);

  const dataResult = validateBackendServerUrl('data:text/html,hello');
  assert.equal(dataResult.valid, false);

  const garbageResult = validateBackendServerUrl('not a url');
  assert.equal(garbageResult.valid, false);
});

test('resolveApiUrl and resolveWsUrl rewrite custom backend origins accurately', () => {
  assert.equal(resolveApiUrl('/api/health', ''), '/api/health');
  assert.equal(
    resolveApiUrl('/api/health', 'https://lens.example.com/'),
    'https://lens.example.com/api/health'
  );
  assert.equal(
    resolveWsUrl('/ws/ar', 'https://lens.example.com/'),
    'wss://lens.example.com/ws/ar'
  );
  assert.equal(
    resolveWsUrl('/ws/ar', 'http://192.168.1.10:3000'),
    'ws://192.168.1.10:3000/ws/ar'
  );
});

test('buildPhoneJoinUrl preserves GitHub Pages repo subpaths and attaches room + backend', () => {
  const url = buildPhoneJoinUrl(
    'https://alice.github.io/chesslens/',
    'AR9K2P',
    'https://chesslens-api.onrender.com'
  );
  assert.equal(
    url,
    'https://alice.github.io/chesslens/?mode=phone&room=AR9K2P&backend=https%3A%2F%2Fchesslens-api.onrender.com'
  );
  assert.equal(isStaticGitHubPagesHost('alice.github.io'), true);
  assert.equal(isStaticGitHubPagesHost('localhost'), false);
});
