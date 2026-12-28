const PARTY_PREFIX = 'fs.party.';
const ACTIVE_PARTY_KEY = 'fs.party.active';
const MEMBER_ID_PREFIX = 'fs.party.member.';
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTVWXYZ234567';
const CODE_PATTERN = /^[ABCDEFGHJKMNPQRSTVWXYZ234567]{6}$/;
const MAX_PARTY_MEMBERS = 12;

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasOnlyKeys(value, allowedKeys) {
  return Object.keys(value).every((key) => allowedKeys.includes(key));
}

function isPartyCode(value) {
  return typeof value === 'string' && CODE_PATTERN.test(value);
}

function getStorage() {
  if (typeof window === 'undefined') {
    return null;
  }

  try {
    return window.localStorage;
  } catch (error) {
    throw new Error(`Browser storage is unavailable: ${error.message}`);
  }
}

function requireStorage() {
  const storage = getStorage();
  if (!storage) {
    throw new Error('Browser storage is unavailable.');
  }
  return storage;
}

function boundedNumber(value, min, max) {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

function isValidChallenge(challenge) {
  return (
    isRecord(challenge) &&
    hasOnlyKeys(challenge, ['name', 'rank', 'state', 'progress', 'crew']) &&
    typeof challenge.name === 'string' &&
    challenge.name.length <= 120 &&
    typeof challenge.rank === 'string' &&
    ['SHORT', 'MEDIUM', 'LONG', 'EXTREME', 'EPIC'].includes(challenge.rank) &&
    typeof challenge.state === 'string' &&
    ['ACTIVE', 'FULFILLED', 'FAILED'].includes(challenge.state) &&
    boundedNumber(challenge.progress, 0, 100) &&
    typeof challenge.crew === 'boolean'
  );
}

function isValidMember(member, memberId) {
  if (
    !isRecord(member) ||
    !hasOnlyKeys(member, [
      'id',
      'name',
      'xp',
      'stats',
      'state',
      'health',
      'psyche',
      'resources',
      'arc',
      'traits',
      'vehicleModules',
      'challenges',
    ]) ||
    member.id !== memberId ||
    typeof member.name !== 'string' ||
    member.name.length > 80 ||
    !Array.isArray(member.xp) ||
    member.xp.length !== 2 ||
    !member.xp.every((value) => boundedNumber(value, 0, 1000000)) ||
    !isRecord(member.stats) ||
    !hasOnlyKeys(member.stats, [
      'intellect',
      'physique',
      'dexterity',
      'resolve',
      'subterfuge',
    ]) ||
    !['intellect', 'physique', 'dexterity', 'resolve', 'subterfuge'].every((key) =>
      boundedNumber(member.stats[key], 0, 100)
    ) ||
    !['IN CONTROL', 'IN A BAD SPOT'].includes(member.state) ||
    !['health', 'psyche', 'resources'].every((key) =>
      Number.isInteger(member[key]) && boundedNumber(member[key], 0, 5)
    ) ||
    !isRecord(member.arc) ||
    !hasOnlyKeys(member.arc, ['name', 'progress']) ||
    typeof member.arc.name !== 'string' ||
    member.arc.name.length > 80 ||
    !boundedNumber(member.arc.progress, 0, 100)
  ) {
    return false;
  }

  const validNames = (names, maxCount) =>
    Array.isArray(names) &&
    names.length <= maxCount &&
    names.every((name) => typeof name === 'string' && name.length <= 80);

  return (
    validNames(member.traits, 60) &&
    validNames(member.vehicleModules, 24) &&
    Array.isArray(member.challenges) &&
    member.challenges.length <= 3 &&
    member.challenges.every(isValidChallenge)
  );
}

function isValidParty(party) {
  if (
    !isRecord(party) ||
    !hasOnlyKeys(party, ['version', 'members']) ||
    !Number.isInteger(party.version) ||
    party.version < 0 ||
    !isRecord(party.members)
  ) {
    return false;
  }

  const memberIds = Object.keys(party.members);
  return (
    memberIds.length <= MAX_PARTY_MEMBERS &&
    memberIds.every(
      (memberId) =>
        isPartyCode(memberId) && isValidMember(party.members[memberId], memberId)
    )
  );
}

function readActivePartyCode() {
  const storage = getStorage();
  if (!storage) {
    return null;
  }

  const code = storage.getItem(ACTIVE_PARTY_KEY);
  if (code === null) {
    return null;
  }
  if (!isPartyCode(code)) {
    throw new Error('The saved active party code is invalid.');
  }
  return code;
}

function setActivePartyCode(code) {
  if (!isPartyCode(code)) {
    throw new Error('Party codes must contain six characters from the supported alphabet.');
  }
  requireStorage().setItem(ACTIVE_PARTY_KEY, code);
}

function clearActivePartyCode() {
  requireStorage().removeItem(ACTIVE_PARTY_KEY);
}

function getLocalParty(code) {
  if (!isPartyCode(code)) {
    throw new Error('Party codes must contain six characters from the supported alphabet.');
  }

  const storage = getStorage();
  if (!storage) {
    return null;
  }

  const raw = storage.getItem(`${PARTY_PREFIX}${code}`);
  if (raw === null) {
    return null;
  }

  let party;
  try {
    party = JSON.parse(raw);
  } catch (error) {
    throw new Error(`The saved party ${code} is not valid JSON.`);
  }
  if (!isValidParty(party)) {
    throw new Error(`The saved party ${code} has an invalid data shape.`);
  }
  return party;
}

function listLocalPartyCodes() {
  const storage = getStorage();
  if (!storage) {
    return [];
  }

  const codes = [];
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (key && key.startsWith(PARTY_PREFIX)) {
      const code = key.slice(PARTY_PREFIX.length);
      if (isPartyCode(code)) {
        codes.push(code);
      }
    }
  }
  return codes.sort();
}

function saveLocalParty(code, party) {
  if (!isPartyCode(code)) {
    throw new Error('Party codes must contain six characters from the supported alphabet.');
  }
  if (!isValidParty(party)) {
    throw new Error('The party data is invalid and was not saved.');
  }
  requireStorage().setItem(`${PARTY_PREFIX}${code}`, JSON.stringify(party));
}

function generateCode() {
  const cryptoApi = typeof window !== 'undefined' ? window.crypto : null;
  if (!cryptoApi || typeof cryptoApi.getRandomValues !== 'function') {
    throw new Error('Secure random generation is unavailable in this browser.');
  }

  const result = [];
  const bytes = new Uint8Array(16);
  while (result.length < 6) {
    cryptoApi.getRandomValues(bytes);
    bytes.forEach((byte) => {
      if (byte < 252 && result.length < 6) {
        result.push(CODE_ALPHABET[byte % CODE_ALPHABET.length]);
      }
    });
  }
  return result.join('');
}

function getOrCreateMemberId(code, existingMemberIds = []) {
  if (!isPartyCode(code)) {
    throw new Error('Party codes must contain six characters from the supported alphabet.');
  }

  const storage = requireStorage();
  const key = `${MEMBER_ID_PREFIX}${code}`;
  const existingId = storage.getItem(key);
  if (existingId !== null) {
    if (!isPartyCode(existingId)) {
      throw new Error('The saved member ID is invalid.');
    }
    return existingId;
  }

  const reservedIds = new Set(existingMemberIds);
  let memberId;
  do {
    memberId = generateCode();
  } while (reservedIds.has(memberId));
  storage.setItem(key, memberId);
  return memberId;
}

function createPublicMemberSnapshot(bundle, memberId, traitCatalog) {
  if (!isPartyCode(memberId) || !isRecord(bundle) || !isRecord(bundle.character)) {
    throw new Error('A valid member ID and character bundle are required.');
  }
  if (!isRecord(bundle.traits) || !isRecord(traitCatalog)) {
    throw new Error('Character trait data is invalid.');
  }
  if (!Array.isArray(bundle.challenges)) {
    throw new Error('Character challenge data is invalid.');
  }

  const character = bundle.character;
  const selectedTraits = [];
  const selectedModules = [];
  ['skill', 'gear', 'vehicleModule'].forEach((category) => {
    const categoryTraits = traitCatalog[category];
    if (!Array.isArray(categoryTraits)) {
      throw new Error(`The ${category} trait catalog is invalid.`);
    }
    categoryTraits.forEach((trait) => {
      if (!isRecord(trait) || typeof trait.name !== 'string' || typeof trait.title !== 'string') {
        throw new Error(`The ${category} trait catalog contains an invalid entry.`);
      }
      if (bundle.traits[`${category}${trait.name}`] === true) {
        selectedTraits.push(trait.title);
        if (category === 'vehicleModule') {
          selectedModules.push(trait.title);
        }
      }
    });
  });
  if (
    !bundle.challenges.every(
      (challenge) =>
        isRecord(challenge) &&
        typeof challenge.name === 'string' &&
        typeof challenge.rank === 'string' &&
        typeof challenge.state === 'string' &&
        (typeof challenge.progress === 'number' ||
          typeof challenge.progress === 'string') &&
        (challenge.crew === undefined || typeof challenge.crew === 'boolean') &&
        (challenge.lastProgressedAt === undefined ||
          (typeof challenge.lastProgressedAt === 'number' &&
            Number.isFinite(challenge.lastProgressedAt)))
    )
  ) {
    throw new Error('Character challenge data contains an invalid entry.');
  }

  const activeChallenges = bundle.challenges
    .map((challenge, index) => ({ challenge, index }))
    .filter(({ challenge }) => challenge && challenge.state === 'active')
    .sort((left, right) => {
      const timeDifference =
        Number(right.challenge.lastProgressedAt || 0) -
        Number(left.challenge.lastProgressedAt || 0);
      return timeDifference || left.index - right.index;
    })
    .slice(0, 3)
    .map(({ challenge }) => ({
      name: typeof challenge.name === 'string' ? challenge.name.slice(0, 120) : '',
      rank: String(challenge.rank || 'short').toUpperCase(),
      progress: Math.max(0, Math.min(100, Number(challenge.progress) || 0)),
      state: String(challenge.state).toUpperCase(),
      crew: challenge.crew === true,
    }));

  const arcChallenge = bundle.challenges.find(
    (challenge) => challenge && challenge.characterArc
  );
  const numberOrZero = (value) => {
    const number = Number(value);
    return Number.isFinite(number) ? number : 0;
  };
  const boundedTrack = (value) =>
    Math.max(0, Math.min(5, Math.round(numberOrZero(value))));

  return {
    id: memberId,
    name: String(character.name || '').trim().slice(0, 80) || 'Unnamed character',
    xp: [
      Math.max(0, Math.min(1000000, numberOrZero(character.xpCurrent))),
      Math.max(0, Math.min(1000000, numberOrZero(character.xpTotal))),
    ],
    stats: {
      intellect: Math.max(0, Math.min(100, numberOrZero(character.intellect))),
      physique: Math.max(0, Math.min(100, numberOrZero(character.physique))),
      dexterity: Math.max(0, Math.min(100, numberOrZero(character.dexterity))),
      resolve: Math.max(0, Math.min(100, numberOrZero(character.resolve))),
      subterfuge: Math.max(0, Math.min(100, numberOrZero(character.subterfuge))),
    },
    state: character.state === 'inABadSpot' ? 'IN A BAD SPOT' : 'IN CONTROL',
    health: boundedTrack(character.health),
    psyche: boundedTrack(character.psyche),
    resources: boundedTrack(character.resources),
    arc: {
      name: String(character.characterArc || '').slice(0, 80),
      progress: Math.max(
        0,
        Math.min(100, numberOrZero(arcChallenge ? arcChallenge.progress : 0))
      ),
    },
    traits: selectedTraits.slice(0, 60),
    vehicleModules: selectedModules.slice(0, 24),
    challenges: activeChallenges,
  };
}

function parsePartySnapshot(value) {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, ['code', 'version', 'members']) ||
    !isPartyCode(value.code)
  ) {
    throw new Error('The file must contain a valid six-character party code.');
  }
  const { code, ...party } = value;
  if (!isValidParty(party)) {
    throw new Error('The file does not contain a valid party snapshot.');
  }
  return { code, party };
}

function exportPartySnapshot(code, party) {
  if (!isPartyCode(code) || !isValidParty(party)) {
    throw new Error('A valid party is required for export.');
  }
  return {
    code,
    version: party.version,
    members: JSON.parse(JSON.stringify(party.members)),
  };
}

function importPartySnapshot(value, replaceExisting = false) {
  const { code, party } = parsePartySnapshot(value);
  const storage = requireStorage();
  const partyKey = `${PARTY_PREFIX}${code}`;
  const oldParty = storage.getItem(partyKey);
  const oldActiveCode = storage.getItem(ACTIVE_PARTY_KEY);

  if (oldParty !== null && !replaceExisting) {
    throw new Error(`A local copy of party ${code} already exists.`);
  }

  try {
    storage.setItem(partyKey, JSON.stringify(party));
    storage.setItem(ACTIVE_PARTY_KEY, code);
  } catch (error) {
    const rollbackErrors = [];
    try {
      if (oldParty === null) {
        storage.removeItem(partyKey);
      } else {
        storage.setItem(partyKey, oldParty);
      }
    } catch (rollbackError) {
      rollbackErrors.push(rollbackError.message);
    }
    try {
      if (oldActiveCode === null) {
        storage.removeItem(ACTIVE_PARTY_KEY);
      } else {
        storage.setItem(ACTIVE_PARTY_KEY, oldActiveCode);
      }
    } catch (rollbackError) {
      rollbackErrors.push(rollbackError.message);
    }
    const rollbackMessage = rollbackErrors.length
      ? ` Rollback also failed: ${rollbackErrors.join('; ')}`
      : '';
    throw new Error(`Could not import the party snapshot: ${error.message}.${rollbackMessage}`);
  }
  return code;
}

module.exports = {
  clearActivePartyCode,
  createPublicMemberSnapshot,
  exportPartySnapshot,
  generateCode,
  getLocalParty,
  getOrCreateMemberId,
  importPartySnapshot,
  isPartyCode,
  listLocalPartyCodes,
  parsePartySnapshot,
  readActivePartyCode,
  saveLocalParty,
  setActivePartyCode,
};
