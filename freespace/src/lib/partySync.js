const {
  clearActivePartyCode,
  clearPendingMember,
  getOrCreateMemberId,
  getLocalParty,
  isPartyCode,
  readPendingMember,
  saveLocalParty,
  savePendingMember,
  setActivePartyCode,
  setRemoteParty,
} = require('./partyStorage');
const { getParty, mutateParty } = require('./partyApi');

const MAX_PUBLISH_ATTEMPTS = 3;
const NON_RETRYABLE_ERRORS = new Set([
  'invalid_body',
  'invalid_code',
  'invalid_member',
  'invalid_mutation',
  'party_full',
  'party_not_found',
  'party_too_large',
]);

function storeRemoteParty(code, party) {
  saveLocalParty(code, party);
  setRemoteParty(code, true);
  setActivePartyCode(code);
  return party;
}

async function createRemoteParty(code, memberId, member) {
  const result = await mutateParty({
    action: 'create',
    code,
    memberId,
    version: 0,
    member,
  });
  return storeRemoteParty(code, result.party);
}

async function publishMember(code, memberId, member, initialParty = null) {
  if (!isPartyCode(code)) {
    throw new Error('Party codes must contain six characters from the supported alphabet.');
  }

  let party = initialParty;
  for (let attempt = 0; attempt < MAX_PUBLISH_ATTEMPTS; attempt += 1) {
    let result;
    try {
      if (!party) {
        party = await getParty(code);
      }
      if (!party) {
        const error = new Error(`Party ${code} does not exist or has expired.`);
        error.code = 'party_not_found';
        throw error;
      }
      result = await mutateParty({
        action: 'update',
        code,
        memberId,
        version: party.version + 1,
        member,
      });
    } catch (error) {
      if (!NON_RETRYABLE_ERRORS.has(error.code)) {
        savePendingMember(code, memberId, member);
      }
      throw error;
    }
    if (!result.conflict) {
      clearPendingMember(code);
      saveLocalParty(code, result.party);
      setRemoteParty(code, true);
      return { party: result.party, pending: false };
    }
    party = result.party;
  }

  savePendingMember(code, memberId, member);
  if (party) {
    saveLocalParty(code, party);
  }
  return { party, pending: true };
}

async function joinRemoteParty(code, member, existingParty = null) {
  if (!isPartyCode(code)) {
    throw new Error('Party codes must contain six characters from the supported alphabet.');
  }
  const party = existingParty || (await getParty(code));
  if (!party) {
    throw new Error(`Party ${code} does not exist or has expired.`);
  }
  const memberId = getOrCreateMemberId(code, Object.keys(party.members));
  const memberWithId = { ...member, id: memberId };
  const result = await publishMember(code, memberId, memberWithId, party);
  storeRemoteParty(code, result.party || party);
  return { code, memberId, ...result };
}

async function leaveRemoteParty(code, memberId, initialParty = null) {
  let party = initialParty;
  for (let attempt = 0; attempt < MAX_PUBLISH_ATTEMPTS; attempt += 1) {
    if (!party) {
      party = await getParty(code);
    }
    if (!party) {
      clearPendingMember(code);
      setRemoteParty(code, false);
      clearActivePartyCode();
      return null;
    }
    let result;
    try {
      result = await mutateParty({
        action: 'leave',
        code,
        memberId,
        version: party.version + 1,
      });
    } catch (error) {
      if (error.code !== 'party_not_found') {
        throw error;
      }
      clearPendingMember(code);
      setRemoteParty(code, false);
      clearActivePartyCode();
      return null;
    }
    if (!result.conflict) {
      saveLocalParty(code, result.party);
      clearPendingMember(code);
      setRemoteParty(code, false);
      clearActivePartyCode();
      return result.party;
    }
    party = result.party;
  }
  throw new Error('Could not leave because the party kept changing. Please try again.');
}

async function flushPendingMember(code, currentParty = null) {
  const pending = readPendingMember(code);
  if (!pending) {
    return { party: currentParty || getLocalParty(code), pending: false };
  }
  return publishMember(code, pending.memberId, pending.member, currentParty);
}

module.exports = {
  createRemoteParty,
  flushPendingMember,
  joinRemoteParty,
  leaveRemoteParty,
  publishMember,
};
