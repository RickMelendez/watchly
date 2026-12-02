import React, { useState, useEffect } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import {
    Globe,
    LayoutDashboard,
    Bell,
    LogOut,
    Activity,
    RefreshCw,
    Server,
    Rocket,
    AlertTriangle,
    FileText,
    GitBranch,
    Shield,
    BarChart3,
    Bot,
    Plus,
} from "lucide-react";

import WatchlyMark from "./site/WatchlyMark";
import { getProfile } from "../services/api";

const NAV = [
    {
        group: "Overview",
        items: [{ label: "Overview", icon: LayoutDashboard, path: "/dashboard" }],
    },
    {
        group: "Telemetry",
        items: [
            { label: "Traffic", icon: BarChart3, path: "/dashboard/traffic" },
            { label: "Agent runs", icon: Bot, path: "/dashboard/agent-runs" },
        ],
    },
    {
        group: "Monitors",
        items: [
            { label: "Websites", icon: Globe, path: "/dashboard/websites" },
            { label: "Uptime", icon: Activity, path: "/dashboard/uptime" },
            { label: "API monitoring", icon: Activity, path: "/dashboard/api-monitoring" },
            { label: "Containers", icon: Server, path: "/dashboard/containers" },
        ],
    },
    {
        group: "Operations",
        items: [
            { label: "Incidents", icon: AlertTriangle, path: "/dashboard/incidents" },
            { label: "Alerts", icon: Bell, path: "/dashboard/alerts" },
            { label: "Logs", icon: FileText, path: "/dashboard/logs" },
            { label: "Deployments", icon: Rocket, path: "/dashboard/deployments" },
            { label: "Pipelines", icon: GitBranch, path: "/dashboard/pipelines" },
            { label: "Security", icon: Shield, path: "/dashboard/security" },
            { label: "Analytics", icon: BarChart3, path: "/dashboard/analytics" },
        ],
    },
];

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
                    {NAV.map(({ group, items }) => (
                        <div key={group} className="dash-nav__group">
                            <div className="dash-nav__label">{group}</div>
                            {items.map(({ label, icon: Icon, path }) => {
                                const isActive = location.pathname === path;
                                const showBadge = path === "/dashboard/incidents" && alertCount > 0;
                                return (
                                    <button
                                        key={path}
                                        className={`sidebar-link${isActive ? " active" : ""}`}
                                        onClick={() => navigate(path)}
                                        aria-current={isActive ? "page" : undefined}
                                    >
                                        <Icon size={15} strokeWidth={isActive ? 2.4 : 1.9} />
                                        <span>{label}</span>
                                        {showBadge && <span className="dash-nav__badge">{alertCount > 9 ? "9+" : alertCount}</span>}
                                    </button>
                                );
                            })}
                        </div>
                    ))}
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
                        {onRefresh && (
                            <button className="btn-ghost dash-icon-btn" onClick={onRefresh} disabled={refreshing} aria-label="Refresh">
                                <RefreshCw size={15} style={{ animation: refreshing ? "spin 1s linear infinite" : "none" }} />
                            </button>
                        )}
                        <button
                            className="btn-ghost dash-icon-btn"
                            onClick={() => navigate("/dashboard/alerts")}
                            aria-label={alertCount > 0 ? `${alertCount} open alerts` : "Alerts"}
                        >
                            <Bell size={15} />
                            {alertCount > 0 && <span className="dash-bell-dot" />}
                        </button>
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
