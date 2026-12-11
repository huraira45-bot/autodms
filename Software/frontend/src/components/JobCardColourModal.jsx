import { useState } from 'react';
import axios from 'axios';
export default function JobCardColourModal({ jobCardId, initialColour = '', onClose, onSaved }) {
  const [colour, setColour] = useState(initialColour || ''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const save = async (event) => {
    event.preventDefault();
    if (busy || !colour.trim()) return;
    setBusy(true);
    setError('');
    try {
      const { data } = await axios.patch(`/api/finalize/JOBCARD/${jobCardId}/colour`, {
        VehicleColor: colour.trim(),
      });
      onSaved(data.VehicleColor);
    } catch (e) {
      setError(e.response?.data?.error || 'Could not save the colour. Please try again.');
      setBusy(false);
    }
  };
  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,.5)',
        zIndex: 12000,
        display: 'grid',
        placeItems: 'center',
        padding: 16,
      }}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="job-colour-title"
        onSubmit={save}
        style={{
          background: '#fff',
          color: '#0f172a',
          padding: 24,
          borderRadius: 10,
          width: '100%',
          maxWidth: 430,
          boxSizing: 'border-box',
        }}
      >
        <h3 id="job-colour-title" style={{ margin: '0 0 12px' }}>
          Add vehicle colour
        </h3>
        <p>The job card cannot be finalized until its vehicle colour is saved.</p>
        <label htmlFor="job-colour-input">Vehicle colour *</label>
        <input
          id="job-colour-input"
          autoFocus
          required
          maxLength={100}
          value={colour}
          disabled={busy}
          onChange={(e) => setColour(e.target.value)}
          placeholder="e.g. Stellar White"
          style={{
            display: 'block',
            width: '100%',
            boxSizing: 'border-box',
            padding: 10,
            border: '1px solid #cbd5e1',
            borderRadius: 6,
            margin: '6px 0 12px',
          }}
        />
        {error && (
          <p role="alert" style={{ color: '#b91c1c' }}>
            {error}
          </p>
        )}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn" disabled={busy || !colour.trim()}>
            {busy ? 'Saving...' : 'Save colour and continue'}
          </button>
        </div>
      </form>
    </div>
  );
}
