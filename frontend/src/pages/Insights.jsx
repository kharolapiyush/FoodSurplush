import { api } from '../api.js';
import { ErrorNote, Loading } from '../components.jsx';
import { usePoll } from '../util.js';

const SHORT_SLOTS = ['Morning', 'Afternoon', 'Evening', 'Night'];

export default function Insights() {
  const { data: d, error } = usePoll(() => api('/predictions'), [], 60000);
  if (error) return <ErrorNote error={error} />;
  if (!d) return <Loading />;

  const bt = d.backtest;
  const heatMax = Math.max(1, ...d.heatmap.flatMap((r) => r.slots));
  const locMax = Math.max(1, ...d.by_locality.map((l) => l.expected_meals));
  const beatsLastWeek = bt.mae_model < bt.mae_last_week;

  return (
    <div className="dash">
      <h1>AI insights: surplus food forecast</h1>
      <p className="muted">
        Estimates where and when surplus food is likely to appear in the next 7 days, and which organizations are likely to
        need it, so coordinators can line up NGOs and volunteers in advance. Predictions help planning only; they never
        replace human checks of food quality or safety.
      </p>

      <section className="card">
        <h2>How good is the model?</h2>
        <p className="muted">
          Backtest: trained on the weeks before {new Date(bt.test_window.from).toLocaleDateString('en-IN')}, then asked to predict
          the following week for every locality × weekday × time slot ({bt.cells} cells). Lower error is better.
        </p>
        <div className="stats-row">
          <div className="stat"><div className="stat-value">{bt.mae_model}</div><div className="stat-label">Model error (meals/cell)</div></div>
          <div className="stat"><div className="stat-value">{bt.mae_last_week}</div><div className="stat-label">Baseline: same as last week</div></div>
          <div className="stat"><div className="stat-value">{bt.mae_global_mean}</div><div className="stat-label">Baseline: overall average</div></div>
        </div>
        <p className={`banner ${beatsLastWeek ? 'banner-ok' : ''}`}>
          {beatsLastWeek
            ? `The model beats both baselines (${bt.improvement_vs_last_week_pct}% lower error than "same as last week").`
            : `The model beats the overall average but does not yet beat "same as last week" (${bt.improvement_vs_last_week_pct}% change). With more real data, a richer model (events, holidays, weather) is the next step.`}{' '}
          Trained on {d.training_rows} donations, mostly synthetic demo data, so these numbers say nothing yet about real-world accuracy.
        </p>
      </section>

      <section className="card">
        <h2>Likely surplus hotspots, next 7 days</h2>
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>When</th><th>Where</th><th>Expected meals</th><th>Chance of a donation</th><th>Organizations likely to need it</th></tr>
            </thead>
            <tbody>
              {d.hotspots.map((h) => (
                <tr key={`${h.date}-${h.slot}-${h.locality}`}>
                  <td><strong>{h.day_offset === 0 ? 'Today' : h.day_offset === 1 ? 'Tomorrow' : h.weekday}</strong><div className="tiny muted">{h.slot_label}</div></td>
                  <td>{h.locality}</td>
                  <td>~{h.expected_meals}</td>
                  <td>
                    <div className="prob"><div className="prob-fill" style={{ width: `${h.probability * 100}%` }} /></div>
                    <span className="tiny">{Math.round(h.probability * 100)}%</span>
                  </td>
                  <td>
                    {h.likely_organizations.length
                      ? h.likely_organizations.map((o) => `${o.org_name} (need ${Math.round(o.need_score * 100)}%)`).join(', ')
                      : <span className="muted">No verified NGO covers this area: a gap to fill</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="dash-grid">
        <section className="card">
          <h2>Typical week (expected meals)</h2>
          <table className="heatmap">
            <thead>
              <tr><th />{SHORT_SLOTS.map((s) => <th key={s}>{s}</th>)}</tr>
            </thead>
            <tbody>
              {d.heatmap.map((row) => (
                <tr key={row.weekday}>
                  <th>{row.weekday}</th>
                  {row.slots.map((v, i) => (
                    <td key={i} style={{ background: `rgba(29, 92, 58, ${0.08 + (v / heatMax) * 0.85})`, color: v / heatMax > 0.5 ? '#fff' : 'inherit' }}>
                      {v}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="card">
          <h2>Expected surplus by locality (7 days)</h2>
          <div className="hbars">
            {d.by_locality.map((l) => (
              <div key={l.locality} className="hbar-row">
                <span className="hbar-label">{l.locality}</span>
                <div className="hbar-track"><div className="hbar" style={{ width: `${(l.expected_meals / locMax) * 100}%` }} /></div>
                <span className="hbar-value">{l.expected_meals}</span>
              </div>
            ))}
          </div>
          <h3>Organization need scores</h3>
          <p className="tiny muted">Meals received per day in the last 28 days ÷ daily capacity, relative to the busiest organization. Used as 10% of the match score.</p>
          <ul className="need-list">
            {d.need_scores.map((n) => (
              <li key={n.org_name}>
                <strong>{n.org_name}</strong>: {Math.round(n.need_score * 100)}%
                <span className="muted tiny"> {n.utilization != null ? `(${Math.round(n.utilization * 100)}% of capacity used)` : '(no history yet)'}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section className="card">
        <h2>How the model works</h2>
        <ol className="explain">
          <li>Past donations are grouped by locality, weekday and time slot (morning, afternoon, evening, night).</li>
          <li>For each group, the forecast is a weighted average of the last {d.model.weeks} weeks, where each older week counts {d.model.decay}× as much as the one after it. Weeks with no donation count as zero.</li>
          <li>The share of recent weeks that had any donation gives the "chance of a donation".</li>
          <li>Organizations covering a hotspot are ranked by how much of their capacity they have recently used.</li>
        </ol>
      </section>
    </div>
  );
}
