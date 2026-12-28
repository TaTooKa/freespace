import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'gatsby';
import Layout from '@rocketseat/gatsby-theme-docs/src/components/Layout';
import Seo from '@rocketseat/gatsby-theme-docs/src/components/SEO';
import PartyMemberCard from '/src/@rocketseat/gatsby-theme-docs/components/PartyMemberCard';
import {
  getStorageErrors,
  loadCharacterBundle,
} from '/src/lib/characterStorage';
import { demoParty } from '/src/lib/partyFixtures';
import {
  clearActivePartyCode,
  clearPendingMember,
  createPublicMemberSnapshot,
  generateCode,
  getLocalParty,
  getOrCreateMemberId,
  isPartyCode,
  isRemoteParty,
  listLocalPartyCodes,
  readMemberId,
  readPendingMember,
  readActivePartyCode,
  saveLocalParty,
  setActivePartyCode,
  setRemoteParty,
} from '/src/lib/partyStorage';
import { getParty } from '/src/lib/partyApi';
import {
  createRemoteParty,
  flushPendingMember,
  joinRemoteParty,
  leaveRemoteParty,
  publishMember,
} from '/src/lib/partySync';
import { traits as traitCatalog } from './character-traits';
import { traitAnchorForTitle } from '/src/lib/traitAnchor';
import './party.css';

function PartyPage() {
  const [code, setCode] = useState(null);
  const [party, setParty] = useState(null);
  const [savedCodes, setSavedCodes] = useState([]);
  const [selectedCode, setSelectedCode] = useState('');
  const [error, setError] = useState('');
  const [codeVisible, setCodeVisible] = useState(false);
  const [copyStatus, setCopyStatus] = useState('');
  const [remote, setRemote] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [syncWarning, setSyncWarning] = useState('');
  const autoJoinStarted = useRef(false);

  function makeCurrentMember(memberId) {
    if (getStorageErrors().length) {
      throw new Error('Resolve the character storage warning before sharing this character.');
    }
    return createPublicMemberSnapshot(
      loadCharacterBundle(),
      memberId,
      traitCatalog
    );
  }

  function refreshParty() {
    try {
      const localCodes = listLocalPartyCodes();
      const activeCode = readActivePartyCode();
      if (activeCode !== code) {
        setCodeVisible(false);
        setCopyStatus('');
      }
      setSavedCodes(localCodes);
      setSelectedCode(activeCode || localCodes[0] || '');
      setCode(activeCode);
      setParty(activeCode ? getLocalParty(activeCode) : null);
      const activeIsRemote = Boolean(activeCode && isRemoteParty(activeCode));
      setRemote(activeIsRemote);
      setSyncWarning(
        activeIsRemote && readPendingMember(activeCode)
          ? 'Changes are queued and will retry during the next party sync.'
          : ''
      );
      setError('');
    } catch (loadError) {
      setError(loadError.message);
    }
  }

  useEffect(() => {
    refreshParty();
  }, []);

  useEffect(() => {
    if (!code || !remote) {
      return undefined;
    }

    let disposed = false;
    let pollInFlight = false;
    let partyMissing = false;
    async function pollParty() {
      if (
        document.visibilityState === 'hidden' ||
        pollInFlight ||
        partyMissing
      ) {
        return;
      }
      pollInFlight = true;
      try {
        const latestParty = await getParty(code);
        if (!latestParty) {
          partyMissing = true;
          throw new Error(`Party ${code} does not exist or has expired.`);
        }
        const pending = readPendingMember(code);
        let currentParty = latestParty;
        if (pending) {
          const result = await flushPendingMember(code, latestParty);
          currentParty = result.party || latestParty;
        } else {
          saveLocalParty(code, latestParty);
        }
        if (!disposed && readActivePartyCode() === code) {
          setParty(currentParty);
          if (pending) {
            setSyncWarning(
              readPendingMember(code)
                ? 'Changes are queued and will retry during the next party sync.'
                : ''
            );
          } else {
            setSyncWarning('');
          }
        }
      } catch (pollError) {
        if (pollError.code === 'party_not_found') {
          partyMissing = true;
        }
        if (!disposed && readActivePartyCode() === code) {
          setSyncWarning(pollError.message);
        }
      } finally {
        pollInFlight = false;
      }
    }

    pollParty();
    const interval = window.setInterval(pollParty, 5000);
    return () => {
      disposed = true;
      window.clearInterval(interval);
    };
  }, [code, remote]);

  useEffect(() => {
    function onSyncStatus(event) {
      const detail = event.detail || {};
      if (detail.code && detail.code !== code) {
        return;
      }
      setSyncWarning(detail.status === 'synced' ? '' : detail.message);
    }
    window.addEventListener('freespace:party-sync-status', onSyncStatus);
    return () =>
      window.removeEventListener('freespace:party-sync-status', onSyncStatus);
  }, [code]);

  async function createOnlineParty() {
    setBusy(true);
    setError('');
    try {
      const localCodes = new Set(listLocalPartyCodes());
      for (let attempt = 0; attempt < 3; attempt += 1) {
        let newCode;
        do {
          newCode = generateCode();
        } while (localCodes.has(newCode));
        const memberId = getOrCreateMemberId(newCode);
        const member = makeCurrentMember(memberId);
        try {
          await createRemoteParty(newCode, memberId, member);
          refreshParty();
          setSyncWarning('');
          return;
        } catch (createError) {
          if (createError.code !== 'party_exists') {
            throw createError;
          }
        }
      }
      throw new Error('Could not generate an unused party code. Try again.');
    } catch (actionError) {
      setError(actionError.message);
    } finally {
      setBusy(false);
    }
  }

  async function joinOnlineParty(rawCode = joinCode) {
    const normalizedCode = String(rawCode || '').trim().toUpperCase();
    if (!isPartyCode(normalizedCode)) {
      setError('Enter a valid six-character party code.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const remoteParty = await getParty(normalizedCode);
      if (!remoteParty) {
        throw new Error(`Party ${normalizedCode} does not exist or has expired.`);
      }
      const memberId = getOrCreateMemberId(
        normalizedCode,
        Object.keys(remoteParty.members)
      );
      const member = makeCurrentMember(memberId);
      const result = await joinRemoteParty(normalizedCode, member, remoteParty);
      setJoinCode('');
      setSyncWarning(
        result.pending
          ? 'Changes are queued and will retry during the next party sync.'
          : ''
      );
      refreshParty();
      const url = new URL(window.location.href);
      if (url.searchParams.has('code')) {
        url.searchParams.delete('code');
        window.history.replaceState({}, '', url.toString());
      }
    } catch (actionError) {
      setError(actionError.message);
    } finally {
      setBusy(false);
    }
  }

  function startLocalParty() {
    try {
      const savedCodeSet = new Set(listLocalPartyCodes());
      let newCode;
      do {
        newCode = generateCode();
      } while (savedCodeSet.has(newCode));
      const memberId = getOrCreateMemberId(newCode);
      const member = makeCurrentMember(memberId);
      saveLocalParty(newCode, { version: 0, members: { [memberId]: member } });
      setRemoteParty(newCode, false);
      setActivePartyCode(newCode);
      refreshParty();
    } catch (actionError) {
      setError(actionError.message);
    }
  }

  function loadExampleParty() {
    try {
      saveLocalParty('DEMA42', demoParty);
      clearPendingMember('DEMA42');
      setRemoteParty('DEMA42', false);
      setActivePartyCode('DEMA42');
      refreshParty();
    } catch (actionError) {
      setError(actionError.message);
    }
  }

  async function addOrUpdateMyCharacter() {
    setBusy(true);
    try {
      const currentParty = getLocalParty(code);
      if (!currentParty) {
        throw new Error('The active local party could not be found.');
      }
      const memberId =
        readMemberId(code) ||
        getOrCreateMemberId(code, Object.keys(currentParty.members));
      const member = makeCurrentMember(memberId);
      if (remote) {
        const result = await publishMember(code, memberId, member, currentParty);
        setParty(result.party || currentParty);
        setSyncWarning(
          result.pending
            ? 'Changes are queued and will retry during the next party sync.'
            : ''
        );
        setError('');
        return;
      }
      saveLocalParty(code, {
        ...currentParty,
        members: { ...currentParty.members, [memberId]: member },
      });
      refreshParty();
    } catch (actionError) {
      setError(actionError.message);
    } finally {
      setBusy(false);
    }
  }

  function leaveLocalParty() {
    if (!window.confirm('Stop viewing this local party? Its saved snapshot will remain on this device.')) {
      return;
    }
    try {
      clearActivePartyCode();
      setCode(null);
      setParty(null);
      setRemote(false);
      setCodeVisible(false);
      setCopyStatus('');
      setError('');
    } catch (actionError) {
      setError(actionError.message);
    }
  }

  async function leaveOnlineParty() {
    if (!window.confirm(
      'Leave this online party? Your member card will be removed. The local snapshot will remain on this device.'
    )) {
      return;
    }
    setBusy(true);
    setError('');
    try {
      const memberId = readMemberId(code);
      if (!memberId) {
        throw new Error('This device has no saved member ID for the party.');
      }
      await leaveRemoteParty(code, memberId, party);
      setCode(null);
      setParty(null);
      setRemote(false);
      setCodeVisible(false);
      setCopyStatus('');
      setSyncWarning('');
      refreshParty();
    } catch (actionError) {
      setError(actionError.message);
    } finally {
      setBusy(false);
    }
  }

  async function copyPartyCode() {
    try {
      if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
        throw new Error('Clipboard access is unavailable in this browser.');
      }
      await navigator.clipboard.writeText(code);
      setCopyStatus('Copied without revealing the code.');
      setError('');
    } catch (copyError) {
      setError(`Could not copy the party code: ${copyError.message}`);
    }
  }

  function openSavedParty() {
    try {
      const savedParty = getLocalParty(selectedCode);
      if (!savedParty) {
        throw new Error(`No local snapshot exists for ${selectedCode}.`);
      }
      setActivePartyCode(selectedCode);
      refreshParty();
    } catch (actionError) {
      setError(actionError.message);
    }
  }

  useEffect(() => {
    if (autoJoinStarted.current || typeof window === 'undefined') {
      return;
    }
    const requestedCode = new URL(window.location.href).searchParams.get('code');
    if (requestedCode) {
      autoJoinStarted.current = true;
      setJoinCode(requestedCode.toUpperCase());
      joinOnlineParty(requestedCode);
    }
  }, []);

  const shipModules = new Map();
  if (party) {
    Object.values(party.members).forEach((member) => {
      member.vehicleModules.forEach((module) => {
        const owners = shipModules.get(module) || [];
        owners.push(member.name);
        shipModules.set(module, owners);
      });
    });
  }

  return (
    <Layout title="PARTY">
      <Seo title="Party" />
      <div className="party-page">
        <p className={`party-local-notice ${remote ? 'is-online' : ''}`}>
          {remote
            ? 'Online party sync is active. Character changes are shared after a short debounce; polling pauses while this tab is hidden.'
            : 'This party is a local snapshot on this browser. Create or join an online party to share it across devices.'}
        </p>

        {error && <p className="party-error" role="alert">{error}</p>}
        {syncWarning && (
          <p className="party-error" role="status">{syncWarning}</p>
        )}

        {savedCodes.length > 0 && (
          <div className="party-switcher">
            <label htmlFor="saved-party-code">Open saved party:</label>
            <select
              id="saved-party-code"
              value={selectedCode}
              onChange={(event) => setSelectedCode(event.target.value)}
            >
              {savedCodes.map((savedCode) => (
                <option key={savedCode} value={savedCode}>{savedCode}</option>
              ))}
            </select>
            <button onClick={openSavedParty}>OPEN PARTY</button>
          </div>
        )}

        {!code || !party ? (
          <section aria-label="Party setup">
            <h2>No party selected</h2>
            <div className="party-actions">
              <button onClick={createOnlineParty} disabled={busy}>
                {busy ? 'WORKING...' : 'CREATE ONLINE PARTY'}
              </button>
              <form
                className="party-join-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  joinOnlineParty();
                }}
              >
                <label htmlFor="party-join-code">Join with code:</label>
                <input
                  id="party-join-code"
                  value={joinCode}
                  onChange={(event) => setJoinCode(event.target.value.toUpperCase())}
                  maxLength={6}
                  autoComplete="off"
                />
                <button type="submit" disabled={busy}>
                  JOIN PARTY
                </button>
              </form>
              <button onClick={startLocalParty}>CREATE LOCAL PREVIEW</button>
              <button onClick={loadExampleParty}>LOAD EXAMPLE PARTY</button>
              <Link to="/meta/import-export#party-snapshots">IMPORT A SNAPSHOT</Link>
            </div>
          </section>
        ) : (
          <>
            <header className="party-header">
              <div>
                <h2>{remote ? 'ONLINE PARTY' : 'LOCAL PARTY'}</h2>
                <div className="party-code-actions">
                  <span>
                    Code:{' '}
                    <strong className="party-code">
                      {codeVisible ? code : '******'}
                    </strong>
                  </span>
                  <button
                    aria-label={codeVisible ? 'Hide party code' : 'Reveal party code'}
                    onClick={() => setCodeVisible((visible) => !visible)}
                  >
                    {codeVisible ? 'HIDE CODE' : 'REVEAL CODE'}
                  </button>
                  <button onClick={copyPartyCode}>COPY CODE</button>
                  <span aria-live="polite">{copyStatus}</span>
                </div>
              </div>
              <div className="party-actions">
                <Link to="/meta/import-export#party-snapshots">IMPORT / EXPORT</Link>
                <button onClick={addOrUpdateMyCharacter} disabled={busy}>
                  ADD / UPDATE MY CHARACTER
                </button>
                {remote ? (
                  <button onClick={leaveOnlineParty} disabled={busy}>
                    LEAVE PARTY
                  </button>
                ) : (
                  <button onClick={leaveLocalParty}>LEAVE LOCAL PARTY</button>
                )}
              </div>
            </header>

            {Object.keys(party.members).length ? (
              <section className="party-members" aria-label="Party members">
                {Object.values(party.members).map((member) => (
                  <PartyMemberCard
                    member={member}
                    isRemote={remote}
                    key={member.id}
                  />
                ))}
              </section>
            ) : (
              <p>This party snapshot has no members yet.</p>
            )}

            <section className="party-ship">
              <h2>SPACESHIP</h2>
              {shipModules.size ? (
                <ul>
                  {Array.from(shipModules.entries()).map(([module, owners]) => (
                    <li key={module}>
                      <a href={`/character-traits#${traitAnchorForTitle(module)}`}>
                        {module}
                      </a>{' '}
                      — paid by {owners.join(', ')}
                    </li>
                  ))}
                </ul>
              ) : (
                <p>No vehicle modules in this party snapshot.</p>
              )}
            </section>
          </>
        )}
      </div>
    </Layout>
  );
}

export default PartyPage;
