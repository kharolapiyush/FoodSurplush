import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { ErrorNote, FoodTag, Loading, StatusBadge, useAction } from '../components.jsx';
import { fmtTime, usePoll } from '../util.js';

export default function AdminDashboard() {
  const [run, busy] = useAction();
  const orgs = usePoll(() => api('/admin/organizations'));
  const listings = usePoll(() => api('/listings'));

  const setVerified = async (o, verified) => {
    const ok = await run(
      () => api(`/admin/organizations/${o.user_id}/verify`, { method: 'POST', body: { verified } }),
      verified ? `${o.org_name} is now verified.` : `${o.org_name} is no longer verified.`
    );
    if (ok) orgs.reload();
  };

  const live = listings.data?.filter((l) => l.source === 'live') || [];

  return (
    <div className="dash">
      <h1>Admin</h1>

      <section className="card">
        <h2>Organizations</h2>
        <p className="muted">Check each organization's registration before verifying. Only verified organizations get matches.</p>
        <ErrorNote error={orgs.error} />
        {!orgs.data ? (
          <Loading />
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Organization</th><th>Contact</th><th>Area</th><th>Capacity</th><th>Food</th><th>Status</th><th />
                </tr>
              </thead>
              <tbody>
                {orgs.data.map((o) => (
                  <tr key={o.user_id}>
                    <td><strong>{o.org_name}</strong><div className="tiny muted">Reg. {o.registration_no || '—'}</div></td>
                    <td>{o.contact_name}<div className="tiny muted">{o.email}</div></td>
                    <td>{o.locality}<div className="tiny muted">{o.service_radius_km} km radius</div></td>
                    <td>{o.daily_capacity}/day</td>
                    <td>{[o.accepts_veg && 'Veg', o.accepts_nonveg && 'Non-veg'].filter(Boolean).join(', ')}</td>
                    <td>{o.verified ? <span className="badge badge-green">Verified</span> : <span className="badge badge-amber">Pending</span>}</td>
                    <td>
                      {o.verified ? (
                        <button className="btn btn-ghost" disabled={busy} onClick={() => setVerified(o, false)}>Revoke</button>
                      ) : (
                        <button className="btn btn-primary" disabled={busy} onClick={() => setVerified(o, true)}>Verify</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <h2>Live donations</h2>
        <p className="muted">Donations listed on the platform (seeded synthetic history is hidden here).</p>
        {!listings.data ? (
          <Loading />
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Food</th><th>Donor</th><th>Meals</th><th>Deadline</th><th>NGO</th><th>Volunteer</th><th>Safety</th><th>Status</th></tr>
              </thead>
              <tbody>
                {live.map((l) => (
                  <tr key={l.id}>
                    <td><Link to={`/listings/${l.id}`}>{l.title}</Link> <FoodTag type={l.food_type} /></td>
                    <td>{l.donor_name}<div className="tiny muted">{l.locality}</div></td>
                    <td>{l.quantity_meals}</td>
                    <td>{fmtTime(l.deadline_at)}</td>
                    <td>{l.ngo_name || '—'}</td>
                    <td>{l.volunteer_name || '—'}</td>
                    <td>{l.safety_flags.length ? <span className="safety-chip">⚠ {l.safety_flags.length}</span> : '✓'}</td>
                    <td><StatusBadge status={l.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
