import {useSalesAccess} from '../../context/useSalesAccess';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { Truck } from 'lucide-react';
import ReportShell, { TH, TD } from './ReportShell';
import { useAuth } from '../../context/AuthContext';
import RestoreVehicleSwapDialog from '../sales/RestoreVehicleSwapDialog';
const safe = (v) => (/^[=+\-@\t\r]/.test(String(v || '')) ? "'" + v : (v ?? ''));
function Controls({ params, updateParam }) {
  const [search, setSearch] = useState(params.search || '');
  return (
    <>
      <Link to="/module/sales-reports" className="erp-btn">
        All sale reports
      </Link>
      <label>
        From{' '}
        <input
          type="date"
          value={params.from}
          onChange={(e) => updateParam('from', e.target.value)}
        />
      </label>
      <label>
        To{' '}
        <input type="date" value={params.to} onChange={(e) => updateParam('to', e.target.value)} />
      </label>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          updateParam('search', search.trim() || undefined);
        }}
      >
        <input
          aria-label="Search swapped vehicles"
          placeholder="Chassis / engine / model / variant"
          maxLength={150}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <button className="erp-btn">Search</button>
        <button
          type="button"
          className="erp-btn"
          onClick={() => {
            setSearch('');
            updateParam('search', undefined);
          }}
        >
          Clear
        </button>
      </form>
    </>
  );
}
export default function VehicleSwapReport() {
    const salesAccess=useSalesAccess('inventory');
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const [error, setError] = useState('');
  const [restoring, setRestoring] = useState(null);
  const { hasModule } = useAuth();
  const canRestore = salesAccess.allows('edit',hasModule('sales_admin_settings') || hasModule('sales_master_settlement'));
  async function download(row, doc) {
    try {
      setError('');
      const { data } = await axios.get(
        `/api/sales/vehicle-swaps/${row.SwapID}/documents/${doc.DocumentID}/download`,
        { responseType: 'blob' },
      );
      const url = URL.createObjectURL(data),
        a = document.createElement('a');
      a.href = url;
      a.download = doc.OriginalFileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    }
  }
  return (
    <>
      {error && (
        <div role="alert" className="erp-alert danger no-print">
          {error}
        </div>
      )}
      {restoring && (
        <RestoreVehicleSwapDialog
          item={restoring.row}
          onClose={() => setRestoring(null)}
          onSaved={() => {
            restoring.reload();
            setRestoring(null);
          }}
        />
      )}
      <ReportShell
        title="Swapped Vehicles"
        subtitle="Swap history by swap date, including vehicles restored to stock. Dates use Pakistan time."
        icon={Truck}
        endpoint="sales/vehicle-swaps"
        defaultParams={{ from: today.slice(0, 8) + '01', to: today }}
        controls={(p) => <Controls {...p} />}
        printFilterSummary={(p) => `${p.from} to ${p.to}${p.search ? ' | ' + p.search : ''}`}
        excelExport={(data) => ({
          filename: `swapped-vehicles-${data.from}-${data.to}.csv`,
          headers: [
            'Swap date/time',
            'Chassis',
            'Engine',
            'Model',
            'Variant',
            'Color',
            'Recorded by',
            'Remarks',
            'Supporting documents',
            'Swap status',
            'Restored at (Pakistan)',
            'Restored by',
            'Restoration reason',
          ],
          rows: data.rows.map((r) =>
            [
              r.SwappedAt,
              r.ChasisNo,
              r.EngineNo,
              r.ModelName,
              r.VariantName,
              r.Color,
              r.ActorName,
              r.Remarks,
              r.documents.map((d) => d.OriginalFileName).join('; '),
              r.RestoredAtUtc ? 'Restored to stock' : 'Swapped',
              r.RestoredAt,
              r.RestoredByName,
              r.RestoreReason,
            ].map(safe),
          ),
        })}
      >
        {(data, { reload }) => (
          <>
            <p>{data.total} swap records</p>
            <div className="card vehicle-swaps-report">
              <table style={{ width: '100%', tableLayout: 'fixed', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    {[
                      'Swap date/time',
                      'Chassis / engine',
                      'Model / variant',
                      'Color',
                      'Recorded by',
                      'Remarks / restoration',
                      'Supporting documents',
                    ].map((h) => (
                      <TH key={h}>{h}</TH>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((r) => (
                    <tr key={r.SwapID}>
                      <TD>
                        {r.SwappedAt.replace('T', ' ')}
                        <br />
                        <strong>{r.RestoredAtUtc ? 'Restored to stock' : 'Swapped'}</strong>
                        {canRestore && !r.RestoredAtUtc && r.VehicleStatus === 'Swapped' && (
                          <div className="no-print">
                            <button
                              type="button"
                              className="erp-btn erp-btn-sm"
                              onClick={() => setRestoring({ row: r, reload })}
                            >
                              Restore to Stock
                            </button>
                          </div>
                        )}
                      </TD>
                      <TD>
                        {r.ChasisNo}
                        <br />
                        {r.EngineNo}
                      </TD>
                      <TD>
                        {r.ModelName}
                        <br />
                        {r.VariantName}
                      </TD>
                      <TD>{r.Color}</TD>
                      <TD>{r.ActorName}</TD>
                      <TD>
                        {r.Remarks}
                        {r.RestoredAtUtc && (
                          <div>
                            <strong>Restored: </strong>
                            {r.RestoredAt?.replace('T', ' ')}
                            <br />
                            {r.RestoredByName}
                            <br />
                            {r.RestoreReason}
                          </div>
                        )}
                      </TD>
                      <TD>
                        {r.documents.map((d) => (
                          <div key={d.DocumentID}>
                            <button
                              className="no-print"
                              type="button"
                              onClick={() => download(r, d)}
                            >
                              {d.OriginalFileName}
                            </button>
                            <span className="print-only">{d.OriginalFileName}</span>
                          </div>
                        ))}
                      </TD>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <style>{`.vehicle-swaps-report th,.vehicle-swaps-report td{overflow-wrap:anywhere}.vehicle-swaps-report .print-only{display:none}@media print{.vehicle-swaps-report .print-only{display:inline}.vehicle-swaps-report{overflow:visible!important;break-inside:auto!important}.vehicle-swaps-report th,.vehicle-swaps-report td{padding:4px!important}.vehicle-swaps-report tr{break-inside:avoid}.vehicle-swaps-report thead{display:table-header-group}}`}</style>
          </>
        )}
      </ReportShell>
    </>
  );
}
