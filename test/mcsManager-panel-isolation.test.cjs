const assert = require('node:assert/strict');
const { test } = require('node:test');

const { MCSManagerPanel } = require('../lib/mcsManager/panel.js');

test('one remote node failure does not skip the remaining nodes', async () => {
  const requested = [];
  const panel = Object.create(MCSManagerPanel.prototype);
  panel.config = {
    mcManagerRemotes: [
      { uuid: 'remote-broken', available: true, mcManagerKey: 'key-1' },
      { uuid: 'remote-healthy', available: true, mcManagerKey: 'key-2' },
    ],
  };
  panel.api = {
    async getServiceRemoteInstanceList(uuid) {
      requested.push(uuid);
      if (uuid === 'remote-broken') throw new Error('Forbidden');
      return [];
    },
  };

  const remotes = await panel.handleRemoteServices(false);

  assert.deepEqual(requested, ['remote-broken', 'remote-healthy']);
  assert.deepEqual(
    remotes.map(remote => remote.uuid),
    ['remote-healthy'],
  );
});

test('failed instance refresh still rebuilds unhealthy streams from cached remotes', async () => {
  let createCalls = 0;
  const instance = {
    cfg: {
      instanceUuid: 'instance-1',
      status: 3,
      config: { nickname: '农场物语' },
    },
    async createQueQiao() {},
  };
  const remote = { uuid: 'remote-1', instances: [instance] };
  const panel = Object.create(MCSManagerPanel.prototype);
  panel.remotes = [remote];
  panel.handleRemoteServices = async () => [];
  panel.createMCSManagerConnection = async () => {
    createCalls++;
  };

  await panel.checkRemoteConnections();

  assert.equal(createCalls, 1);
});
