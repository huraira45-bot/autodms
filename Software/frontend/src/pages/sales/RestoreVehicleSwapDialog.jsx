import { useState } from 'react';
import axios from 'axios';
import { Shell, Field, Err, Actions, inputStyle } from './VehicleModelsAdmin';
export default function RestoreVehicleSwapDialog({ item, onClose, onSaved }) {
  const [reason, setReason] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function save() {
    setBusy(true);
    setError('');
    try {
      await axios.post(`/api/sales/vehicle-swaps/${item.SwapID}/restore`, {
        Reason: reason.trim(),
      });
      onSaved();
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Shell
      title={`Restore to Stock ? ${item.ChasisNo}`}
      width={560}
      onClose={busy ? () => {} : onClose}
    >
      <p>
        The vehicle will return to Open Allocation stock At Dealership. Its original arrival dates,
        swap documents and history remain saved. No accounting entry is created.
      </p>
      {error && <Err>{error}</Err>}
      <Field label="Reason for restoring this vehicle *">
        <textarea
          aria-label="Restoration reason"
          value={reason}
          maxLength={1000}
          rows={4}
          style={inputStyle}
          disabled={busy}
          onChange={(e) => setReason(e.target.value)}
        />
      </Field>
      <Actions
        onCancel={onClose}
        onConfirm={save}
        confirmLabel="Restore to Stock"
        busy={busy}
        disabled={!reason.trim()}
      />
    </Shell>
  );
}
