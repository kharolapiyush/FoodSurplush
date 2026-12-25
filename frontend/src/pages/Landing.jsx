import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Stat, useToast } from '../components.jsx';
import { DEMO_ACCOUNTS, DEMO_PASSWORD, usePoll } from '../util.js';

const STEPS = [
  { who: 'Donor', icon: '🍲', text: 'Lists surplus food with quantity, food type, preparation time, pickup place and deadline.' },
  { who: 'Matching', icon: '🧭', text: 'Ranks verified NGOs nearby by distance, capacity, deadline and recent need.' },
  { who: 'NGO', icon: '🏠', text: 'Claims the food it can distribute. Only admin-verified organizations can claim.' },
  { who: 'Volunteer', icon: '🛵', text: 'Accepts the pickup, collects from the donor and marks it delivered.' },
];

export function DemoLogins() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  return (
    <div className="demo-grid">
      {DEMO_ACCOUNTS.map((a) => (
        <button
          key={a.email}
          className="demo-btn"
          onClick={async () => {
            try {
              await login(a.email, DEMO_PASSWORD);
              navigate('/dashboard');
            } catch (e) {
              toast(e.message, 'error');
            }
          }}
        >
          <span className="demo-role">{a.role}</span>
          <span>{a.name}</span>
        </button>
      ))}
    </div>
  );
}

export default function Landing() {
  const { user } = useAuth();
  const { data: impact } = usePoll(() => api('/impact'), [], 15000);
  return (
    <>
      <section className="hero">
        <div>
          <p className="eyebrow">Dehradun pilot · student prototype</p>
          <h1>Surplus food should feed people, not bins.</h1>
          <p className="lead">
            FoodBridge connects restaurants, canteens, caterers and households that have extra food with verified NGOs and
            volunteers who can get it to people in time.
          </p>
          <div className="hero-actions">
            {user ? (
              <Link to="/dashboard" className="btn btn-primary btn-lg">Go to your dashboard</Link>
            ) : (
              <>
                <Link to="/register" className="btn btn-primary btn-lg">Join FoodBridge</Link>
                <Link to="/login" className="btn btn-ghost btn-lg">Log in</Link>
              </>
            )}
          </div>
        </div>
        <div className="hero-stats card">
          <Stat label="Meals rescued" value={impact?.meals_rescued?.toLocaleString('en-IN')} />
          <Stat label="Donations delivered" value={impact?.donations_completed} />
          <Stat label="Collection rate" value={impact?.collection_rate != null ? `${impact.collection_rate}%` : null} />
          <Stat label="Verified NGOs" value={impact?.verified_organizations} />
          <p className="tiny muted">Includes synthetic demo history used to train the prediction model.</p>
        </div>
      </section>

      <section>
        <h2>How it works</h2>
        <div className="steps-grid">
          {STEPS.map((s, i) => (
            <div key={s.who} className="card step-card">
              <div className="step-icon">{s.icon}</div>
              <div className="step-num">Step {i + 1} · {s.who}</div>
              <p>{s.text}</p>
            </div>
          ))}
        </div>
      </section>

      {!user && (
        <section className="card demo-card">
          <h2>Try it with a demo account</h2>
          <p className="muted">
            One click logs you in. Open two browser windows (for example a donor and an NGO) to see one person's action
            show up for the other within a few seconds. Password for every demo account: <code>{DEMO_PASSWORD}</code>
          </p>
          <DemoLogins />
        </section>
      )}
    </>
  );
}
