import { Link } from "react-router-dom";
import WatchlyMark from "./WatchlyMark";
import "./site.css";

const LINKS = [
  { to: "/pricing", label: "Pricing" },
  { to: "/docs", label: "Docs" },
];

export default function SiteNav({ active }) {
  return (
    <header className="site-nav">
      <Link to="/" className="site-logo"><WatchlyMark /> Watchly</Link>
      <nav className="site-nav__links" aria-label="Main">
        {LINKS.map(({ to, label }) => (
          <Link key={to} to={to} className={active === to ? "is-active" : undefined}>{label}</Link>
        ))}
        <Link to="/login">Log in</Link>
        <Link to="/register" className="site-btn site-btn--ink site-btn--small">Start free</Link>
      </nav>
    </header>
  );
}
