import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Empty, ErrorNote, ListingCard, Loading, Stat, useAction } from '../components.jsx';
import { usePoll } from '../util.js';

function PickupRoute({ l }) {
  return (
    <div className="route">
      <div>
        <span className="muted tiny">PICK UP FROM</span>
        <strong>{l.donor_name}</strong>
        <span>{l.address || l.locality}{l.donor_phone ? ` · ${l.donor_phone}` : ''}</span>
      </div>
      <span className="route-arrow">→</span>
      <div>
        <span className="muted tiny">DELIVER TO</span>
        <strong>{l.ngo_name}</strong>
        <span>{l.ngo_phone || ''}</span>
      </div>
    </div>
  );
}

export default function VolunteerDashboard() {
  const { user } = useAuth();
  const [run, busy] = useAction();
  const { data, error, reload } = usePoll(() => api('/volunteer/tasks'));
  const { data: stats, reload: reloadStats } = usePoll(() => api('/me/stats'), [], 15000);

  const act = async (id, action, message) => {
    if (await run(() => api(`/listings/${id}/${action}`, { method: 'POST' }), message)) {
      reload();
      reloadStats();
    }
  };

  return (
    <div className="dash">
      <div className="dash-head">
        <h1>Hi {user.name.split(' ')[0]}, thanks for helping</h1>
        <div className="stats-row">
          <Stat label="Deliveries" value={stats?.delivered} />
          <Stat label="Meals delivered" value={stats?.meals_delivered} />
          <Stat label="Current tasks" value={data?.mine.length} />
          <Stat label="Your area" value={user.locality} />
        </div>
      </div>
      <ErrorNote error={error} />
      {!data ? (
        <Loading />
      ) : (
        <div className="dash-grid">
          <section>
            <h2>Your pickups</h2>
            {data.mine.length ? (
              data.mine.map((l) => (
                <ListingCard key={l.id} listing={l} extra={<PickupRoute l={l} />}>
                  {l.status === 'assigned' && (
                    <button className="btn btn-primary" disabled={busy} onClick={() => act(l.id, 'collect', 'Marked as collected.')}>
                      I've collected it
                    </button>
                  )}
                  {l.status === 'collected' && (
                    <button className="btn btn-primary" disabled={busy} onClick={() => act(l.id, 'deliver', `Delivered! ${l.quantity_meals} meals rescued.`)}>
                      I've delivered it
                    </button>
                  )}
                </ListingCard>
              ))
            ) : (
              <Empty>No pickups yet. Accept one from the list.</Empty>
            )}
            {data.history.length > 0 && (
              <>
                <h3>Recent</h3>
                {data.history.map((l) => <ListingCard key={l.id} listing={l} />)}
              </>
            )}
          </section>
          <section>
            <h2>Pickups that need a volunteer</h2>
            <p className="muted">An NGO has claimed this food. Nearest deadline first.</p>
            {data.available.length ? (
              data.available.map((l) => (
                <ListingCard
                  key={l.id}
                  listing={l}
                  extra={<p className="muted tiny">{l.distance_from_you_km} km from your area · deliver to {l.ngo_name}</p>}
                >
                  <button className="btn btn-primary" disabled={busy} onClick={() => act(l.id, 'assign', 'Pickup accepted. Details are in "Your pickups".')}>
                    Accept pickup
                  </button>
                </ListingCard>
              ))
            ) : (
              <Empty>No pickups waiting right now. This page refreshes on its own.</Empty>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
