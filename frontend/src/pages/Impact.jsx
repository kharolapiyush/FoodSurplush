import { api } from '../api.js';
import { ErrorNote, Loading, Stat } from '../components.jsx';
import { usePoll } from '../util.js';

export default function Impact() {
  const { data: d, error } = usePoll(() => api('/impact'), [], 10000);
  if (error) return <ErrorNote error={error} />;
  if (!d) return <Loading />;
  const max = Math.max(1, ...d.weekly_meals_rescued.map((w) => w.meals));

  return (
    <div className="dash">
      <h1>Impact</h1>
      <p className="muted">
        Counted from every donation on the platform, including the synthetic demo history. "Not collected" means the deadline
        passed before a pickup, which is the number this platform exists to bring down.
      </p>
      <div className="stats-row big">
        <Stat label="Meals rescued" value={d.meals_rescued.toLocaleString('en-IN')} />
        <Stat label="Donations delivered" value={d.donations_completed} />
        <Stat label="Collection rate" value={d.collection_rate != null ? `${d.collection_rate}%` : '—'} hint="delivered ÷ (delivered + not collected)" />
        <Stat label="Not collected" value={d.donations_not_collected} hint={`${d.meals_not_collected} meals`} />
        <Stat label="Active right now" value={d.active_donations} />
      </div>

      <section className="card">
        <h2>Meals rescued per week</h2>
        <div className="bars" role="img" aria-label="Meals rescued per week for the last 8 weeks">
          {d.weekly_meals_rescued.map((w) => (
            <div key={w.label} className="bar-col">
              <span className="bar-value">{w.meals}</span>
              <div className="bar" style={{ height: `${(w.meals / max) * 100}%` }} />
              <span className="bar-label">{w.label}</span>
            </div>
          ))}
        </div>
      </section>

      <div className="stats-row">
        <Stat label="Verified organizations" value={d.verified_organizations} />
        <Stat label="Donors" value={d.donors} />
        <Stat label="Volunteers" value={d.volunteers} />
      </div>
    </div>
  );
}
