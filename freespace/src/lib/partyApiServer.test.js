const assert = require('node:assert/strict');
const test = require('node:test');

const { CAS_SCRIPT, createHandler } = require('../../api/party');

const MEMBER_A = {
  id: 'MARA2X',
  name: 'Mara',
  xp: [12, 20],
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
  arc: { name: 'Revenge', progress: 12 },
  traits: ['ACE PILOT'],
  vehicleModules: [],
  challenges: [],
};

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function encodeStoredParty(party) {
  const members = {};
  Object.keys(party.members).forEach((memberId) => {
    const member = { ...party.members[memberId] };
    const synced_at = member.synced_at;
    delete member.synced_at;
    members[memberId] = { snapshot: JSON.stringify(member), synced_at };
  });
  if (Object.keys(members).length === 0) {
    members.__empty = true;
  }
  return JSON.stringify({ version: party.version, members });
}

function decodeStoredParty(raw) {
  const stored = JSON.parse(raw);
  const members = {};
  Object.keys(stored.members).forEach((memberId) => {
    if (memberId === '__empty' && stored.members[memberId] === true) {
      return;
    }
    const slot = stored.members[memberId];
    members[memberId] = {
      ...JSON.parse(slot.snapshot),
      synced_at: slot.synced_at,
    };
  });
  return { version: stored.version, members };
}

function createRedis() {
  const values = new Map();
  let lastTtl = null;
  return {
    values,
    get lastTtl() {
      return lastTtl;
    },
    async get(key) {
      return values.get(key) || null;
    },
    async eval(script, keys, args) {
      assert.equal(script, CAS_SCRIPT);
      const [action, memberId, version, memberJson, syncedAt, ttl, maxBytes, maxMembers] =
        args;
      const key = keys[0];
      const raw = values.get(key);
      if (action === 'create') {
        if (raw) {
          return [2, raw];
        }
        const member = JSON.parse(memberJson);
        member.synced_at = Number(syncedAt);
        const party = { version: 0, members: { [memberId]: member } };
        const encoded = JSON.stringify(party);
        if (Buffer.byteLength(encoded, 'utf8') > Number(maxBytes)) {
          return [-3, ''];
        }
        const stored = encodeStoredParty(party);
        values.set(key, stored);
        lastTtl = Number(ttl);
        return [1, stored];
      }
      if (!raw) {
        return [-1, ''];
      }

      const party = decodeStoredParty(raw);
      if (Number(version) !== party.version + 1) {
        return [0, raw];
      }
      if (action === 'update') {
        if (!party.members[memberId] &&
            Object.keys(party.members).length >= Number(maxMembers)) {
          return [-2, raw];
        }
        const member = JSON.parse(memberJson);
        member.synced_at = Number(syncedAt);
        party.members[memberId] = member;
      } else {
        delete party.members[memberId];
      }
      party.version = Number(version);
      const encoded = JSON.stringify(party);
      if (Buffer.byteLength(encoded, 'utf8') > Number(maxBytes)) {
        return [-3, raw];
      }
      const stored = encodeStoredParty(party);
      values.set(key, stored);
      lastTtl = Number(ttl);
      return [1, stored];
    },
  };
}

function createResponse() {
  return {
    headers: {},
    setHeader(name, value) {
      this.headers[name.toLowerCase()] = value;
    },
    status(status) {
      this.statusCode = status;
      return this;
    },
    json(value) {
      this.body = value;
      return this;
    },
  };
}

async function request(handler, method, url, body) {
  const res = createResponse();
  await handler({ method, url, body }, res);
  assert.equal(res.headers['cache-control'], 'no-store, max-age=0');
  return res;
}

test('create and GET responses use server timestamps, TTL, and no-store headers', async () => {
  const redis = createRedis();
  const handler = createHandler(() => redis, () => 1763921077000);
  const before = await request(handler, 'GET', '/api/party?code=DEMA42');
  assert.equal(before.statusCode, 404);
  assert.equal(before.body.error, 'party_not_found');

  const created = await request(handler, 'POST', '/api/party', {
    action: 'create',
    code: 'DEMA42',
    memberId: MEMBER_A.id,
    version: 0,
    member: MEMBER_A,
  });
  assert.equal(created.statusCode, 200);
  assert.equal(created.body.party.members.MARA2X.synced_at, 1763921077);
  assert.equal(redis.lastTtl, 60 * 60 * 24 * 60);

  const fetched = await request(handler, 'GET', '/api/party?code=DEMA42');
  assert.equal(fetched.statusCode, 200);
  assert.deepEqual(fetched.body.party, created.body.party);
});

test('CAS conflicts retry without overwriting another member slot', async () => {
  const redis = createRedis();
  let clock = 1763921077000;
  const handler = createHandler(() => redis, () => clock);
  await request(handler, 'POST', '/api/party', {
    action: 'create',
    code: 'DEMA42',
    memberId: MEMBER_A.id,
    version: 0,
    member: MEMBER_A,
  });

  const updatedA = { ...MEMBER_A, name: 'Mara Updated' };
  clock += 1000;
  const firstWrite = await request(handler, 'POST', '/api/party', {
    action: 'update',
    code: 'DEMA42',
    memberId: MEMBER_A.id,
    version: 1,
    member: updatedA,
  });
  assert.equal(firstWrite.body.party.version, 1);

  const memberB = { ...MEMBER_A, id: 'SERA5K', name: 'Sera' };
  clock += 1000;
  const secondWrite = await request(handler, 'POST', '/api/party', {
    action: 'update',
    code: 'DEMA42',
    memberId: memberB.id,
    version: 2,
    member: memberB,
  });
  assert.equal(secondWrite.body.party.version, 2);

  const conflict = await request(handler, 'POST', '/api/party', {
    action: 'update',
    code: 'DEMA42',
    memberId: MEMBER_A.id,
    version: 2,
    member: updatedA,
  });
  assert.equal(conflict.statusCode, 409);
  assert.equal(conflict.body.party.members.SERA5K.name, 'Sera');

  clock += 1000;
  const retry = await request(handler, 'POST', '/api/party', {
    action: 'update',
    code: 'DEMA42',
    memberId: MEMBER_A.id,
    version: 3,
    member: updatedA,
  });
  assert.equal(retry.statusCode, 200);
  assert.equal(retry.body.party.members.MARA2X.name, 'Mara Updated');
  assert.equal(retry.body.party.members.SERA5K.name, 'Sera');
  assert.equal(retry.body.party.members.MARA2X.synced_at, 1763921080);
});

test('leave removes only the requested member slot', async () => {
  const redis = createRedis();
  const handler = createHandler(() => redis, () => 1763921077000);
  await request(handler, 'POST', '/api/party', {
    action: 'create',
    code: 'DEMA42',
    memberId: MEMBER_A.id,
    version: 0,
    member: MEMBER_A,
  });
  const memberB = { ...MEMBER_A, id: 'SERA5K', name: 'Sera' };
  await request(handler, 'POST', '/api/party', {
    action: 'update',
    code: 'DEMA42',
    memberId: memberB.id,
    version: 1,
    member: memberB,
  });

  const left = await request(handler, 'POST', '/api/party', {
    action: 'leave',
    code: 'DEMA42',
    memberId: MEMBER_A.id,
    version: 2,
  });
  assert.equal(left.statusCode, 200);
  assert.deepEqual(Object.keys(left.body.party.members), ['SERA5K']);

  const lastLeft = await request(handler, 'POST', '/api/party', {
    action: 'leave',
    code: 'DEMA42',
    memberId: 'SERA5K',
    version: 3,
  });
  assert.equal(lastLeft.statusCode, 200);
  assert.deepEqual(lastLeft.body.party.members, {});
  const emptyParty = await request(handler, 'GET', '/api/party?code=DEMA42');
  assert.equal(emptyParty.statusCode, 200);
  assert.deepEqual(emptyParty.body.party.members, {});
});

test('empty arrays from previously stored Lua member maps remain readable', async () => {
  const redis = createRedis();
  redis.values.set(
    'freespace:party:DEMA42',
    JSON.stringify({ version: 5, members: [] })
  );
  const handler = createHandler(() => redis);
  const response = await request(handler, 'GET', '/api/party?code=DEMA42');
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body.party, { version: 5, members: {} });
});

test('invalid input, unsupported methods, and Redis failures are explicit', async () => {
  const redis = createRedis();
  const handler = createHandler(() => redis);
  const invalidCode = await request(handler, 'GET', '/api/party?code=bad');
  assert.equal(invalidCode.statusCode, 400);

  const invalidMember = await request(handler, 'POST', '/api/party', {
    action: 'create',
    code: 'DEMA42',
    memberId: MEMBER_A.id,
    version: 0,
    member: { ...MEMBER_A, notes: 'private' },
  });
  assert.equal(invalidMember.statusCode, 400);
  assert.equal(invalidMember.body.error, 'invalid_member');

  const unsupported = await request(handler, 'DELETE', '/api/party');
  assert.equal(unsupported.statusCode, 405);
  assert.equal(unsupported.headers.allow, 'GET, POST');

  const failedHandler = createHandler(() => ({
    get: async () => {
      throw new Error('not connected');
    },
    eval: async () => {
      throw new Error('not connected');
    },
  }));
  const unavailable = await request(
    failedHandler,
    'GET',
    '/api/party?code=DEMA42'
  );
  assert.equal(unavailable.statusCode, 503);
  assert.equal(unavailable.body.error, 'party_service_unavailable');
});

test('create collisions do not overwrite existing data', async () => {
  const redis = createRedis();
  const handler = createHandler(() => redis, () => 1763921077000);
  await request(handler, 'POST', '/api/party', {
    action: 'create',
    code: 'DEMA42',
    memberId: MEMBER_A.id,
    version: 0,
    member: MEMBER_A,
  });
  const existing = clone(JSON.parse(redis.values.get('freespace:party:DEMA42')));
  const collision = await request(handler, 'POST', '/api/party', {
    action: 'create',
    code: 'DEMA42',
    memberId: 'SERA5K',
    version: 0,
    member: { ...MEMBER_A, id: 'SERA5K' },
  });
  assert.equal(collision.statusCode, 409);
  assert.deepEqual(
    JSON.parse(redis.values.get('freespace:party:DEMA42')),
    existing
  );
});

test('party-size limit rejects a write without changing the saved party', async () => {
  const redis = createRedis();
  const handler = createHandler(() => redis, () => 1763921077000);
  const largeMember = (id) => ({
    ...MEMBER_A,
    id,
    traits: Array.from({ length: 60 }, () => 'T'.repeat(80)),
    vehicleModules: Array.from({ length: 24 }, () => 'M'.repeat(80)),
  });
  const created = await request(handler, 'POST', '/api/party', {
    action: 'create',
    code: 'DEMA42',
    memberId: 'MARA2X',
    version: 0,
    member: largeMember('MARA2X'),
  });
  assert.equal(created.statusCode, 200);
  const before = redis.values.get('freespace:party:DEMA42');

  const rejected = await request(handler, 'POST', '/api/party', {
    action: 'update',
    code: 'DEMA42',
    memberId: 'SERA5K',
    version: 1,
    member: largeMember('SERA5K'),
  });
  assert.equal(rejected.statusCode, 413);
  assert.equal(rejected.body.error, 'party_too_large');
  assert.equal(redis.values.get('freespace:party:DEMA42'), before);
});
