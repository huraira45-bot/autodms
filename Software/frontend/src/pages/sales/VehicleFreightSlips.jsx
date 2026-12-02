import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
export default function VehicleFreightSlips({ vehicleId, onSelect, required = false }) {
  const [rows, setRows] = useState([]),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    try {
      const { data } = await axios.get(`/api/sales/vehicles/${vehicleId}/freight-slips`);
      setRows(data);
      onSelect(data[0]?.FreightSlipID || null);
      setError('');
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    } finally {
      setLoading(false);
    }
  }, [vehicleId, onSelect]);
  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);
  async function upload(file) {
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      const form = new FormData();
      form.append('file', file);
      await axios.post(`/api/sales/vehicles/${vehicleId}/freight-slips`, form);
      await load();
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    } finally {
      setBusy(false);
    }
  }
  async function open(row) {
    try {
      const { data } = await axios.get(
        `/api/sales/vehicles/${vehicleId}/freight-slips/${row.FreightSlipID}/download`,
        { responseType: 'blob' },
      );
      const url = URL.createObjectURL(data),
        a = document.createElement('a');
      a.href = url;
      a.download = row.OriginalFileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    }
  }
  return (
    <div style={{ padding: 12, border: '1px solid #cbd5e1', borderRadius: 6, margin: '12px 0' }}>
      <strong>Freight slip {required ? '*' : ''}</strong>
      <p style={{ fontSize: 12 }}>
        Upload the freight slip for this chassis before saving its At Dealership arrival. PDF or
        image, up to 10 MB.
      </p>
      <input
        aria-label="Upload freight slip"
        type="file"
        accept="application/pdf,image/jpeg,image/png,image/webp,image/gif"
        disabled={busy || loading}
        onChange={(e) => {
          upload(e.target.files[0]);
          e.target.value = '';
        }}
      />
      {loading && <p>Loading freight slips...</p>}
      {busy && <p>Uploading...</p>}
      {error && (
        <p role="alert" style={{ color: '#b91c1c' }}>
          {error}
        </p>
      )}
      {!loading && !rows.length && (
        <p style={{ color: required ? '#b91c1c' : '#64748b', fontSize: 12 }}>
          No freight slip uploaded.
        </p>
      )}
      {rows.map((row) => (
        <div key={row.FreightSlipID} style={{ marginTop: 7 }}>
          <button type="button" onClick={() => open(row)}>
            {row.OriginalFileName}
          </button>
          <small> - {row.UploadedByName}</small>
        </div>
      ))}
    </div>
  );
}
