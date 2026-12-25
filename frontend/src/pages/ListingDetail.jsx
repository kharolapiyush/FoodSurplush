import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Deadline, ErrorNote, FoodTag, Loading, SafetyFlags, ScoreBar, StatusBadge, StatusSteps, Timeline, useAction, useToast } from '../components.jsx';
import { fmtTime, usePoll } from '../util.js';

const REQUEST_LABEL = {
  pending: ['Request sent · waiting', 'badge-amber'],
  accepted: ['Accepted', 'badge-green'],
  declined: ['Declined', 'badge-red'],
  closed: ['Closed', 'badge-grey'],
};

function RequestStatus({ r }) {
  const [label, cls] = REQUEST_LABEL[r.status] || [r.status, 'badge-grey'];
  return (
    <div className="request-status">
      <span className={`badge ${cls}`}>{label}</span>
      {r.response_note && <span className="tiny muted">"{r.response_note}"</span>}
    </div>
  );
}

const STORAGE = { hot: 'Kept hot', refrigerated: 'Refrigerated', room: 'Room temperature' };

export default function ListingDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const [run, busy] = useAction();
  const { data: l, error, reload } = usePoll(() => api(`/listings/${id}`), [id]);
  const [note, setNote] = useState('');
  const toast = useToast();

  if (error && !l) return <ErrorNote error={error} />;
  if (!l) return <Loading />;

  const act = async (action, message) => {
    if (await run(() => api(`/listings/${l.id}/${action}`, { method: 'POST' }), message)) reload();
  };

  const requestByOrg = new Map((l.requests || []).map((r) => [r.ngo_id, r]));
  const sendRequests = async (ngoIds) => {
    const result = await run(() =>
      api(`/listings/${l.id}/requests`, { method: 'POST', body: { ngo_ids: ngoIds, message: note } })
    );
    if (result) {
      const names = result.sent.map((s) => s.org_name).join(', ');
      toast(`Request sent to ${names}. They have been notified.`);
      reload();
    }
  };
  const notYetRequested = (l.matches?.eligible || []).filter((m) => !requestByOrg.has(m.org_id)).map((m) => m.org_id);

  const isDonor = user.id === l.donor_id;
  const isNgo = user.role === 'ngo' && user.id === l.ngo_id;
  const isVolunteer = user.role === 'volunteer' && user.id === l.volunteer_id;
  const involved = isDonor || isNgo || isVolunteer || user.role === 'admin';

  const actions = [];
  if (isDonor && ['open', 'claimed'].includes(l.status)) actions.push(['cancel', 'Cancel listing', 'Listing cancelled.', 'btn-ghost']);
  if (user.role === 'ngo' && l.status === 'open' && l.my_match?.eligible) actions.push(['claim', `Claim ${l.quantity_meals} meals`, 'Claimed. Volunteers can now see this pickup.', 'btn-primary']);
  if (isNgo && l.status === 'claimed') actions.push(['release', 'Release claim', 'Released.', 'btn-ghost']);
  if (user.role === 'volunteer' && l.status === 'claimed' && !l.volunteer_id) actions.push(['assign', 'Accept pickup', 'Pickup accepted.', 'btn-primary']);
  if (isVolunteer && l.status === 'assigned') actions.push(['collect', "I've collected it", 'Marked as collected.', 'btn-primary']);
  if ((isVolunteer || isNgo) && l.status === 'collected') actions.push(['deliver', isNgo ? 'Mark received' : "I've delivered it", 'Delivered. Meals rescued!', 'btn-primary']);

  return (
    <div className="detail">
      <Link to="/dashboard" className="back">← Back to dashboard</Link>
      <div className="detail-head">
        <div>
          <h1>{l.title}</h1>
          <div className="meta">
            <FoodTag type={l.food_type} />
            <span>{l.quantity_meals} meals</span>
            <span>📍 {l.locality}</span>
            <StatusBadge status={l.status} />
            <Deadline listing={l} />
          </div>
        </div>
        <div className="actions">
          {actions.map(([action, label, msg, cls]) => (
            <button key={action} className={`btn ${cls}`} disabled={busy} onClick={() => act(action, msg)}>
              {label}
            </button>
          ))}
        </div>
      </div>

      <StatusSteps status={l.status} />

      <div className="detail-grid">
        <section className="card">
          <h2>Details</h2>
          <dl className="facts">
            <dt>Donor</dt><dd>{l.donor_name}{l.donor_type ? ` (${l.donor_type})` : ''}</dd>
            <dt>Prepared</dt><dd>{fmtTime(l.prepared_at)}</dd>
            <dt>Collect before</dt><dd>{fmtTime(l.deadline_at)}</dd>
            <dt>Storage</dt><dd>{STORAGE[l.storage] || 'Not specified'}</dd>
            <dt>Packed</dt><dd>{l.packed ? 'Yes' : 'No'}</dd>
            <dt>Allergens</dt><dd>{l.allergens || 'Not given'}</dd>
            {l.address && (<><dt>Pickup point</dt><dd>{l.address}</dd></>)}
            {l.notes && (<><dt>Notes</dt><dd>{l.notes}</dd></>)}
            {l.ngo_name && (<><dt>NGO</dt><dd>{l.ngo_name}{involved && l.ngo_phone ? ` · ${l.ngo_phone}` : ''}</dd></>)}
            {l.volunteer_name && (<><dt>Volunteer</dt><dd>{l.volunteer_name}{involved && l.volunteer_phone ? ` · ${l.volunteer_phone}` : ''}</dd></>)}
            {involved && l.donor_phone && !isDonor && (<><dt>Donor phone</dt><dd>{l.donor_phone}</dd></>)}
          </dl>
          <SafetyFlags flags={l.safety_flags} />
        </section>

        <section className="card">
          <h2>Activity</h2>
          <Timeline events={l.events} />
        </section>
      </div>

      {l.matches && (
        <section className="card">
          <h2>Best-matched organizations</h2>
          <p className="muted">
            Score = 40% distance + 30% capacity + 20% time margin + 10% recent need. Only verified organizations that accept
            this food type, cover this area, have capacity and can arrive before the deadline are eligible. Send a pickup request
            to notify an organization directly; the first one to accept gets the food and the other requests close automatically.
          </p>
          {l.matches.eligible.length > 0 && isDonor && (
            <div className="request-bar">
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={300}
                placeholder="Optional message to the NGO, e.g. 'Food is packed in 4 trays, come to the back gate'"
                aria-label="Message to the organization"
              />
              <button
                className="btn btn-primary"
                disabled={busy || !notYetRequested.length}
                onClick={() => sendRequests(notYetRequested)}
              >
                {notYetRequested.length ? `Request all ${notYetRequested.length}` : 'All requested'}
              </button>
            </div>
          )}
          {l.matches.eligible.length ? (
            <div className="matches">
              {l.matches.eligible.map((m, i) => {
                const r = requestByOrg.get(m.org_id);
                return (
                  <div key={m.org_id} className="match-row with-action">
                    <div className="match-rank">#{i + 1}</div>
                    <div className="match-main">
                      <strong>{m.org_name}</strong> <span className="muted">· {m.locality}</span>
                      <ul className="reasons">{m.reasons.map((x) => <li key={x}>{x}</li>)}</ul>
                    </div>
                    <ScoreBar score={m.score} />
                    <div className="match-action">
                      {r ? (
                        <RequestStatus r={r} />
                      ) : isDonor ? (
                        <button className="btn btn-ghost" disabled={busy} onClick={() => sendRequests([m.org_id])}>
                          Send request
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="banner">No verified organization can take this food before the deadline. Consider extending the deadline if the food stays safe.</p>
          )}
          {l.matches.ineligible.length > 0 && (
            <details>
              <summary>{l.matches.ineligible.length} organizations not eligible</summary>
              <ul>{l.matches.ineligible.map((m) => <li key={m.org_id}><strong>{m.org_name}</strong>: {m.reason}</li>)}</ul>
            </details>
          )}
        </section>
      )}

      {!l.matches && l.requests?.length > 0 && (
        <section className="card">
          <h2>Pickup requests</h2>
          <ul className="request-list">
            {l.requests.map((r) => (
              <li key={r.id}>
                <strong>{r.org_name}</strong> <RequestStatus r={r} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {l.my_match && !l.my_match.eligible && (
        <p className="banner">You can't claim this listing: {l.my_match.reason}.</p>
      )}
    </div>
  );
}
