import React from 'react';

const PartyChallengeCard = ({ challenge }) => (
  <article className={`party-challenge-card state-${challenge.state.toLowerCase()}${challenge.crew ? ' crew' : ''}`}>
    <div className="party-challenge-heading">
      <strong>{challenge.name || 'Unnamed challenge'}</strong>
      <span>{challenge.progress}%</span>
    </div>
    <div className="party-challenge-progress" aria-label={`${challenge.progress}% progress`}>
      <span style={{ width: `${challenge.progress}%` }} />
    </div>
    <div className="party-challenge-meta">
      <span>{challenge.rank}</span>
      <span>{challenge.state}</span>
      {challenge.crew && <span className="party-crew-flag">CREW</span>}
    </div>
  </article>
);

export default PartyChallengeCard;
