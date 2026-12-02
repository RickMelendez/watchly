import { Link } from "react-router-dom";
import WatchlyMark from "./WatchlyMark";
import "./site.css";

const COLUMNS = [
  { title: "Product", links: [["/pricing", "Pricing"], ["/docs", "Docs"]] },
  { title: "Account", links: [["/login", "Log in"], ["/register", "Start free"]] },
];

export default function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="site-footer__columns">
        {COLUMNS.map(({ title, links }) => (
          <div key={title}>
            <p>{title}</p>
            {links.map(([to, label]) => <Link key={to} to={to}>{label}</Link>)}
          </div>
        ))}
      </div>
      <div className="site-footer__mark" aria-hidden="true">
        <WatchlyMark size={160} />
        <span>Watchly</span>
      </div>
      <div className="site-footer__bottom">
        <span>© {new Date().getFullYear()} Watchly</span>
        <span>Built by Ricardo Sánchez</span>
      </div>
    </footer>
  );
}
