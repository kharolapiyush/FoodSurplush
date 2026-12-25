import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { ErrorNote } from '../components.jsx';
import { usePoll } from '../util.js';
import { DemoLogins } from './Landing.jsx';

export function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await login(email, password);
      navigate('/dashboard');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-wrap">
      <form className="card form auth-card" onSubmit={submit}>
        <h1>Log in</h1>
        <label>
          Email
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
        </label>
        <label>
          Password
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" />
        </label>
        <ErrorNote error={error} />
        <button className="btn btn-primary" disabled={busy}>{busy ? 'Logging in…' : 'Log in'}</button>
        <p className="muted">
          New here? <Link to="/register">Create an account</Link>
        </p>
      </form>
      <div className="card auth-card">
        <h2>Demo accounts</h2>
        <p className="muted">Password for all: <code>demo1234</code></p>
        <DemoLogins />
      </div>
    </div>
  );
}

const ROLES = [
  { id: 'donor', title: 'Donor', text: 'I have surplus food to give' },
  { id: 'ngo', title: 'NGO / shelter', text: 'We distribute food to people' },
  { id: 'volunteer', title: 'Volunteer', text: 'I can pick up and deliver' },
];

export function Register() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const { data: localities } = usePoll(() => api('/localities'), [], 600000);
  const [form, setForm] = useState({
    role: 'donor', name: '', email: '', password: '', phone: '', locality: '', donor_type: 'Restaurant',
    org_name: '', registration_no: '', service_radius_km: 5, daily_capacity: 100, accepts_veg: true, accepts_nonveg: true,
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await register(form);
      navigate('/dashboard');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-wrap single">
      <form className="card form auth-card wide" onSubmit={submit}>
        <h1>Join FoodBridge</h1>
        <div className="role-picker">
          {ROLES.map((r) => (
            <button
              type="button"
              key={r.id}
              className={`role-option ${form.role === r.id ? 'active' : ''}`}
              onClick={() => setForm({ ...form, role: r.id })}
            >
              <strong>{r.title}</strong>
              <span>{r.text}</span>
            </button>
          ))}
        </div>

        <div className="grid-2">
          <label>
            {form.role === 'ngo' ? 'Contact person' : form.role === 'donor' ? 'Name or business name' : 'Your name'}
            <input value={form.name} onChange={set('name')} required />
          </label>
          <label>
            Phone
            <input value={form.phone} onChange={set('phone')} placeholder="Shown only to people on a matched donation" />
          </label>
          <label>
            Email
            <input type="email" value={form.email} onChange={set('email')} required />
          </label>
          <label>
            Password
            <input type="password" value={form.password} onChange={set('password')} minLength={6} required />
          </label>
          <label>
            Locality
            <select value={form.locality} onChange={set('locality')} required>
              <option value="">Choose…</option>
              {localities?.map((l) => (
                <option key={l.name}>{l.name}</option>
              ))}
            </select>
          </label>
          {form.role === 'donor' && (
            <label>
              Donor type
              <select value={form.donor_type} onChange={set('donor_type')}>
                {['Restaurant', 'Café', 'Canteen', 'Wedding / event venue', 'Caterer', 'Individual'].map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
          )}
        </div>

        {form.role === 'ngo' && (
          <fieldset>
            <legend>Organization details</legend>
            <div className="grid-2">
              <label>
                Organization name
                <input value={form.org_name} onChange={set('org_name')} required />
              </label>
              <label>
                Registration number
                <input value={form.registration_no} onChange={set('registration_no')} placeholder="Used by the admin to verify you" />
              </label>
              <label>
                Service radius (km)
                <input type="number" min="1" max="50" value={form.service_radius_km} onChange={set('service_radius_km')} />
              </label>
              <label>
                Meals you can distribute per day
                <input type="number" min="1" max="5000" value={form.daily_capacity} onChange={set('daily_capacity')} />
              </label>
            </div>
            <div className="checks">
              <label className="check"><input type="checkbox" checked={form.accepts_veg} onChange={set('accepts_veg')} /> Accept veg food</label>
              <label className="check"><input type="checkbox" checked={form.accepts_nonveg} onChange={set('accepts_nonveg')} /> Accept non-veg food</label>
            </div>
            <p className="muted tiny">New organizations can claim food only after an admin verifies them.</p>
          </fieldset>
        )}

        <ErrorNote error={error} />
        <button className="btn btn-primary" disabled={busy}>{busy ? 'Creating account…' : 'Create account'}</button>
        <p className="muted">
          Already have an account? <Link to="/login">Log in</Link>
        </p>
      </form>
    </div>
  );
}
