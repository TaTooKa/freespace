import { useEffect } from 'react';
import {
  createPublicMemberSnapshot,
  readActivePartyCode,
  readMemberId,
  isRemoteParty,
} from '/src/lib/partyStorage';
import {
  getStorageErrors,
  loadCharacterBundle,
  subscribeCharacterChanges,
} from '/src/lib/characterStorage';
import { publishMember } from '/src/lib/partySync';

const DEBOUNCE_MS = 1500;
const STATUS_EVENT = 'freespace:party-sync-status';

function notifySyncStatus(code, status, message = '') {
  window.dispatchEvent(
    new window.CustomEvent(STATUS_EVENT, {
      detail: { code, status, message },
    })
  );
}

export default function PartySyncService() {
  useEffect(() => {
    let debounceTimer = null;
    let disposed = false;

    async function publishCurrentCharacter(code, memberId) {
      try {
        const storageErrors = getStorageErrors();
        if (storageErrors.length) {
          throw new Error('Resolve the character storage warning before syncing.');
        }
        const { traits } = await import('/src/pages/character-traits');
        const member = createPublicMemberSnapshot(
          loadCharacterBundle(),
          memberId,
          traits
        );
        const result = await publishMember(code, memberId, member);
        if (!disposed) {
          notifySyncStatus(
            code,
            result.pending ? 'pending' : 'synced',
            result.pending
              ? 'Changes are queued and will retry during the next party sync.'
              : ''
          );
        }
      } catch (error) {
        if (!disposed) {
          notifySyncStatus(
            code,
            'error',
            `Party changes could not sync: ${error.message}`
          );
        }
      }
    }

    function schedulePublish() {
      try {
        const code = readActivePartyCode();
        if (!code || !isRemoteParty(code)) {
          return;
        }
        const memberId = readMemberId(code);
        if (!memberId) {
          return;
        }
        window.clearTimeout(debounceTimer);
        debounceTimer = window.setTimeout(
          () => publishCurrentCharacter(code, memberId),
          DEBOUNCE_MS
        );
      } catch (error) {
        notifySyncStatus('', 'error', `Party changes could not sync: ${error.message}`);
      }
    }

    const unsubscribe = subscribeCharacterChanges(schedulePublish);
    schedulePublish();
    return () => {
      disposed = true;
      window.clearTimeout(debounceTimer);
      unsubscribe();
    };
  }, []);

  return null;
}
