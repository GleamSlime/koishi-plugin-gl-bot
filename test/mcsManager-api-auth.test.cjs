const assert = require('node:assert/strict');
const { test } = require('node:test');

const { MCSManagerAPI } = require('../lib/mcsManager/api.js');

function createExpiredSessionHttp() {
  const calls = [];
  let session = 'expired';
  let token = 'old-token';

  const response = (status, data, headers = {}) => ({
    status,
    data,
    headers: { get: name => headers[name.toLowerCase()] ?? null },
  });

  const http = async (url, config = {}) => {
    const path = String(url);
    calls.push({ path, config, token: config.params?.token });

    if (path.endsWith('/auth/login')) {
      session = 'fresh';
      return response(
        200,
        { status: 200 },
        { 'set-cookie': 'session=fresh; Path=/' },
      );
    }

    if (path.endsWith('/auth')) {
      token = 'new-token';
      return response(200, { data: { token } });
    }

    if (path.includes('/service/remote_service_instances')) {
      if (!config.headers?.cookie?.includes('session=fresh')) {
        const error = new Error('Forbidden');
        error.response = response(403, 'Forbidden');
        throw error;
      }
      return response(200, { data: { data: [] } });
    }

    throw new Error(`unexpected request: ${path}`);
  };

  return { http, calls, getSession: () => session };
}

test('panel request re-authenticates once after session expires', async () => {
  const fake = createExpiredSessionHttp();
  const api = new MCSManagerAPI(
    fake.http,
    'https://panel.example/api',
    'session=expired',
    'admin',
    'password',
  );
  api.userInfo = { token: 'old-token' };

  const instances = await api.getServiceRemoteInstanceList('daemon-1');

  assert.deepEqual(instances, []);
  assert.equal(
    fake.calls.filter(call => call.path.endsWith('/auth/login')).length,
    1,
  );
  assert.equal(
    fake.calls.filter(call => call.path.endsWith('/auth')).length,
    1,
  );

  const listCalls = fake.calls.filter(call =>
    call.path.includes('/service/remote_service_instances'),
  );
  assert.equal(listCalls.length, 2);
  assert.equal(listCalls[1].token, 'new-token');
  assert.match(listCalls[1].config.headers.cookie, /session=fresh/);
});

test('panel request with validateStatus also retries a returned 403', async () => {
  const calls = [];
  const response = (status, data) => ({
    status,
    data,
    headers: { get: () => null },
  });
  const http = async (url, config = {}) => {
    const path = String(url);
    calls.push({ path, config });
    if (path.endsWith('/auth/login')) {
      return response(200, {});
    }
    if (path.endsWith('/auth')) {
      return response(200, { data: { token: 'new-token' } });
    }
    if (path.endsWith('/files/list')) {
      if (config.headers?.cookie !== 'session=fresh') {
        return response(403, 'Forbidden');
      }
      return response(200, { data: { items: [] } });
    }
    throw new Error(`unexpected request: ${path}`);
  };
  const originalLogin = MCSManagerAPI.prototype.login;
  MCSManagerAPI.prototype.login = async function () {
    this.authCookie = 'session=fresh';
    this.username = 'admin';
    this.password = 'password';
    return true;
  };

  try {
    const api = new MCSManagerAPI(
      http,
      'https://panel.example/api',
      'session=expired',
      'admin',
      'password',
    );
    api.userInfo = { token: 'old-token' };
    const files = await api.listFiles('daemon-1', 'instance-1', '/config');
    assert.deepEqual(files, []);
    assert.equal(
      calls.filter(call => call.path.endsWith('/files/list')).length,
      2,
    );
    assert.equal(calls.at(-1).config.params.token, 'new-token');
  } finally {
    MCSManagerAPI.prototype.login = originalLogin;
  }
});
