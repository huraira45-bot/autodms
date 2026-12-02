import { useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { Truck } from 'lucide-react';
import ReportShell, { TH, TD } from './ReportShell';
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
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const [error, setError] = useState('');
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
      <ReportShell
        title="Swapped Vehicles"
        subtitle="Open Allocation vehicles removed from stock by swap. Dates use Pakistan time."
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
            ].map(safe),
          ),
        })}
      >
        {(data) => (
          <>
            <p>{data.total} swapped vehicles</p>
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
                      'Remarks',
                      'Supporting documents',
                    ].map((h) => (
                      <TH key={h}>{h}</TH>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((r) => (
                    <tr key={r.SwapID}>
                      <TD>{r.SwappedAt.replace('T', ' ')}</TD>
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
                      <TD>{r.Remarks}</TD>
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
