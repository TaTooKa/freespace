import React, { useEffect, useRef, useState } from 'react';
import Layout from '@rocketseat/gatsby-theme-docs/src/components/Layout';
import Seo from '@rocketseat/gatsby-theme-docs/src/components/SEO';
import PartyMemberCard from '/src/@rocketseat/gatsby-theme-docs/components/PartyMemberCard';
import { partyStyleMembers } from '/src/lib/partyStyleFixtures';
import {
  getStorageErrors,
  loadCharacterBundle,
} from '/src/lib/characterStorage';
import {
  clearActivePartyCode,
  createPublicMemberSnapshot,
  generateCode,
  getLocalParty,
  getOrCreateMemberId,
  isPartyCode,
  isRemoteParty,
  readMemberId,
  readPendingMember,
  readActivePartyCode,
  saveLocalParty,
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
  const [error, setError] = useState('');
  const [codeVisible, setCodeVisible] = useState(false);
  const [copyStatus, setCopyStatus] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [syncWarning, setSyncWarning] = useState('');
  const [showStylePreview, setShowStylePreview] = useState(false);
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
      const activeCode = readActivePartyCode();
      const activeRemoteCode =
        activeCode && isRemoteParty(activeCode) ? activeCode : null;
      if (activeCode && !activeRemoteCode) {
        clearActivePartyCode();
      }
      if (activeRemoteCode !== code) {
        setCodeVisible(false);
        setCopyStatus('');
      }
      setCode(activeRemoteCode);
      setParty(activeRemoteCode ? getLocalParty(activeRemoteCode) : null);
      setSyncWarning(
        activeRemoteCode && readPendingMember(activeRemoteCode)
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
    if (process.env.NODE_ENV === 'development') {
      const params = new URLSearchParams(window.location.search);
      setShowStylePreview(params.get('stylePreview') === '1');
    }
  }, []);

  useEffect(() => {
    function onPartySelectionChange(event) {
      if (event.key === 'fs.party.active') {
        refreshParty();
      }
    }

    window.addEventListener('storage', onPartySelectionChange);
    return () => window.removeEventListener('storage', onPartySelectionChange);
  }, [code]);

  useEffect(() => {
    if (!code) {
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
      if (readActivePartyCode() !== code) {
        if (!disposed) {
          refreshParty();
        }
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
  }, [code]);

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
      const activeCode = readActivePartyCode();
      if (activeCode && isRemoteParty(activeCode)) {
        throw new Error('Leave your current party before creating another one.');
      }
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const newCode = generateCode();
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
      const activeCode = readActivePartyCode();
      if (activeCode && isRemoteParty(activeCode)) {
        if (activeCode === normalizedCode) {
          refreshParty();
          return;
        }
        throw new Error('Leave your current party before joining another one.');
      }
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

  async function addOrUpdateMyCharacter() {
    setBusy(true);
    try {
      if (readActivePartyCode() !== code || !isRemoteParty(code)) {
        refreshParty();
        throw new Error('You are no longer in this party on this device. Join again with an invitation code.');
      }
      const currentParty = getLocalParty(code);
      if (!currentParty) {
        throw new Error('The active local party could not be found.');
      }
      const memberId =
        readMemberId(code) ||
        getOrCreateMemberId(code, Object.keys(currentParty.members));
      const member = makeCurrentMember(memberId);
      const result = await publishMember(code, memberId, member, currentParty);
      setParty(result.party || currentParty);
      setSyncWarning(
        result.pending
          ? 'Changes are queued and will retry during the next party sync.'
          : ''
      );
      setError('');
    } catch (actionError) {
      setError(actionError.message);
    } finally {
      setBusy(false);
    }
  }

  async function leaveOnlineParty() {
    if (!window.confirm(
      'Leave this online party? Your member card and local party data will be removed. You will need an invitation code to rejoin.'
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
  const stylePreviewMembers = showStylePreview
    ? partyStyleMembers.map((member) => ({
        ...member,
        synced_at: Math.floor(Date.now() / 1000),
      }))
    : [];

  return (
    <Layout title="PARTY">
      <Seo title="Party" />
      <div className="party-page">
        <p>Use this section to create an <b>ONLINE PARTY</b> (or join an existing one via code) and sync with other players to share a view of their <b>Characters</b>, <b>Challenges</b> and <i>shared Spaceship Modules</i>.</p>
        <blockquote>
          <p className="party-notice">
            {code
              ? 'Online party sync is active. Character changes are shared after a short debounce; polling pauses while this tab is hidden.'
              : 'Create an online party or join with an invitation code. You will need an invitation code to rejoin after leaving.'}
          </p>
        </blockquote>

        {error && <p className="party-error" role="alert">{error}</p>}
        {syncWarning && (
          <p className="party-error" role="status">{syncWarning}</p>
        )}

        {!code ? (
          <section aria-label="Party setup">
            <h2>No online party selected</h2>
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
                <label htmlFor="party-join-code">Or join with code:</label>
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
            </div>
          </section>
        ) : (
          <>
            <header className="party-header">
              <div>
                <h2>ONLINE PARTY</h2>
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
                <button onClick={addOrUpdateMyCharacter} disabled={busy}>
                  SYNC CHARACTER
                </button>
                <button onClick={leaveOnlineParty} disabled={busy}>
                  LEAVE PARTY
                </button>
              </div>
            </header>

            <h2>PARTY MEMBERS</h2>

            {party && Object.keys(party.members).length ? (
              <section className="party-members" aria-label="Party members">
                {Object.values(party.members).map((member) => (
                  <PartyMemberCard
                    member={member}
                    isRemote
                    key={member.id}
                  />
                ))}
              </section>
            ) : (
              <p>{party ? 'This party has no members yet.' : 'Loading party data...'}</p>
            )}

            {party && (
              <section className="party-ship">
                <h2>SPACESHIP</h2>
                <blockquote>
                  <p>These are the shared Modules that all characters contribute for the crew.</p>
                </blockquote>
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
                  <p>No vehicle modules in this party.</p>
                )}
              </section>
            )}
          </>
        )}

        {process.env.NODE_ENV === 'development' && showStylePreview && (
          <section aria-label="Local party card style preview">
            <h2>LOCAL STYLE PREVIEW</h2>
            <p>Mock data only; nothing is sent to the party API.</p>
            <div className="party-members">
              {stylePreviewMembers.map((member) => (
                <PartyMemberCard
                  member={member}
                  isRemote
                  key={member.id}
                />
              ))}
            </div>
          </section>
        )}
      </div>

      <br/>
      <br/>
      <hr/>
      <br/>
      <br/>
      <br/>

    </Layout>
  );
}

export default PartyPage;
