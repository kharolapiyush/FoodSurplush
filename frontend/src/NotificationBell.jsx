import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from './api.js';
import { useToast } from './components.jsx';
import { fmtTime, usePoll } from './util.js';

const ICON = {
  request: '📩', claimed: '✅', declined: '✖️', request_closed: '🔒', pickup_needed: '🛵',
  assigned: '🛵', collected: '📦', delivered: '🎉', expired: '⌛', cancelled: '🚫', released: '↩️',
};

/** Bell icon with unread count. Polls the server so new notifications appear within a few seconds. */
export default function NotificationBell() {
  const navigate = useNavigate();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const { data, reload } = usePoll(() => api('/notifications'), [], 6000);
  const seenId = useRef(null);
  const boxRef = useRef(null);

  // Show a toast for notifications that arrived since the last poll.
  useEffect(() => {
    if (!data?.items.length) return;
    const newest = data.items[0].id;
    if (seenId.current !== null && newest > seenId.current) {
      const fresh = data.items.filter((n) => n.id > seenId.current && !n.read_at);
      if (fresh.length) toast(`${ICON[fresh[0].type] || '🔔'} ${fresh[0].message}`);
    }
    seenId.current = Math.max(seenId.current ?? 0, newest);
  }, [data, toast]);

  useEffect(() => {
    if (!open) return;
    const close = (e) => boxRef.current && !boxRef.current.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (next && data?.unread) {
      await api('/notifications/read', { method: 'POST' }).catch(() => {});
      reload();
    }
  };

  const unread = data?.unread || 0;
  return (
    <div className="bell" ref={boxRef}>
      <button className="bell-btn" onClick={toggle} aria-label={`Notifications, ${unread} unread`} aria-expanded={open}>
        🔔{unread > 0 && <span className="bell-count">{unread > 9 ? '9+' : unread}</span>}
      </button>
      {open && (
        <div className="bell-panel" role="dialog" aria-label="Notifications">
          <div className="bell-head">Notifications</div>
          {data?.items.length ? (
            <ul>
              {data.items.map((n) => (
                <li key={n.id} className={n.read_at ? '' : 'unread'}>
                  <button
                    onClick={() => {
                      setOpen(false);
                      if (n.listing_id) navigate(`/listings/${n.listing_id}`);
                    }}
                  >
                    <span className="bell-icon">{ICON[n.type] || '🔔'}</span>
                    <span>
                      {n.message}
                      <span className="tiny muted bell-time">{fmtTime(n.created_at)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted bell-empty">No notifications yet.</p>
          )}
        </div>
      )}
    </div>
  );
}
