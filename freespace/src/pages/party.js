import React, { useEffect, useState } from 'react';
import { Link } from 'gatsby';
import Layout from '@rocketseat/gatsby-theme-docs/src/components/Layout';
import Seo from '@rocketseat/gatsby-theme-docs/src/components/SEO';
import PartyMemberCard from '/src/@rocketseat/gatsby-theme-docs/components/PartyMemberCard';
import {
  loadCharacterBundle,
} from '/src/lib/characterStorage';
import { demoParty } from '/src/lib/partyFixtures';
import {
  clearActivePartyCode,
  createPublicMemberSnapshot,
  generateCode,
  getLocalParty,
  getOrCreateMemberId,
  listLocalPartyCodes,
  readActivePartyCode,
  saveLocalParty,
  setActivePartyCode,
} from '/src/lib/partyStorage';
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
      setError('');
    } catch (loadError) {
      setError(loadError.message);
    }
  }

  useEffect(() => {
    refreshParty();
  }, []);

  function startLocalParty() {
    try {
      const savedCodeSet = new Set(listLocalPartyCodes());
      let newCode;
      do {
        newCode = generateCode();
      } while (savedCodeSet.has(newCode));
      const memberId = getOrCreateMemberId(newCode);
      const member = createPublicMemberSnapshot(
        loadCharacterBundle(),
        memberId,
        traitCatalog
      );
      saveLocalParty(newCode, { version: 0, members: { [memberId]: member } });
      setActivePartyCode(newCode);
      refreshParty();
    } catch (actionError) {
      setError(actionError.message);
    }
  }

  function loadExampleParty() {
    try {
      saveLocalParty('DEMA42', demoParty);
      setActivePartyCode('DEMA42');
      refreshParty();
    } catch (actionError) {
      setError(actionError.message);
    }
  }

  function addOrUpdateMyCharacter() {
    try {
      const currentParty = getLocalParty(code);
      if (!currentParty) {
        throw new Error('The active local party could not be found.');
      }
      const memberId = getOrCreateMemberId(code, Object.keys(currentParty.members));
      const member = createPublicMemberSnapshot(
        loadCharacterBundle(),
        memberId,
        traitCatalog
      );
      saveLocalParty(code, {
        ...currentParty,
        members: { ...currentParty.members, [memberId]: member },
      });
      refreshParty();
    } catch (actionError) {
      setError(actionError.message);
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
      setCodeVisible(false);
      setCopyStatus('');
      setError('');
    } catch (actionError) {
      setError(actionError.message);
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
        <p className="party-local-notice">
          This is a local preview. It is saved only in this browser and does not
          sync with other devices yet. Import/export a party snapshot to move it
          between devices.
        </p>

        {error && <p className="party-error" role="alert">{error}</p>}

        {savedCodes.length > 0 && (
          <div className="party-switcher">
            <label htmlFor="saved-party-code">Open saved local party:</label>
            <select
              id="saved-party-code"
              value={selectedCode}
              onChange={(event) => setSelectedCode(event.target.value)}
            >
              {savedCodes.map((savedCode) => (
                <option key={savedCode} value={savedCode}>{savedCode}</option>
              ))}
            </select>
            <button onClick={openSavedParty}>OPEN LOCAL PARTY</button>
          </div>
        )}

        {!code || !party ? (
          <section aria-label="Local party setup">
            <h2>No local party selected</h2>
            <div className="party-actions">
              <button onClick={startLocalParty}>CREATE LOCAL PARTY</button>
              <button onClick={loadExampleParty}>LOAD EXAMPLE PARTY</button>
              <Link to="/meta/import-export#party-snapshots">IMPORT A SNAPSHOT</Link>
            </div>
          </section>
        ) : (
          <>
            <header className="party-header">
              <div>
                <h2>LOCAL PARTY</h2>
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
                <button onClick={addOrUpdateMyCharacter}>ADD / UPDATE MY CHARACTER</button>
                <button onClick={leaveLocalParty}>LEAVE LOCAL PARTY</button>
              </div>
            </header>

            {Object.keys(party.members).length ? (
              <section className="party-members" aria-label="Party members">
                {Object.values(party.members).map((member) => (
                  <PartyMemberCard member={member} key={member.id} />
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
                <p>No vehicle modules in this local snapshot.</p>
              )}
            </section>
          </>
        )}
      </div>
    </Layout>
  );
}

export default PartyPage;
