const { Redis } = require('@upstash/redis');
const {
  isPartyCode,
  isValidParty,
  isValidPartyMember,
} = require('../src/lib/partyStorage');

const PARTY_KEY_PREFIX = 'freespace:party:';
const PARTY_TTL_SECONDS = 60 * 60 * 24 * 60;
const MAX_PARTY_BYTES = 12 * 1024;
const MAX_REQUEST_BYTES = 16 * 1024;
const MAX_PARTY_MEMBERS = 12;
const EMPTY_MEMBERS_MARKER = '__empty';

const CAS_SCRIPT = `
local function publicJson(party)
  local members = {}
  for memberId, slot in pairs(party.members) do
    if memberId ~= '__empty' then
      local snapshot = string.sub(slot.snapshot, 1, string.len(slot.snapshot) - 1) .. ',"synced_at":' .. tostring(slot.synced_at) .. '}'
      table.insert(members, cjson.encode(memberId) .. ':' .. snapshot)
    end
  end
  return '{"version":' .. tostring(party.version) .. ',"members":{' .. table.concat(members, ',') .. '}}'
end

local function persistEmptyMembersMarker(party)
  if next(party.members) == nil then
    party.members.__empty = true
  end
end

local action = ARGV[1]
local raw = redis.call('GET', KEYS[1])

if action == 'create' then
  if raw then
    return {2, raw}
  end
  local party = {version = 0, members = {}}
  party.members[ARGV[2]] = {
    snapshot = ARGV[4],
    synced_at = tonumber(ARGV[5])
  }
  local public = publicJson(party)
  if string.len(public) > tonumber(ARGV[7]) then
    return {-3, ''}
  end
  local encoded = cjson.encode(party)
  redis.call('SET', KEYS[1], encoded, 'EX', tonumber(ARGV[6]))
  return {1, encoded}
end

if not raw then
  return {-1, ''}
end

local party = cjson.decode(raw)
if party.members.__empty == true then
  party.members.__empty = nil
end
if tonumber(ARGV[3]) ~= tonumber(party.version) + 1 then
  return {0, raw}
end

if action == 'update' then
  if party.members[ARGV[2]] == nil then
    local count = 0
    for _ in pairs(party.members) do
      count = count + 1
    end
    if count >= tonumber(ARGV[8]) then
      return {-2, raw}
    end
  end
  party.members[ARGV[2]] = {
    snapshot = ARGV[4],
    synced_at = tonumber(ARGV[5])
  }
elseif action == 'leave' then
  party.members[ARGV[2]] = nil
end

party.version = tonumber(ARGV[3])
local public = publicJson(party)
if string.len(public) > tonumber(ARGV[7]) then
  return {-3, raw}
end
persistEmptyMembersMarker(party)
local encoded = cjson.encode(party)
redis.call('SET', KEYS[1], encoded, 'EX', tonumber(ARGV[6]))
return {1, encoded}
`;

function sendJson(res, status, value) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.status(status).json(value);
}

function parseStoredParty(value) {
  if (value === null || value === undefined) {
    return null;
  }
  const stored = typeof value === 'string' ? JSON.parse(value) : value;
  if (
    !stored ||
    typeof stored !== 'object' ||
    Array.isArray(stored) ||
    Object.keys(stored).some((key) => !['version', 'members'].includes(key)) ||
    !Number.isSafeInteger(stored.version)
  ) {
    throw new Error('Stored party data has an invalid shape.');
  }
  const storedMembers =
    Array.isArray(stored.members) && stored.members.length === 0
      ? {}
      : stored.members;
  if (
    !storedMembers ||
    typeof storedMembers !== 'object' ||
    Array.isArray(storedMembers)
  ) {
    throw new Error('Stored party member map has an invalid shape.');
  }
  const members = {};
  const memberIds = Object.keys(storedMembers);
  const hasEmptyMembersMarker = storedMembers[EMPTY_MEMBERS_MARKER] === true;
  if (hasEmptyMembersMarker && memberIds.length !== 1) {
    throw new Error('Stored party empty-member marker is invalid.');
  }
  memberIds.forEach((memberId) => {
    if (memberId === EMPTY_MEMBERS_MARKER && hasEmptyMembersMarker) {
      return;
    }
    const slot = storedMembers[memberId];
    if (
      !isPartyCode(memberId) ||
      !slot ||
      typeof slot !== 'object' ||
      Array.isArray(slot) ||
      Object.keys(slot).some((key) => !['snapshot', 'synced_at'].includes(key)) ||
      typeof slot.snapshot !== 'string' ||
      !Number.isInteger(slot.synced_at) ||
      slot.synced_at < 0 ||
      slot.synced_at > 10000000000
    ) {
      throw new Error('Stored party member has an invalid shape.');
    }
    const member = JSON.parse(slot.snapshot);
    if (
      !isValidPartyMember(member, memberId) ||
      member.synced_at !== undefined
    ) {
      throw new Error('Stored party member snapshot is invalid.');
    }
    members[memberId] = { ...member, synced_at: slot.synced_at };
  });
  const party = { version: stored.version, members };
  if (!isValidParty(party)) {
    throw new Error('Stored party data has an invalid shape.');
  }
  return party;
}

function parseRequestBody(body) {
  if (Buffer.isBuffer(body)) {
    body = body.toString('utf8');
  }
  if (typeof body === 'string') {
    if (Buffer.byteLength(body, 'utf8') > MAX_REQUEST_BYTES) {
      return { error: 'request_too_large' };
    }
    try {
      body = JSON.parse(body);
    } catch (error) {
      return { error: 'invalid_json' };
    }
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { error: 'invalid_body' };
  }
  let serializedBody;
  try {
    serializedBody = JSON.stringify(body);
  } catch (error) {
    return { error: 'invalid_body' };
  }
  if (typeof serializedBody !== 'string') {
    return { error: 'invalid_body' };
  }
  if (Buffer.byteLength(serializedBody, 'utf8') > MAX_REQUEST_BYTES) {
    return { error: 'request_too_large' };
  }
  return { body };
}

function validateMutation(body) {
  const allowedKeys =
    body.action === 'leave'
      ? ['action', 'code', 'memberId', 'version']
      : ['action', 'code', 'memberId', 'version', 'member'];
  if (Object.keys(body).some((key) => !allowedKeys.includes(key))) {
    return 'invalid_body';
  }
  if (
    !['create', 'update', 'leave'].includes(body.action) ||
    !isPartyCode(body.code) ||
    !isPartyCode(body.memberId) ||
    !Number.isSafeInteger(body.version) ||
    body.version < 0 ||
    (body.action === 'create' && body.version !== 0) ||
    (body.action !== 'create' && body.version < 1)
  ) {
    return 'invalid_mutation';
  }
  if (body.action !== 'leave') {
    if (
      !isValidPartyMember(body.member, body.memberId) ||
      body.member.synced_at !== undefined
    ) {
      return 'invalid_member';
    }
  }
  return null;
}

function createHandler(getRedis, now = Date.now) {
  return async function partyHandler(req, res) {
    if (req.method === 'GET') {
      let url;
      try {
        url = new URL(req.url, 'https://localhost');
      } catch (error) {
        return sendJson(res, 400, { error: 'invalid_request_url' });
      }
      const code = url.searchParams.get('code');
      if (
        !code ||
        !isPartyCode(code) ||
        url.searchParams.getAll('code').length !== 1 ||
        Array.from(url.searchParams.keys()).some((key) => key !== 'code')
      ) {
        return sendJson(res, 400, { error: 'invalid_code' });
      }

      try {
        const party = parseStoredParty(
          await getRedis().get(`${PARTY_KEY_PREFIX}${code}`)
        );
        if (!party) {
          return sendJson(res, 404, { error: 'party_not_found' });
        }
        return sendJson(res, 200, { party });
      } catch (error) {
        return sendJson(res, 503, { error: 'party_service_unavailable' });
      }
    }

    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return sendJson(res, 405, { error: 'method_not_allowed' });
    }

    const parsedBody = parseRequestBody(req.body);
    if (parsedBody.error) {
      const status = parsedBody.error === 'request_too_large' ? 413 : 400;
      return sendJson(res, status, { error: parsedBody.error });
    }
    const body = parsedBody.body;
    const validationError = validateMutation(body);
    if (validationError) {
      return sendJson(res, 400, { error: validationError });
    }

    const memberJson =
      body.action === 'leave' ? '' : JSON.stringify(body.member);
    const args = [
      body.action,
      body.memberId,
      body.version,
      memberJson,
      Math.floor(now() / 1000),
      PARTY_TTL_SECONDS,
      MAX_PARTY_BYTES,
      MAX_PARTY_MEMBERS,
    ];

    try {
      const result = await getRedis().eval(
        CAS_SCRIPT,
        [`${PARTY_KEY_PREFIX}${body.code}`],
        args
      );
      if (!Array.isArray(result) || result.length < 1) {
        throw new Error('Party storage returned an invalid mutation result.');
      }
      const status = Number(result[0]);
      if (status === 2) {
        return sendJson(res, 409, { error: 'party_exists' });
      }
      if (status === -1) {
        return sendJson(res, 404, { error: 'party_not_found' });
      }
      if (status === -2) {
        return sendJson(res, 409, { error: 'party_full' });
      }
      if (status === -3) {
        return sendJson(res, 413, { error: 'party_too_large' });
      }

      const party = parseStoredParty(result[1]);
      if (status === 0) {
        return sendJson(res, 409, { error: 'version_conflict', party });
      }
      if (status !== 1 || !party) {
        throw new Error('Party storage returned an unknown mutation status.');
      }
      return sendJson(res, 200, { party });
    } catch (error) {
      return sendJson(res, 503, { error: 'party_service_unavailable' });
    }
  };
}

let redis;
function getRedis() {
  if (!redis) {
    redis = Redis.fromEnv();
  }
  return redis;
}

module.exports = createHandler(getRedis);
module.exports.createHandler = createHandler;
module.exports.CAS_SCRIPT = CAS_SCRIPT;
