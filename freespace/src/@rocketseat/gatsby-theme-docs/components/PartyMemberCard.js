import React from 'react';
import PartyChallengeCard from './PartyChallengeCard';
import { traitAnchorForTitle } from '/src/lib/traitAnchor';

const stats = [
  ['INTELLECT', 'intellect'],
  ['PHYSIQUE', 'physique'],
  ['DEXTERITY', 'dexterity'],
  ['RESOLVE', 'resolve'],
  ['SUBTERFUGE', 'subterfuge'],
];

const tracks = [
  ['HEALTH', 'health'],
  ['PSYCHE', 'psyche'],
  ['RESOURCES', 'resources'],
];

const PartyMemberCard = ({ member, isRemote }) => {
  const ageSeconds =
    member.synced_at === undefined
      ? null
      : Math.max(0, Math.floor(Date.now() / 1000) - member.synced_at);
  const isStale = ageSeconds !== null && ageSeconds > 30;
  const syncAge =
    ageSeconds === null
      ? ''
      : ageSeconds < 60
        ? `${ageSeconds}s`
        : `${Math.floor(ageSeconds / 60)}m`;

  return (
    <article className="party-member-card">
      <header className="party-member-header">
        <h2>{member.name}</h2>
        <div className="party-member-xp">
          XP {member.xp[0]} / {member.xp[1]}
        </div>
      </header>

      {isRemote && ageSeconds !== null && (
        <p className={`party-member-sync ${isStale ? 'is-stale' : ''}`}>
          {isStale ? 'STALE · ' : ''}synced {syncAge} ago
        </p>
      )}

      <dl className="party-member-stats">
        {stats.map(([label, key]) => (
          <div key={key}>
            <dt>{label}</dt>
            <dd>{member.stats[key]}</dd>
          </div>
        ))}
        <div
          className={`party-member-state ${
            member.state === 'IN A BAD SPOT' ? 'is-bad-spot' : ''
          }`}
        >
          <dt className="party-member-state-label">Character state</dt>
          <dd><i>{member.state}</i></dd>
        </div>
      </dl>

      <div className="party-member-tracks">
        {tracks.map(([label, key]) => (
          <div className="party-track" key={key}>
            <span>{label}</span>
            <strong className={`party-track-value stat-level-${member[key]}`}>
              {member[key]} / 5
            </strong>
          </div>
        ))}
      </div>

      <p className="party-member-arc">
        ARC: {member.arc.name || 'NONE'} — {member.arc.progress}%
      </p>

      <div className="party-member-traits">
        <strong>TRAITS:</strong>{' '}
        {member.traits.length ? (
          member.traits.map((trait, index) => (
            <React.Fragment key={`${trait}-${index}`}>
              {index > 0 && ' · '}
              <a href={`/character-traits#${traitAnchorForTitle(trait)}`}>{trait}</a>
            </React.Fragment>
          ))
        ) : (
          <span> NONE</span>
        )}
      </div>

      <details className="party-member-challenges">
        <summary>
          {member.challenges.length} CHALLENGE
          {member.challenges.length === 1 ? '' : 'S'}
        </summary>
        {member.challenges.length ? (
          member.challenges.map((challenge, index) => (
            <PartyChallengeCard
              challenge={challenge}
              key={`${challenge.name}-${index}`}
            />
          ))
        ) : (
          <p>No active challenges.</p>
        )}
      </details>
    </article>
  );
};

export default PartyMemberCard;
