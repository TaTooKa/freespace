const assert = require('node:assert/strict');
const test = require('node:test');

const {
  createPublicMemberSnapshot,
  exportPartySnapshot,
  getLocalParty,
  importPartySnapshot,
  isRemoteParty,
  listLocalPartyCodes,
  parsePartySnapshot,
  readPendingMember,
  savePendingMember,
  saveLocalParty,
  setRemoteParty,
} = require('./partyStorage');

function createLocalStorage(initialValues = {}) {
  const values = new Map(Object.entries(initialValues));

  return {
    get length() {
      return values.size;
    },
    getItem(key) {
      return values.has(key) ? values.get(key) : null;
    },
    key(index) {
      return Array.from(values.keys())[index] || null;
    },
    removeItem(key) {
      values.delete(key);
    },
    setItem(key, value) {
      values.set(key, String(value));
    },
  };
}

const party = {
  version: 0,
  members: {
    MARA2X: {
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
    },
  },
};

test.afterEach(() => {
  delete global.window;
});

test('public snapshot contains bounded character data but excludes private notes', () => {
  const snapshot = createPublicMemberSnapshot(
    {
      character: {
        name: 'Mara',
        xpCurrent: '12',
        xpTotal: '20',
        intellect: '50',
        physique: '30',
        dexterity: '60',
        resolve: '40',
        subterfuge: '20',
        state: 'inABadSpot',
        health: '0',
        psyche: '5',
        resources: '2',
        characterArc: 'Revenge',
        notes: 'private equipment and notes',
      },
      traits: { skillAcePilot: true, vehicleModuleShields: true },
      challenges: [
        {
          name: 'Older',
          progress: 20,
          rank: 'short',
          state: 'active',
          lastProgressedAt: 10,
        },
        {
          name: 'Latest',
          progress: 40,
          rank: 'medium',
          state: 'active',
          crew: true,
          lastProgressedAt: 20,
        },
        {
          name: 'Middle',
          progress: 30,
          rank: 'long',
          state: 'active',
          lastProgressedAt: 15,
        },
        {
          name: 'Oldest',
          progress: 10,
          rank: 'short',
          state: 'active',
          lastProgressedAt: 5,
        },
        {
          name: 'Finished',
          rank: 'short',
          progress: 99,
          state: 'fulfilled',
          crew: false,
        },
      ],
    },
    'MARA2X',
    {
      skill: [{ name: 'AcePilot', title: 'ACE PILOT' }],
      gear: [],
      vehicleModule: [{ name: 'Shields', title: 'SHIELDS' }],
    }
  );

  assert.equal(snapshot.name, 'Mara');
  assert.equal(snapshot.state, 'IN A BAD SPOT');
  assert.equal(snapshot.health, 0);
  assert.deepEqual(snapshot.traits, ['ACE PILOT', 'SHIELDS']);
  assert.deepEqual(snapshot.vehicleModules, ['SHIELDS']);
  assert.deepEqual(
    snapshot.challenges.map(({ name, crew }) => ({ name, crew })),
    [
      { name: 'Latest', crew: true },
      { name: 'Middle', crew: false },
      { name: 'Older', crew: false },
    ]
  );
  assert.equal(JSON.stringify(snapshot).includes('private equipment and notes'), false);
});

test('party snapshots validate and import/export round-trip using a code-keyed local copy', () => {
  const localStorage = createLocalStorage();
  global.window = { localStorage };

  const exported = exportPartySnapshot('DEMA42', party);
  assert.deepEqual(parsePartySnapshot(exported), {
    code: 'DEMA42',
    party,
  });
  assert.equal(importPartySnapshot(exported), 'DEMA42');
  assert.deepEqual(getLocalParty('DEMA42'), party);
  assert.deepEqual(listLocalPartyCodes(), ['DEMA42']);

  assert.throws(() => importPartySnapshot(exported), /already exists/i);
  assert.equal(importPartySnapshot(exported, true), 'DEMA42');
  assert.equal(localStorage.getItem('fs.party.active'), 'DEMA42');
});

test('invalid party data is rejected without touching local storage', () => {
  const localStorage = createLocalStorage();
  global.window = { localStorage };

  assert.throws(() => saveLocalParty('INVALID', party), /party codes/i);
  assert.throws(
    () => importPartySnapshot({ code: 'DEMA42', version: 0, members: { MARA2X: {} } }),
    /valid party snapshot/i
  );
  assert.equal(localStorage.getItem('fs.party.DEMA42'), null);
});

test('imported party members cannot retain private or unrecognized fields', () => {
  const snapshot = exportPartySnapshot('DEMA42', party);
  snapshot.members.MARA2X.notes = 'should not be stored in public snapshots';

  assert.throws(() => parsePartySnapshot(snapshot), /valid party snapshot/i);

  const privateStat = exportPartySnapshot('DEMA42', party);
  privateStat.members.MARA2X.stats.notes = 'private';
  assert.throws(() => parsePartySnapshot(privateStat), /valid party snapshot/i);
});

test('import can replace a corrupt same-code snapshot after explicit confirmation', () => {
  const localStorage = createLocalStorage({ 'fs.party.DEMA42': '{bad json' });
  global.window = { localStorage };

  assert.equal(importPartySnapshot(exportPartySnapshot('DEMA42', party), true), 'DEMA42');
  assert.deepEqual(getLocalParty('DEMA42'), party);
});

test('remote member timestamps validate and local imports clear remote retry state', () => {
  const localStorage = createLocalStorage();
  global.window = { localStorage };
  const remoteParty = JSON.parse(JSON.stringify(party));
  remoteParty.members.MARA2X.synced_at = 1763921077;
  assert.equal(saveLocalParty('DEMA42', remoteParty), undefined);
  assert.equal(getLocalParty('DEMA42').members.MARA2X.synced_at, 1763921077);

  const pendingMember = JSON.parse(JSON.stringify(party.members.MARA2X));
  savePendingMember('DEMA42', 'MARA2X', pendingMember);
  assert.equal(readPendingMember('DEMA42').memberId, 'MARA2X');
  setRemoteParty('DEMA42', true);
  importPartySnapshot(exportPartySnapshot('DEMA42', party), true);

  assert.equal(isRemoteParty('DEMA42'), false);
  assert.equal(readPendingMember('DEMA42'), null);
});

test('a fully populated six-member snapshot stays within the planned size bound', () => {
  const memberIds = ['MARA2X', 'SERA5K', 'TARA2Q', 'BETA3V', 'KYR4XZ', 'ZARA6P'];
  const fullParty = { version: 0, members: {} };

  memberIds.forEach((memberId, memberIndex) => {
    const member = JSON.parse(JSON.stringify(party.members.MARA2X));
    member.id = memberId;
    member.name = `Member ${memberIndex + 1}`;
    member.traits = Array.from({ length: 12 }, (_, index) => `TRAIT ${index + 1}`);
    member.vehicleModules = Array.from(
      { length: 10 },
      (_, index) => `MODULE ${memberIndex * 10 + index + 1}`
    );
    member.challenges = Array.from({ length: 3 }, (_, index) => ({
      name: `Challenge ${index + 1}`,
      rank: 'MEDIUM',
      progress: 25 + index * 10,
      state: 'ACTIVE',
      crew: index === 0,
    }));
    fullParty.members[memberId] = member;
  });

  const serialized = JSON.stringify(exportPartySnapshot('DEMA42', fullParty));
  assert.equal(Object.keys(fullParty.members).length, 6);
  assert.equal(
    Object.values(fullParty.members).reduce(
      (count, member) => count + member.vehicleModules.length,
      0
    ),
    60
  );
  assert.ok(Buffer.byteLength(serialized, 'utf8') < 12 * 1024);
});
