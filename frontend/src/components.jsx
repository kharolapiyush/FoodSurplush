import { createContext, useCallback, useContext, useState } from 'react';
import { Link } from 'react-router-dom';
import { FLOW, STATUS, fmtTime, timeLeft } from './util.js';

// ---------- toast notifications ----------

const ToastContext = createContext(() => {});

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const push = useCallback((message, tone = 'ok') => {
    const id = Math.random();
    setToasts((t) => [...t, { id, message, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3500);
  }, []);
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast-${t.tone}`}>
            {t.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);

/** Wrap an async action: shows a success toast or the server's error message. */
export function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = async (fn, success) => {
    setBusy(true);
    try {
      const result = await fn();
      if (success) toast(success);
      return result;
    } catch (e) {
      toast(e.message, 'error');
      return null;
    } finally {
      setBusy(false);
    }
  };
  return [run, busy];
}

// ---------- small building blocks ----------

export function StatusBadge({ status }) {
  const s = STATUS[status] || { label: status, tone: 'grey' };
  return <span className={`badge badge-${s.tone}`}>{s.label}</span>;
}

export function FoodTag({ type }) {
  return (
    <span className={`food-tag ${type}`} title={type === 'veg' ? 'Vegetarian' : 'Non-vegetarian'}>
      <span className="dot" />
      {type === 'veg' ? 'Veg' : 'Non-veg'}
    </span>
  );
}

export function SafetyFlags({ flags, compact = false }) {
  if (!flags?.length) {
    return compact ? null : <p className="safety ok">✓ Food-handling details are complete</p>;
  }
  if (compact) {
    return (
      <span className="safety-chip" title={flags.join('\n')}>
        ⚠ {flags.length} safety {flags.length === 1 ? 'note' : 'notes'}
      </span>
    );
  }
  return (
    <div className="safety warn">
      <strong>Check before collecting</strong>
      <ul>
        {flags.map((f) => (
          <li key={f}>{f}</li>
        ))}
      </ul>
    </div>
  );
}

export function StatusSteps({ status }) {
  if (status === 'expired' || status === 'cancelled') {
    return (
      <div className="steps steps-closed">
        <StatusBadge status={status} />
      </div>
    );
  }
  const current = FLOW.indexOf(status);
  return (
    <ol className="steps">
      {FLOW.map((s, i) => (
        <li key={s} className={i < current ? 'done' : i === current ? 'current' : ''}>
          <span className="step-dot">{i < current ? '✓' : i + 1}</span>
          <span className="step-label">{STATUS[s].label}</span>
        </li>
      ))}
    </ol>
  );
}

export function Deadline({ listing }) {
  const active = ['open', 'claimed', 'assigned', 'collected'].includes(listing.status);
  const urgent = active && listing.minutes_left < 60;
  return (
    <span className={`deadline ${urgent ? 'urgent' : ''}`}>
      {active ? timeLeft(listing.minutes_left) : `Deadline ${fmtTime(listing.deadline_at)}`}
    </span>
  );
}

export function ListingCard({ listing, children, extra }) {
  return (
    <article className="card listing-card">
      <div className="listing-head">
        <div>
          <Link to={`/listings/${listing.id}`} className="listing-title">
            {listing.title}
          </Link>
          <div className="meta">
            <FoodTag type={listing.food_type} />
            <span>{listing.quantity_meals} meals</span>
            <span>📍 {listing.locality}</span>
            <span>by {listing.donor_name}</span>
          </div>
        </div>
        <div className="listing-side">
          <StatusBadge status={listing.status} />
          <Deadline listing={listing} />
        </div>
      </div>
      {extra}
      <div className="listing-foot">
        <SafetyFlags flags={listing.safety_flags} compact />
        {listing.ngo_name && <span className="muted">NGO: {listing.ngo_name}</span>}
        {listing.volunteer_name && <span className="muted">Volunteer: {listing.volunteer_name}</span>}
        <div className="actions">{children}</div>
      </div>
    </article>
  );
}

export function Timeline({ events }) {
  if (!events?.length) return <p className="muted">No activity recorded.</p>;
  return (
    <ol className="timeline">
      {events.map((e) => (
        <li key={e.id} className={`tl-${e.type}`}>
          <span className="tl-time">{fmtTime(e.created_at)}</span>
          <span>{e.message}</span>
        </li>
      ))}
    </ol>
  );
}

export function Stat({ label, value, hint }) {
  return (
    <div className="stat">
      <div className="stat-value">{value ?? '—'}</div>
      <div className="stat-label">{label}</div>
      {hint && <div className="stat-hint">{hint}</div>}
    </div>
  );
}

export function ScoreBar({ score }) {
  return (
    <div className="score" title={`Match score ${score}/100`}>
      <div className="score-track">
        <div className="score-fill" style={{ width: `${score}%` }} />
      </div>
      <span>{score}</span>
    </div>
  );
}

export function Empty({ children }) {
  return <div className="empty">{children}</div>;
}

export function ErrorNote({ error }) {
  return error ? <div className="error-note">{error}</div> : null;
}

export function Loading() {
  return <div className="loading">Loading…</div>;
}
