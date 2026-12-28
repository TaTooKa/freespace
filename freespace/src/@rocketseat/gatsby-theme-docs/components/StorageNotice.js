import React, { useEffect, useState } from 'react';
import {
  clearStorageErrors,
  getStorageErrors,
  subscribeStorageErrors,
} from '/src/lib/characterStorage';

export default function StorageNotice() {
  const [errors, setErrors] = useState(getStorageErrors);

  useEffect(() => subscribeStorageErrors(setErrors), []);

  if (errors.length === 0) {
    return null;
  }

  return (
    <div
      role="alert"
      style={{
        background: '#3b1717',
        border: '1px solid #ff6b6b',
        borderRadius: '6px',
        color: '#fff',
        left: '12px',
        padding: '12px 16px',
        position: 'fixed',
        right: '12px',
        top: '12px',
        zIndex: 3000,
      }}
    >
      <strong>Some local saved data could not be read or written.</strong>
      {errors.map((error, index) => (
        <p key={`${error.key}-${index}`} style={{ margin: '6px 0' }}>
          {error.message}
          {error.recoveryKey && (
            <>
              {' '}Recovery copy: <code>{error.recoveryKey}</code>. Keep it
              until the data has been recovered.
            </>
          )}
        </p>
      ))}
      <button type="button" onClick={clearStorageErrors}>
        Dismiss
      </button>
    </div>
  );
}
