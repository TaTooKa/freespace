const assert = require('node:assert/strict');
const test = require('node:test');

const {
  leaveRemoteParty,
  flushPendingMember,
  publishMember,
} = require('./partySync');
const {
  isRemoteParty,
  readActivePartyCode,
  readMemberId,
  readPendingMember,
  getOrCreateMemberId,
  saveLocalParty,
  savePendingMember,
  setActivePartyCode,
  setRemoteParty,
} = require('./partyStorage');

function createLocalStorage() {
  const values = new Map();
  return {
    getItem(key) {
      return values.has(key) ? values.get(key) : null;
    },
    removeItem(key) {
      values.delete(key);
    },
    setItem(key, value) {
      values.set(key, String(value));
    },
  };
}

function createMember(id, name) {
  return {
    id,
    name,
    xp: [1, 2],
    stats: {
      intellect: 50,
      physique: 30,
      dexterity: 60,
      resolve: 40,
      subterfuge: 20,
    },
    state: 'IN CONTROL',
    health: 3,
    psyche: 5,
    resources: 2,
    arc: { name: '', progress: 0 },
    traits: [],
    vehicleModules: [],
    challenges: [],
  };
}

function createResponse(status, payload) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  };
}

test.afterEach(() => {
  delete global.window;
});

test('publishing retries CAS conflicts and retains other device slots', async () => {
  const memberA = createMember('MARA2X', 'Mara');
  const memberB = { ...createMember('SERA5K', 'Sera'), synced_at: 1763921077 };
  let serverParty = {
    version: 1,
    members: { SERA5K: memberB },
  };
  let updateCalls = 0;
  const localStorage = createLocalStorage();
  global.window = {
    localStorage,
    fetch: async (url, options) => {
      if (options.method === 'GET') {
        return createResponse(200, { party: serverParty });
      }
      updateCalls += 1;
      if (updateCalls === 1) {
        serverParty = { version: 2, members: { ...serverParty.members } };
        return createResponse(409, {
          error: 'version_conflict',
          party: serverParty,
        });
      }
      const mutation = JSON.parse(options.body);
      assert.equal(mutation.version, serverParty.version + 1);
      const updatedMember = {
        ...mutation.member,
        synced_at: 1763921080,
      };
      serverParty = {
        version: mutation.version,
        members: {
          ...serverParty.members,
          [mutation.memberId]: updatedMember,
        },
      };
      return createResponse(200, { party: serverParty });
    },
  };

  const result = await publishMember('DEMA42', 'MARA2X', memberA);
  assert.equal(result.pending, false);
  assert.equal(updateCalls, 2);
  assert.equal(result.party.members.MARA2X.name, 'Mara');
  assert.equal(result.party.members.SERA5K.name, 'Sera');
  assert.equal(isRemoteParty('DEMA42'), true);
  assert.equal(readPendingMember('DEMA42'), null);
});

test('failed publish queues the member and a later poll flushes it', async () => {
  const member = createMember('MARA2X', 'Mara');
  const currentParty = { version: 0, members: {} };
  const localStorage = createLocalStorage();
  global.window = {
    localStorage,
    fetch: async () => {
      throw new Error('offline');
    },
  };

  await assert.rejects(
    publishMember('DEMA42', 'MARA2X', member),
    /offline/
  );
  assert.equal(readPendingMember('DEMA42').memberId, 'MARA2X');

  global.window.fetch = async (url, options) => {
    const mutation = JSON.parse(options.body);
    const party = {
      version: mutation.version,
      members: {
        MARA2X: { ...mutation.member, synced_at: 1763921077 },
      },
    };
    return createResponse(200, { party });
  };
  const flushed = await flushPendingMember('DEMA42', currentParty);
  assert.equal(flushed.pending, false);
  assert.equal(flushed.party.members.MARA2X.synced_at, 1763921077);
  assert.equal(readPendingMember('DEMA42'), null);
});

test('invalid queued member data is rejected before syncing', () => {
  global.window = { localStorage: createLocalStorage() };
  assert.throws(
    () => savePendingMember('DEMA42', 'MARA2X', { id: 'MARA2X' }),
    /invalid/i
  );
});

test('leaving removes the online membership and local party data', async () => {
  const localStorage = createLocalStorage();
  global.window = {
    localStorage,
    crypto: { getRandomValues: (bytes) => bytes.fill(1) },
    fetch: async (url, options) => {
      const mutation = JSON.parse(options.body);
      assert.equal(mutation.action, 'leave');
      return createResponse(200, {
        party: { version: mutation.version, members: {} },
      });
    },
  };

  const memberId = getOrCreateMemberId('DEMA42');
  const member = createMember(memberId, 'Mara');
  const party = { version: 1, members: { [memberId]: member } };
  saveLocalParty('DEMA42', party);
  setRemoteParty('DEMA42', true);
  setActivePartyCode('DEMA42');
  savePendingMember('DEMA42', memberId, member);

  await leaveRemoteParty('DEMA42', memberId, party);

  assert.equal(isRemoteParty('DEMA42'), false);
  assert.equal(readPendingMember('DEMA42'), null);
  assert.equal(readActivePartyCode(), null);
  assert.equal(readMemberId('DEMA42'), null);
});
