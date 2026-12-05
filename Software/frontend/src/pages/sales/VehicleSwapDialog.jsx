import { useState } from 'react';
import axios from 'axios';
import ScanDocumentsButton from './ScanDocumentsButton';
import { Shell, Field, Err, Actions, inputStyle } from './VehicleModelsAdmin';
export default function VehicleSwapDialog({ item, onClose, onSaved }) {
  const [at, setAt] = useState(''),
    [remarks, setRemarks] = useState(''),
    [files, setFiles] = useState([]),
    [busy, setBusy] = useState(false),
    [scanning, setScanning] = useState(false),
    [error, setError] = useState('');
  async function save() {
    if (scanning || busy) return;
    setBusy(true);
    setError('');
    try {
      const form = new FormData();
      form.append('ActualMovementAt', at);
      form.append('Remarks', remarks);
      for (const file of files) form.append('files', file);
      await axios.post(`/api/sales/vehicles/${item.VehicleID}/swap`, form);
      onSaved();
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Shell title={`Mark Swapped ? ${item.ChasisNo}`} onClose={onClose} width={560}>
      <p>
        This removes the Open Allocation vehicle from active inventory and retains its history and
        supporting documents. No accounting entry is created.
      </p>
      {error && <Err>{error}</Err>}
      <Field label="Actual swap date and time (Pakistan) *">
        <input
          aria-label="Swap date and time"
          type="datetime-local"
          style={inputStyle}
          value={at}
          onChange={(e) => setAt(e.target.value)}
          disabled={busy}
        />
      </Field>
      <ScanDocumentsButton
        disabled={busy}
        format="pdf"
        onScanned={(scans) => setFiles((current) => [...current, ...scans])}
        onBusyChange={setScanning}
      />
      <Field label="Supporting documents *">
        <input
          aria-label="Swap supporting documents"
          type="file"
          multiple
          accept="application/pdf,image/jpeg,image/png,image/webp,image/gif"
          disabled={busy || scanning}
          onChange={(e) => {
            const selected = Array.from(e.target.files || []);
            setFiles((current) => [...current, ...selected]);
            e.target.value = '';
          }}
        />
        <small>Upload 1 to 10 PDFs or images, up to 10 MB each. A scanned batch is one PDF.</small>
      </Field>
      {files.map((file, i) => (
        <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {file.name}
          <button
            type="button"
            className="btn-sm"
            disabled={busy || scanning}
            onClick={() => setFiles((current) => current.filter((_, index) => index !== i))}
          >
            Remove
          </button>
        </div>
      ))}
      <Field label="Remarks">
        <textarea
          maxLength={1000}
          style={inputStyle}
          value={remarks}
          onChange={(e) => setRemarks(e.target.value)}
          disabled={busy}
        />
      </Field>
      <Actions
        onCancel={onClose}
        onConfirm={save}
        confirmLabel="Mark Swapped"
        busy={busy}
        disabled={
          scanning ||
          !at ||
          !files.length ||
          files.length > 10 ||
          files.some((f) => !f.size || f.size > 10 * 1024 * 1024)
        }
      />
    </Shell>
  );
}
