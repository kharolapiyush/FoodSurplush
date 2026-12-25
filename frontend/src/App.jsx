import { Link, NavLink, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { useAuth } from './auth.jsx';
import { ROLE_LABEL } from './util.js';
import Landing from './pages/Landing.jsx';
import { Login, Register } from './pages/Auth.jsx';
import DonorDashboard from './pages/DonorDashboard.jsx';
import NgoDashboard from './pages/NgoDashboard.jsx';
import VolunteerDashboard from './pages/VolunteerDashboard.jsx';
import AdminDashboard from './pages/AdminDashboard.jsx';
import ListingDetail from './pages/ListingDetail.jsx';
import Impact from './pages/Impact.jsx';
import Insights from './pages/Insights.jsx';
import { Loading } from './components.jsx';
import NotificationBell from './NotificationBell.jsx';

function Dashboard() {
  const { user } = useAuth();
  if (user.role === 'donor') return <DonorDashboard />;
  if (user.role === 'ngo') return <NgoDashboard />;
  if (user.role === 'volunteer') return <VolunteerDashboard />;
  return <AdminDashboard />;
}

function Protected({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <Loading />;
  return user ? children : <Navigate to="/login" replace />;
}

function Nav() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  return (
    <header className="nav">
      <div className="nav-inner">
        <Link to="/" className="brand">
          <img src="/favicon.svg" alt="" width="28" height="28" />
          FoodBridge
        </Link>
        <nav className="nav-links">
          {user && <NavLink to="/dashboard">Dashboard</NavLink>}
          <NavLink to="/impact">Impact</NavLink>
          {user && <NavLink to="/insights">AI insights</NavLink>}
        </nav>
        <div className="nav-user">
          {user ? (
            <>
              <NotificationBell />
              <span className="user-chip">
                <span className={`role-dot role-${user.role}`} />
                {user.org_name || user.name}
                <span className="muted"> · {ROLE_LABEL[user.role]}</span>
              </span>
              <button
                className="btn btn-ghost"
                onClick={async () => {
                  await logout();
                  navigate('/');
                }}
              >
                Log out
              </button>
            </>
          ) : (
            <>
              <Link to="/login" className="btn btn-ghost">
                Log in
              </Link>
              <Link to="/register" className="btn btn-primary">
                Join
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

export default function App() {
  return (
    <>
      <Nav />
      <main className="container">
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/impact" element={<Impact />} />
          <Route path="/dashboard" element={<Protected><Dashboard /></Protected>} />
          <Route path="/listings/:id" element={<Protected><ListingDetail /></Protected>} />
          <Route path="/insights" element={<Protected><Insights /></Protected>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <footer className="footer">
        FoodBridge is a student prototype. It does not certify food as safe; everyone involved must follow
        applicable food-safety practices.
      </footer>
    </>
  );
}
