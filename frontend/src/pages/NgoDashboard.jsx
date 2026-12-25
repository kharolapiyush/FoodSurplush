import { useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Empty, ErrorNote, ListingCard, Loading, ScoreBar, Stat, useAction } from '../components.jsx';
import { usePoll } from '../util.js';

export default function NgoDashboard() {
  const { user } = useAuth();
  const [run, busy] = useAction();
  const [showIneligible, setShowIneligible] = useState(false);
  const [declining, setDeclining] = useState(null);
  const [reason, setReason] = useState('');
  const requests = usePoll(() => api('/ngo/requests'));
  const sugg = usePoll(() => api('/ngo/suggestions'));
  const mine = usePoll(() => api('/listings?scope=mine'));
  const { data: stats } = usePoll(() => api('/me/stats'), [], 15000);

  const reloadAll = () => {
    requests.reload();
    sugg.reload();
    mine.reload();
  };
  const respond = async (requestId, action, body, message) => {
    if (await run(() => api(`/requests/${requestId}/${action}`, { method: 'POST', body }), message)) {
      setDeclining(null);
      setReason('');
      reloadAll();
    }
  };
  const act = async (id, action, message) => {
    if (await run(() => api(`/listings/${id}/${action}`, { method: 'POST' }), message)) reloadAll();
  };

  const active = mine.data?.filter((l) => ['claimed', 'assigned', 'collected'].includes(l.status)) || [];
  const recent = mine.data?.filter((l) => ['delivered', 'expired'].includes(l.status)).slice(0, 5) || [];

  return (
    <div className="dash">
      <div className="dash-head">
        <h1>{user.org_name}</h1>
        <div className="stats-row">
          <Stat label="Capacity left today" value={sugg.data?.remaining_capacity} hint={`of ${user.daily_capacity} meals`} />
          <Stat label="Meals received" value={stats?.meals_delivered} />
          <Stat label="In progress" value={stats?.active} />
          <Stat label="Service radius" value={`${user.service_radius_km} km`} hint={user.locality} />
        </div>
      </div>

      {!user.verified && (
        <div className="banner">
          <strong>Verification pending.</strong> An admin must check your organization before you can see matches and
          claim food. This protects donors and the people you serve.
        </div>
      )}

      {requests.data?.length > 0 && (
        <section className="card requests-inbox">
          <h2>📩 Pickup requests for you ({requests.data.length})</h2>
          <p className="muted">Donors picked your organization. Accepting claims the food for you; the donor is notified either way.</p>
          {requests.data.map((r) => (
            <ListingCard
              key={r.request_id}
              listing={r.listing}
              extra={
                <>
                  {r.message && <p className="donor-message">💬 “{r.message}” — {r.listing.donor_name}</p>}
                  {r.match && !r.match.eligible && <p className="banner">You can't accept right now: {r.match.reason}.</p>}
                  {declining === r.request_id && (
                    <div className="request-bar">
                      <input
                        autoFocus
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        maxLength={300}
                        placeholder="Optional reason, e.g. 'No vehicle available tonight'"
                        aria-label="Reason for declining"
                      />
                      <button className="btn btn-primary" disabled={busy} onClick={() => respond(r.request_id, 'decline', { note: reason }, 'Declined. The donor has been told.')}>
                        Send decline
                      </button>
                      <button className="btn btn-ghost" onClick={() => setDeclining(null)}>Back</button>
                    </div>
                  )}
                </>
              }
            >
              {declining !== r.request_id && (
                <>
                  <button className="btn btn-ghost" disabled={busy} onClick={() => setDeclining(r.request_id)}>Decline</button>
                  <button
                    className="btn btn-primary"
                    disabled={busy || (r.match && !r.match.eligible)}
                    onClick={() => respond(r.request_id, 'accept', undefined, 'Accepted! The donor and volunteers have been notified.')}
                  >
                    Accept {r.listing.quantity_meals} meals
                  </button>
                </>
              )}
            </ListingCard>
          ))}
        </section>
      )}

      <div className="dash-grid">
        <section>
          <h2>Suggested for you</h2>
          <p className="muted">Open donations you can reach before the deadline, ranked by match score.</p>
          <ErrorNote error={sugg.error} />
          {!sugg.data ? (
            <Loading />
          ) : !sugg.data.verified ? (
            <Empty>Matches appear here once you are verified.</Empty>
          ) : sugg.data.suggestions.length ? (
            sugg.data.suggestions.map(({ listing, match }) => (
              <ListingCard
                key={listing.id}
                listing={listing}
                extra={
                  <div className="match-box">
                    {listing.requested_you && <span className="badge badge-amber requested-tag">Donor requested you</span>}
                    <ScoreBar score={match.score} />
                    <ul className="reasons">
                      {match.reasons.map((r) => <li key={r}>{r}</li>)}
                    </ul>
                  </div>
                }
              >
                <button className="btn btn-primary" disabled={busy} onClick={() => act(listing.id, 'claim', 'Claimed. Volunteers can now see this pickup.')}>
                  Claim {listing.quantity_meals} meals
                </button>
              </ListingCard>
            ))
          ) : (
            <Empty>No open donations match you right now. This page refreshes on its own.</Empty>
          )}

          {sugg.data?.not_eligible?.length > 0 && (
            <div className="ineligible">
              <button className="link-btn" onClick={() => setShowIneligible(!showIneligible)}>
                {showIneligible ? 'Hide' : 'Show'} {sugg.data.not_eligible.length} open donations you can't take, and why
              </button>
              {showIneligible && (
                <ul>
                  {sugg.data.not_eligible.map(({ listing, match }) => (
                    <li key={listing.id}>
                      <strong>{listing.title}</strong> ({listing.locality}): {match.reason}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>

        <section>
          <h2>Your claimed food</h2>
          {!mine.data ? (
            <Loading />
          ) : active.length ? (
            active.map((l) => (
              <ListingCard key={l.id} listing={l}>
                {l.status === 'claimed' && (
                  <button className="btn btn-ghost" disabled={busy} onClick={() => act(l.id, 'release', 'Released. The listing is open to others again.')}>
                    Release
                  </button>
                )}
                {l.status === 'claimed' && <span className="muted tiny">Waiting for a volunteer</span>}
                {l.status === 'collected' && (
                  <button className="btn btn-primary" disabled={busy} onClick={() => act(l.id, 'deliver', 'Marked as received. Thank you!')}>
                    Mark received
                  </button>
                )}
              </ListingCard>
            ))
          ) : (
            <Empty>Nothing in progress.</Empty>
          )}
          {recent.length > 0 && (
            <>
              <h3>Recent</h3>
              {recent.map((l) => <ListingCard key={l.id} listing={l} />)}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
