import { useCallback, useEffect, useRef, useState } from 'react';

export const STATUS = {
  open: { label: 'Open', tone: 'amber' },
  claimed: { label: 'Claimed by NGO', tone: 'blue' },
  assigned: { label: 'Volunteer assigned', tone: 'violet' },
  collected: { label: 'Collected', tone: 'teal' },
  delivered: { label: 'Delivered', tone: 'green' },
  expired: { label: 'Not collected', tone: 'red' },
  cancelled: { label: 'Cancelled', tone: 'grey' },
};

export const FLOW = ['open', 'claimed', 'assigned', 'collected', 'delivered'];

export const ROLE_LABEL = { donor: 'Donor', ngo: 'NGO', volunteer: 'Volunteer', admin: 'Admin' };

export const DEMO_ACCOUNTS = [
  { role: 'Donor', name: 'Sunrise Banquet Hall', email: 'banquet@foodbridge.test' },
  { role: 'NGO (verified)', name: 'Roti Seva Trust', email: 'roti@foodbridge.test' },
  { role: 'Volunteer', name: 'Ankit Bisht', email: 'volunteer@foodbridge.test' },
  { role: 'Admin', name: 'FoodBridge Admin', email: 'admin@foodbridge.test' },
  { role: 'NGO (pending)', name: 'New Hope Foundation', email: 'hope@foodbridge.test' },
  { role: 'Donor', name: 'Green Leaf Café', email: 'cafe@foodbridge.test' },
];
export const DEMO_PASSWORD = 'demo1234';

export function fmtTime(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function timeLeft(minutes) {
  if (minutes <= 0) return 'deadline passed';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h} h ${m} min left` : `${m} min left`;
}

/** Value for <input type="datetime-local"> in the user's local time. */
export function toLocalInput(date) {
  const d = new Date(date);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

/** Load data now and every `ms` milliseconds, so changes by other users show up. */
export function usePoll(loader, deps = [], ms = 8000) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const loaderRef = useRef(loader);
  loaderRef.current = loader;

  const reload = useCallback(async () => {
    try {
      setData(await loaderRef.current());
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }, []);

  useEffect(() => {
    reload();
    const t = setInterval(reload, ms);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reload, ms, ...deps]);

  return { data, error, reload };
}
