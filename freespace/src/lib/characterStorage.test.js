const assert = require('node:assert/strict');
const test = require('node:test');

const storage = require('./characterStorage');

function createLocalStorage(initialValues = {}) {
  const values = new Map(Object.entries(initialValues));

  return {
    clear() {
      values.clear();
    },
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

test.afterEach(() => {
  delete global.window;
  storage.clearStorageErrors();
});

test('missing character data uses defaults and challenge collections use arrays', () => {
  global.window = { localStorage: createLocalStorage() };

  assert.equal(storage.loadCharacter().state, 'inControl');
  assert.deepEqual(storage.loadTraits(), {
    'trait-toggle': 'toggleVisibilityAll',
  });
  assert.deepEqual(storage.loadChallenges(), [
    {
      name: '',
      progress: 1,
      rank: 'short',
      state: 'active',
      indent: 0,
      minimized: false,
      characterArc: false,
      crew: false,
      lastProgressedAt: 0,
    },
  ]);
  assert.deepEqual(storage.loadArchivedChallenges(), []);
  assert.equal(storage.loadCharacterArcProgress(), '0');
});

test('server-side reads are safe and writes report that storage is unavailable', () => {
  delete global.window;

  assert.equal(storage.loadCharacter().state, 'inControl');
  assert.equal(storage.saveCharacter({ name: 'Mara' }), false);
  assert.match(storage.getStorageErrors()[0].message, /storage is unavailable/i);
});

test('legacy empty-object challenge values migrate to defaults and retain the character arc', () => {
  global.window = {
    localStorage: createLocalStorage({
      character: JSON.stringify({ characterArc: 'Revenge' }),
      challenges: '{}',
      archivedChallenges: '{}',
    }),
  };

  assert.deepEqual(
    storage.loadChallenges().map(({ name, characterArc }) => ({
      name,
      characterArc,
    })),
    [
      { name: 'CHARACTER ARC: Revenge', characterArc: true },
      { name: '', characterArc: false },
    ]
  );
  assert.deepEqual(storage.loadArchivedChallenges(), []);
});

test('existing character and challenge values are preserved across load and save', () => {
  const localStorage = createLocalStorage({
    character: JSON.stringify({ name: 'Mara', intellect: '50' }),
    challenges: JSON.stringify([
      { name: 'Find the signal', progress: '40', rank: 'medium' },
    ]),
  });
  global.window = { localStorage };

  assert.deepEqual(storage.loadCharacter(), {
    name: 'Mara',
    xpCurrent: '0',
    xpTotal: '0',
    state: 'inControl',
    health: '5',
    psyche: '5',
    resources: '5',
    characterArc: '',
    intellect: '50',
    physique: '1',
    dexterity: '1',
    resolve: '1',
    subterfuge: '1',
  });
  assert.equal(storage.loadChallenges()[0].progress, '40');
  assert.equal(storage.saveChallenges(storage.loadChallenges()), true);
  assert.equal(JSON.parse(localStorage.getItem('challenges'))[0].progress, '40');
});

test('character arc challenges remain personal when loaded and saved', () => {
  const localStorage = createLocalStorage({
    challenges: JSON.stringify([
      { name: 'Character arc', characterArc: true, crew: true },
      { name: 'Crew challenge', characterArc: false, crew: true },
    ]),
  });
  global.window = { localStorage };

  const challenges = storage.loadChallenges();
  assert.deepEqual(challenges.map(({ crew }) => crew), [false, true]);

  challenges[0].crew = true;
  assert.equal(storage.saveChallenges(challenges), true);
  assert.deepEqual(
    JSON.parse(localStorage.getItem('challenges')).map(({ crew }) => crew),
    [false, true]
  );
});

test('malformed character data is backed up and reported without replacing the original', () => {
  const localStorage = createLocalStorage({ character: '{bad json' });
  global.window = { localStorage };

  assert.equal(storage.loadCharacter().name, '');
  assert.equal(localStorage.getItem('character'), '{bad json');
  assert.equal(
    localStorage.getItem('freespace.recovery.character'),
    '{bad json'
  );
  assert.equal(storage.getStorageErrors()[0].key, 'character');
  assert.equal(
    storage.getStorageErrors()[0].recoveryKey,
    'freespace.recovery.character'
  );
});

test('a successful grouped write notifies subscribers once', () => {
  const localStorage = createLocalStorage();
  global.window = { localStorage };
  const changes = [];
  const unsubscribe = storage.subscribeCharacterChanges((change) => {
    changes.push(change);
  });

  assert.equal(storage.saveTraitState({ skillAcePilot: true }, '<a>ACE PILOT</a>'), true);
  unsubscribe();

  assert.equal(changes.length, 1);
  assert.deepEqual(changes[0].keys, ['traits', 'activeTraits']);
  assert.equal(changes[0].source, 'local');
  assert.equal(JSON.parse(localStorage.getItem('traits')).skillAcePilot, true);
  assert.equal(localStorage.getItem('activeTraits'), '<a>ACE PILOT</a>');
});

test('a failed grouped write rolls back previously written keys', () => {
  const localStorage = createLocalStorage({
    traits: JSON.stringify({ existingTrait: true }),
    activeTraits: 'existing active traits',
  });
  const originalSetItem = localStorage.setItem;
  let failOnce = true;
  localStorage.setItem = function setItem(key, value) {
    if (key === 'activeTraits' && failOnce) {
      failOnce = false;
      throw new Error('simulated quota error');
    }
    originalSetItem.call(this, key, value);
  };
  global.window = { localStorage };

  assert.equal(storage.saveTraitState({ newTrait: true }, 'new active traits'), false);
  assert.deepEqual(JSON.parse(localStorage.getItem('traits')), {
    existingTrait: true,
  });
  assert.equal(localStorage.getItem('activeTraits'), 'existing active traits');
  assert.match(storage.getStorageErrors()[0].message, /simulated quota error/);
});

test('valid imports are saved together and derive character arc progress', () => {
  const localStorage = createLocalStorage();
  global.window = { localStorage };

  assert.equal(
    storage.saveCharacterBundle({
      character: { name: 'Mara', characterArc: 'Revenge' },
      traits: { skillAcePilot: true },
      activeTraits: '<a>ACE PILOT</a>',
      challenges: [
        {
          name: 'CHARACTER ARC: Revenge',
          progress: '17',
          rank: 'epic',
          state: 'active',
          characterArc: true,
        },
      ],
      archivedChallenges: [],
    }),
    true
  );
  assert.equal(localStorage.getItem('characterArcProgress'), '17');
  assert.equal(storage.loadCharacterBundle().character.name, 'Mara');
  assert.equal(storage.loadCharacterBundle().challenges[0].progress, '17');
});

test('invalid imports leave existing character data unchanged', () => {
  const localStorage = createLocalStorage({
    character: JSON.stringify({ name: 'Mara' }),
  });
  global.window = { localStorage };

  assert.equal(
    storage.saveCharacterBundle({
      character: { name: 'Imported' },
      challenges: {},
    }),
    false
  );
  assert.deepEqual(JSON.parse(localStorage.getItem('character')), {
    name: 'Mara',
  });
});
