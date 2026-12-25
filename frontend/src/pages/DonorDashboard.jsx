import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Empty, ErrorNote, ListingCard, Loading, Stat, useAction } from '../components.jsx';
import { toLocalInput, usePoll } from '../util.js';

const ACTIVE = ['open', 'claimed', 'assigned', 'collected'];

function emptyForm(locality) {
  const now = Date.now();
  return {
    title: '', food_type: 'veg', quantity_meals: 20,
    prepared_at: toLocalInput(now - 30 * 60000), deadline_at: toLocalInput(now + 3 * 3600000),
    locality, address: '', notes: '', storage: 'hot', packed: true, allergens: '', hygiene_confirmed: false,
  };
}

function ListingForm({ onCreated }) {
  const { user } = useAuth();
  const { data: localities } = usePoll(() => api('/localities'), [], 600000);
  const [form, setForm] = useState(() => emptyForm(user.locality));
  const [error, setError] = useState('');
  const [run, busy] = useAction();
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    const body = {
      ...form,
      prepared_at: form.prepared_at ? new Date(form.prepared_at).toISOString() : null,
      deadline_at: new Date(form.deadline_at).toISOString(),
    };
    try {
      const created = await run(() => api('/listings', { method: 'POST', body }), 'Food listed. Matching NGOs can see it now.');
      if (created) {
        setForm(emptyForm(user.locality));
        onCreated(created);
      }
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <form className="card form" onSubmit={submit}>
      <h2>List surplus food</h2>
      <label>
        What food is it?
        <input value={form.title} onChange={set('title')} placeholder="e.g. Veg biryani, dal and rotis" required />
      </label>
      <div className="grid-3">
        <label>
          Type
          <select value={form.food_type} onChange={set('food_type')}>
            <option value="veg">Veg</option>
            <option value="nonveg">Non-veg</option>
          </select>
        </label>
        <label>
          Quantity (meals)
          <input type="number" min="1" max="5000" value={form.quantity_meals} onChange={set('quantity_meals')} required />
        </label>
        <label>
          Pickup locality
          <select value={form.locality} onChange={set('locality')}>
            {localities?.map((l) => <option key={l.name}>{l.name}</option>)}
          </select>
        </label>
        <label>
          Prepared at
          <input type="datetime-local" value={form.prepared_at} onChange={set('prepared_at')} />
        </label>
        <label>
          Collect before
          <input type="datetime-local" value={form.deadline_at} onChange={set('deadline_at')} required />
        </label>
        <label>
          Stored as
          <select value={form.storage} onChange={set('storage')}>
            <option value="hot">Kept hot</option>
            <option value="refrigerated">Refrigerated</option>
            <option value="room">Room temperature</option>
            <option value="">Not sure</option>
          </select>
        </label>
      </div>
      <label>
        Pickup address / instructions
        <input value={form.address} onChange={set('address')} placeholder="Gate, floor, landmark" />
      </label>
      <label>
        Allergens
        <input value={form.allergens} onChange={set('allergens')} placeholder='e.g. nuts, dairy, gluten, or "none"' />
      </label>
      <div className="checks">
        <label className="check"><input type="checkbox" checked={form.packed} onChange={set('packed')} /> Food is covered / packed</label>
        <label className="check"><input type="checkbox" checked={form.hygiene_confirmed} onChange={set('hygiene_confirmed')} /> I confirm the food was handled hygienically</label>
      </div>
      <ErrorNote error={error} />
      <button className="btn btn-primary" disabled={busy}>{busy ? 'Listing…' : 'List food'}</button>
      <p className="tiny muted">FoodBridge records these details and flags missing ones; it does not certify food as safe.</p>
    </form>
  );
}

export default function DonorDashboard() {
  const navigate = useNavigate();
  const [tab, setTab] = useState('active');
  const { data: listings, error, reload } = usePoll(() => api('/listings?scope=mine'));
  const { data: stats, reload: reloadStats } = usePoll(() => api('/me/stats'), [], 15000);

  const shown = listings?.filter((l) => (tab === 'active' ? ACTIVE.includes(l.status) : !ACTIVE.includes(l.status)));

  return (
    <div className="dash">
      <div className="dash-head">
        <h1>Donor dashboard</h1>
        <div className="stats-row">
          <Stat label="Meals delivered" value={stats?.meals_delivered} />
          <Stat label="Donations delivered" value={stats?.delivered} />
          <Stat label="Active now" value={stats?.active} />
          <Stat label="Not collected" value={stats?.expired} />
        </div>
      </div>
      <div className="dash-grid">
        <ListingForm
          onCreated={(l) => {
            reload();
            reloadStats();
            navigate(`/listings/${l.id}`);
          }}
        />
        <section>
          <div className="tabs">
            <button className={tab === 'active' ? 'active' : ''} onClick={() => setTab('active')}>Active</button>
            <button className={tab === 'past' ? 'active' : ''} onClick={() => setTab('past')}>Past</button>
          </div>
          <ErrorNote error={error} />
          {!listings ? (
            <Loading />
          ) : shown.length ? (
            shown.map((l) => <ListingCard key={l.id} listing={l} />)
          ) : (
            <Empty>{tab === 'active' ? 'No active listings. List food using the form.' : 'No past listings yet.'}</Empty>
          )}
        </section>
      </div>
    </div>
  );
}
