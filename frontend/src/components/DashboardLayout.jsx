import React, { useState, useEffect } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { LogOut, Plus, RefreshCw, Search } from "lucide-react";

import WatchlyMark from "./site/WatchlyMark";
import { getProfile } from "../services/api";

// One flat list, text only, as in the Figma dashboard.
const NAV = [
    { label: "Overview", path: "/dashboard" },
    { label: "Websites", path: "/dashboard/websites" },
    { label: "Uptime", path: "/dashboard/uptime" },
    { label: "Incidents", path: "/dashboard/incidents" },
    { label: "Alerts", path: "/dashboard/alerts" },
    { label: "Logs", path: "/dashboard/logs" },
    { label: "Traffic", path: "/dashboard/traffic" },
    { label: "Agent runs", path: "/dashboard/agent-runs" },
    { label: "API monitoring", path: "/dashboard/api-monitoring" },
    { label: "Containers", path: "/dashboard/containers" },
    { label: "Deployments", path: "/dashboard/deployments" },
    { label: "Pipelines", path: "/dashboard/pipelines" },
    { label: "Security", path: "/dashboard/security" },
    { label: "Analytics", path: "/dashboard/analytics" },
];

const INCIDENTS_PATH = "/dashboard/incidents";
const ADD_MONITOR_PATH = "/dashboard/websites";
const FALLBACK_USER_LABEL = "Account";

// The JWT only carries the numeric user id, so the email comes from the profile endpoint.
// Cached at module level: every page renders its own layout and should not refetch it.
let cachedEmail = null;

export default function DashboardLayout({
    children,
    pageTitle = "Overview",
    subtitle,
    alertCount = 0,
    refreshing = false,
    onRefresh,
}) {
    const navigate = useNavigate();
    const location = useLocation();
    const [userEmail, setUserEmail] = useState(cachedEmail || FALLBACK_USER_LABEL);
    const [search, setSearch] = useState("");

    useEffect(() => {
        if (cachedEmail) return;
        let isMounted = true;
        getProfile()
            .then((res) => {
                cachedEmail = res.data.email || null;
                if (isMounted && cachedEmail) setUserEmail(cachedEmail);
            })
            .catch(() => {});
        return () => { isMounted = false; };
    }, []);

    const handleSearch = (e) => {
        e.preventDefault();
        const query = search.trim();
        navigate(query ? `${ADD_MONITOR_PATH}?q=${encodeURIComponent(query)}` : ADD_MONITOR_PATH);
    };

    const handleLogout = () => {
        cachedEmail = null;
        localStorage.removeItem("token");
        navigate("/login");
    };

    return (
        <div className="dashboard-layout">
            <aside className="dashboard-sidebar">
                <button className="dash-brand" onClick={() => navigate("/")} aria-label="Watchly home">
                    <WatchlyMark size={26} />
                    <span>Watchly</span>
                </button>

                <nav className="dash-nav">
                    {NAV.map(({ label, path }) => {
                        const isActive = location.pathname === path;
                        const showBadge = path === INCIDENTS_PATH && alertCount > 0;
                        return (
                            <button
                                key={path}
                                className={`sidebar-link${isActive ? " active" : ""}`}
                                onClick={() => navigate(path)}
                                aria-current={isActive ? "page" : undefined}
                            >
                                <span>{label}</span>
                                {showBadge && <span className="dash-nav__badge">{alertCount > 9 ? "9+" : alertCount}</span>}
                            </button>
                        );
                    })}
                </nav>

                <div className="dash-user">
                    <div className="dash-user__row">
                        <div className="dash-user__avatar">{userEmail[0].toUpperCase()}</div>
                        <div className="dash-user__email" title={userEmail}>{userEmail}</div>
                    </div>
                    <button className="sidebar-link dash-user__logout" onClick={handleLogout}>
                        <LogOut size={14} />
                        <span>Log out</span>
                    </button>
                </div>
            </aside>

            <div className="dashboard-main">
                <header className="dashboard-topbar">
                    <div className="dash-title">
                        <h1>{pageTitle}</h1>
                        {subtitle && <p>{subtitle}</p>}
                    </div>

                    <div className="dash-actions">
                        <form className="dash-search" role="search" onSubmit={handleSearch}>
                            <Search size={14} aria-hidden="true" />
                            <input
                                type="search"
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                placeholder="Search monitors"
                                aria-label="Search monitors"
                            />
                        </form>
                        {onRefresh && (
                            <button className="btn-ghost dash-icon-btn" onClick={onRefresh} disabled={refreshing} aria-label="Refresh">
                                <RefreshCw size={15} style={{ animation: refreshing ? "spin 1s linear infinite" : "none" }} />
                            </button>
                        )}
                        <button className="btn-accent dash-add" onClick={() => navigate(ADD_MONITOR_PATH)}>
                            <Plus size={15} strokeWidth={2.4} />
                            Add monitor
                        </button>
                    </div>
                </header>

                <main className="dashboard-content">{children}</main>
            </div>
        </div>
    );
}
