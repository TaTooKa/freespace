const { isPartyCode, isValidParty } = require('./partyStorage');

const ERROR_MESSAGES = {
  invalid_code: 'Enter a valid six-character party code.',
  invalid_body: 'The party request was invalid.',
  invalid_json: 'The party service returned invalid data.',
  invalid_mutation: 'The party request was invalid.',
  invalid_member: 'The character snapshot is not valid for party sharing.',
  party_exists: 'That party code is already in use. Try creating another.',
  party_full: 'This party has reached its member limit.',
  party_not_found: 'That party does not exist or has expired.',
  party_service_unavailable:
    'Party sync is temporarily unavailable. Your local character is unchanged.',
  party_too_large: 'This party has reached its maximum shared-data size.',
  request_too_large: 'The party request is too large.',
  version_conflict: 'The party changed on another device.',
};

function getFetch(fetchImpl) {
  if (fetchImpl) {
    return fetchImpl;
  }
  if (typeof window !== 'undefined' && typeof window.fetch === 'function') {
    return window.fetch.bind(window);
  }
  throw new Error('Party sync is available only in a browser.');
}

async function parseResponse(response) {
  let payload;
  try {
    payload = await response.json();
  } catch (error) {
    throw new Error('The party service returned an unreadable response.');
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('The party service returned an invalid response.');
  }
  return payload;
}

function makeApiError(code, status) {
  const error = new Error(
    ERROR_MESSAGES[code] || `Party sync failed with HTTP ${status}.`
  );
  error.code = code;
  error.status = status;
  return error;
}

async function getParty(code, fetchImpl) {
  if (!isPartyCode(code)) {
    throw new Error('Party codes must contain six characters from the supported alphabet.');
  }
  const response = await getFetch(fetchImpl)(
    `/api/party?code=${encodeURIComponent(code)}`,
    { method: 'GET', cache: 'no-store' }
  );
  const payload = await parseResponse(response);
  if (response.status === 404 && payload.error === 'party_not_found') {
    return null;
  }
  if (!response.ok) {
    throw makeApiError(payload.error, response.status);
  }
  if (!isValidParty(payload.party)) {
    throw new Error('The party service returned a party with an invalid shape.');
  }
  return payload.party;
}

async function mutateParty(mutation, fetchImpl) {
  const response = await getFetch(fetchImpl)('/api/party', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    cache: 'no-store',
    body: JSON.stringify(mutation),
  });
  const payload = await parseResponse(response);
  if (response.status === 409 && payload.error === 'version_conflict') {
    if (!isValidParty(payload.party)) {
      throw new Error('The party service returned an invalid conflict snapshot.');
    }
    return { conflict: true, party: payload.party };
  }
  if (!response.ok) {
    throw makeApiError(payload.error, response.status);
  }
  if (!isValidParty(payload.party)) {
    throw new Error('The party service returned a party with an invalid shape.');
  }
  return { conflict: false, party: payload.party };
}

module.exports = { getParty, mutateParty };
