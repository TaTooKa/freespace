const KEYS = {
  character: 'character',
  traits: 'traits',
  activeTraits: 'activeTraits',
  challenges: 'challenges',
  archivedChallenges: 'archivedChallenges',
  characterArcProgress: 'characterArcProgress',
};

const DEFAULT_CHARACTER = {
  name: '',
  xpCurrent: '0',
  xpTotal: '0',
  state: 'inControl',
  health: '5',
  psyche: '5',
  resources: '5',
  characterArc: '',
  intellect: '1',
  physique: '1',
  dexterity: '1',
  resolve: '1',
  subterfuge: '1',
};

const DEFAULT_TRAITS = { 'trait-toggle': 'toggleVisibilityAll' };
const RECOVERY_PREFIX = 'freespace.recovery.';

let changeListeners = new Set();
let storageErrors = [];
let storageErrorListeners = new Set();

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function getStorage() {
  if (typeof window === 'undefined') {
    return null;
  }

  try {
    return window.localStorage;
  } catch (error) {
    reportStorageError('', `Browser storage is unavailable: ${error.message}`);
    return null;
  }
}

function reportStorageError(key, message, recoveryKey = null) {
  const error = { key, message, recoveryKey };
  storageErrors = storageErrors.filter((existing) => existing.key !== key);
  storageErrors.push(error);
  storageErrorListeners.forEach((listener) => listener(storageErrors.slice()));
}

function preserveRecoveryCopy(storage, key, rawValue) {
  const recoveryKey = `${RECOVERY_PREFIX}${key}`;

  try {
    storage.setItem(recoveryKey, rawValue);
    return recoveryKey;
  } catch (error) {
    reportStorageError(
      key,
      `Could not preserve a recovery copy of saved "${key}" data: ${error.message}`
    );
    return null;
  }
}

function readRaw(key) {
  const storage = getStorage();
  if (!storage) {
    return null;
  }

  try {
    return storage.getItem(key);
  } catch (error) {
    reportStorageError(key, `Could not read saved "${key}" data: ${error.message}`);
    return null;
  }
}

function readJSON(key, fallback, validate, allowLegacyEmptyObject = false) {
  const rawValue = readRaw(key);
  if (rawValue === null) {
    return clone(fallback);
  }

  let value;
  try {
    value = JSON.parse(rawValue);
  } catch (error) {
    const recoveryKey = preserveRecoveryCopy(getStorage(), key, rawValue);
    reportStorageError(
      key,
      `Saved "${key}" data is not valid JSON. The page is using defaults; the original was ${
        recoveryKey ? 'preserved as "' + recoveryKey + '"' : 'not overwritten'
      }.`,
      recoveryKey
    );
    return clone(fallback);
  }

  if (allowLegacyEmptyObject && isRecord(value) && Object.keys(value).length === 0) {
    return clone(fallback);
  }

  if (!validate(value)) {
    const recoveryKey = preserveRecoveryCopy(getStorage(), key, rawValue);
    reportStorageError(
      key,
      `Saved "${key}" data has an unexpected shape. The page is using defaults; the original was ${
        recoveryKey ? 'preserved as "' + recoveryKey + '"' : 'not overwritten'
      }.`,
      recoveryKey
    );
    return clone(fallback);
  }

  return value;
}

function createChallenge(overrides = {}) {
  return {
    name: '',
    progress: 1,
    rank: 'short',
    state: 'active',
    indent: 0,
    minimized: false,
    characterArc: false,
    crew: false,
    lastProgressedAt: 0,
    ...overrides,
  };
}

function createDefaultChallenges(character = DEFAULT_CHARACTER) {
  const challenges = [createChallenge()];
  if (character.characterArc) {
    challenges.unshift(
      createChallenge({
        name: `CHARACTER ARC: ${character.characterArc}`,
        rank: 'epic',
        characterArc: true,
      })
    );
  }
  return challenges;
}

function isValidChallenge(challenge) {
  if (!isRecord(challenge)) {
    return false;
  }

  if (challenge.name !== undefined && typeof challenge.name !== 'string') {
    return false;
  }
  if (
    challenge.progress !== undefined &&
    typeof challenge.progress !== 'number' &&
    typeof challenge.progress !== 'string'
  ) {
    return false;
  }
  if (challenge.rank !== undefined && typeof challenge.rank !== 'string') {
    return false;
  }
  if (challenge.state !== undefined && typeof challenge.state !== 'string') {
    return false;
  }
  if (
    challenge.indent !== undefined &&
    typeof challenge.indent !== 'number' &&
    typeof challenge.indent !== 'string'
  ) {
    return false;
  }
  if (challenge.minimized !== undefined && typeof challenge.minimized !== 'boolean') {
    return false;
  }
  if (challenge.characterArc !== undefined && typeof challenge.characterArc !== 'boolean') {
    return false;
  }
  if (challenge.crew !== undefined && typeof challenge.crew !== 'boolean') {
    return false;
  }
  if (
    challenge.lastProgressedAt !== undefined &&
    (typeof challenge.lastProgressedAt !== 'number' ||
      !Number.isFinite(challenge.lastProgressedAt))
  ) {
    return false;
  }

  return true;
}

function normalizeChallenges(challenges) {
  return challenges.map((challenge) => {
    const normalized = createChallenge(challenge);
    if (normalized.characterArc) {
      normalized.crew = false;
    }
    return normalized;
  });
}

function writeEntries(entries, changedKeys) {
  const storage = getStorage();
  if (!storage) {
    reportStorageError('', 'Browser storage is unavailable; changes were not saved.');
    return false;
  }

  let previousValues;
  try {
    previousValues = entries.map(([key]) => storage.getItem(key));
  } catch (error) {
    reportStorageError(entries[0][0], `Could not prepare saved data: ${error.message}`);
    return false;
  }

  try {
    entries.forEach(([key, value]) => storage.setItem(key, value));
  } catch (error) {
    const rollbackErrors = [];
    entries.forEach(([key], index) => {
      try {
        if (previousValues[index] === null) {
          storage.removeItem(key);
        } else {
          storage.setItem(key, previousValues[index]);
        }
      } catch (rollbackError) {
        rollbackErrors.push(rollbackError.message);
      }
    });

    const rollbackMessage = rollbackErrors.length
      ? ` Rollback also failed: ${rollbackErrors.join('; ')}`
      : '';
    reportStorageError(
      entries[0][0],
      `Could not save character data: ${error.message}.${rollbackMessage}`
    );
    return false;
  }

  const change = { keys: changedKeys.slice(), source: 'local' };
  changeListeners.forEach((listener) => listener(change));
  return true;
}

function deriveCharacterArcProgress(challenges) {
  let progress = 0;
  challenges.forEach((challenge) => {
    if (challenge.characterArc) {
      progress = challenge.progress;
    }
  });
  return String(progress);
}

function loadCharacter() {
  const value = readJSON(KEYS.character, DEFAULT_CHARACTER, isRecord);
  return { ...DEFAULT_CHARACTER, ...value };
}

function saveCharacter(character) {
  if (!isRecord(character)) {
    reportStorageError(KEYS.character, 'Character data must be an object; changes were not saved.');
    return false;
  }

  return writeEntries(
    [[KEYS.character, JSON.stringify(character)]],
    [KEYS.character]
  );
}

function loadTraits() {
  const value = readJSON(KEYS.traits, DEFAULT_TRAITS, isRecord);
  return { ...DEFAULT_TRAITS, ...value };
}

function saveTraitState(traits, activeTraits) {
  if (!isRecord(traits) || typeof activeTraits !== 'string') {
    reportStorageError(KEYS.traits, 'Trait data is invalid; changes were not saved.');
    return false;
  }

  return writeEntries(
    [
      [KEYS.traits, JSON.stringify(traits)],
      [KEYS.activeTraits, activeTraits],
    ],
    [KEYS.traits, KEYS.activeTraits]
  );
}

function loadActiveTraits() {
  const value = readRaw(KEYS.activeTraits);
  if (value === null) {
    return '';
  }
  return value;
}

function loadChallenges(character = loadCharacter()) {
  const fallback = createDefaultChallenges(character);
  const value = readJSON(
    KEYS.challenges,
    fallback,
    (candidate) => Array.isArray(candidate) && candidate.every(isValidChallenge),
    true
  );
  const challenges = normalizeChallenges(value);

  if (
    character.characterArc &&
    !challenges.some((challenge) => challenge.characterArc)
  ) {
    challenges.unshift(
      createChallenge({
        name: `CHARACTER ARC: ${character.characterArc}`,
        rank: 'epic',
        characterArc: true,
      })
    );
  }

  return challenges;
}

function saveChallenges(challenges) {
  if (!Array.isArray(challenges) || !challenges.every(isValidChallenge)) {
    reportStorageError(KEYS.challenges, 'Challenge data must be an array; changes were not saved.');
    return false;
  }

  const normalized = normalizeChallenges(challenges);
  return writeEntries(
    [
      [KEYS.challenges, JSON.stringify(normalized)],
      [KEYS.characterArcProgress, deriveCharacterArcProgress(normalized)],
    ],
    [KEYS.challenges, KEYS.characterArcProgress]
  );
}

function loadArchivedChallenges() {
  const value = readJSON(
    KEYS.archivedChallenges,
    [],
    (candidate) => Array.isArray(candidate) && candidate.every(isValidChallenge),
    true
  );
  return normalizeChallenges(value);
}

function saveArchivedChallenges(challenges) {
  if (!Array.isArray(challenges) || !challenges.every(isValidChallenge)) {
    reportStorageError(
      KEYS.archivedChallenges,
      'Archived challenge data must be an array; changes were not saved.'
    );
    return false;
  }

  return writeEntries(
    [[KEYS.archivedChallenges, JSON.stringify(normalizeChallenges(challenges))]],
    [KEYS.archivedChallenges]
  );
}

function loadCharacterArcProgress() {
  const value = readRaw(KEYS.characterArcProgress);
  if (value === null) {
    return '0';
  }
  if (value.trim() === '' || !Number.isFinite(Number(value))) {
    reportStorageError(
      KEYS.characterArcProgress,
      'Saved character arc progress is invalid; displaying 0 until it is corrected.'
    );
    return '0';
  }
  return value;
}

function loadCharacterBundle() {
  return {
    character: loadCharacter(),
    traits: loadTraits(),
    activeTraits: loadActiveTraits(),
    challenges: loadChallenges(),
    archivedChallenges: loadArchivedChallenges(),
  };
}

function saveCharacterBundle(bundle) {
  if (!isRecord(bundle) || !isRecord(bundle.character)) {
    reportStorageError(
      KEYS.character,
      'The import must contain a character object; no data was changed.'
    );
    return false;
  }

  const traits = bundle.traits === undefined ? DEFAULT_TRAITS : bundle.traits;
  const activeTraits = bundle.activeTraits === undefined ? '' : bundle.activeTraits;
  const challenges =
    bundle.challenges === undefined
      ? createDefaultChallenges(bundle.character)
      : bundle.challenges;
  const archivedChallenges =
    bundle.archivedChallenges === undefined ? [] : bundle.archivedChallenges;

  if (
    !isRecord(traits) ||
    typeof activeTraits !== 'string' ||
    !Array.isArray(challenges) ||
    !challenges.every(isValidChallenge) ||
    !Array.isArray(archivedChallenges) ||
    !archivedChallenges.every(isValidChallenge)
  ) {
    reportStorageError(
      KEYS.character,
      'The import contains invalid character, trait, or challenge data; no data was changed.'
    );
    return false;
  }

  const normalizedChallenges = normalizeChallenges(challenges);
  const normalizedArchivedChallenges = normalizeChallenges(archivedChallenges);
  const character = { ...DEFAULT_CHARACTER, ...bundle.character };

  return writeEntries(
    [
      [KEYS.character, JSON.stringify(character)],
      [KEYS.traits, JSON.stringify({ ...DEFAULT_TRAITS, ...traits })],
      [KEYS.activeTraits, activeTraits],
      [KEYS.challenges, JSON.stringify(normalizedChallenges)],
      [KEYS.archivedChallenges, JSON.stringify(normalizedArchivedChallenges)],
      [
        KEYS.characterArcProgress,
        deriveCharacterArcProgress(normalizedChallenges),
      ],
    ],
    Object.values(KEYS)
  );
}

function clearAllLocalData() {
  const storage = getStorage();
  if (!storage) {
    reportStorageError('', 'Browser storage is unavailable; data was not cleared.');
    return false;
  }

  try {
    storage.clear();
  } catch (error) {
    reportStorageError('', `Could not clear browser storage: ${error.message}`);
    return false;
  }

  const change = { keys: Object.values(KEYS), source: 'local', cleared: true };
  changeListeners.forEach((listener) => listener(change));
  return true;
}

function subscribeCharacterChanges(listener) {
  changeListeners.add(listener);
  return () => changeListeners.delete(listener);
}

function getStorageErrors() {
  return storageErrors.slice();
}

function subscribeStorageErrors(listener) {
  storageErrorListeners.add(listener);
  listener(getStorageErrors());
  return () => storageErrorListeners.delete(listener);
}

function clearStorageErrors() {
  storageErrors = [];
  storageErrorListeners.forEach((listener) => listener([]));
}

module.exports = {
  clearAllLocalData,
  clearStorageErrors,
  getStorageErrors,
  loadActiveTraits,
  loadArchivedChallenges,
  loadCharacter,
  loadCharacterArcProgress,
  loadCharacterBundle,
  loadChallenges,
  loadTraits,
  saveCharacter,
  saveCharacterBundle,
  saveChallenges,
  saveArchivedChallenges,
  saveTraitState,
  subscribeCharacterChanges,
  subscribeStorageErrors,
};
