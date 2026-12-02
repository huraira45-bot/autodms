import { useEffect, useState } from 'react';
import axios from 'axios';
import AppointmentBadge from './AppointmentBadge';
export default function AppointmentPreview({ form, savedAppointment }) {
  const [result, setResult] = useState(null);
  const key = [form.VehicleRegNo, form.ReceiptDate].join('|');
  useEffect(() => {
    if (savedAppointment || !form.VehicleRegNo || !form.ReceiptDate) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      axios
        .get('/api/workshop/appointment-match', {
          params: {
            VehicleRegNo: form.VehicleRegNo,
            ReceiptDate: form.ReceiptDate,
          },
          signal: controller.signal,
        })
        .then((r) => setResult({ key, appointment: r.data }))
        .catch((e) => {
          if (!axios.isCancel(e)) setResult({ key, error: e.response?.data?.error || e.message });
        });
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, savedAppointment, form.VehicleRegNo, form.ReceiptDate]);
  if (savedAppointment) return <AppointmentBadge appointment={savedAppointment} />;
  if (result?.key !== key) return null;
  if (result.error) return <div role="alert">Could not check CRO appointment: {result.error}</div>;
  return <AppointmentBadge appointment={result.appointment} />;
}
