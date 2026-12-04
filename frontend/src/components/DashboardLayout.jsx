import React, { useState, useEffect, useRef } from "react";
import { useNavigate, useLocation, Link } from "react-router-dom";
import {
    Activity, Bell, BookOpen, Bot, Box, ChartColumn, ChartLine, ChevronsUpDown, CreditCard, GitBranch, Globe,
    LayoutDashboard, LogOut, Plus, RadioTower, RefreshCw, Rocket, ScrollText, Search, ShieldCheck, TriangleAlert,
} from "lucide-react";

import WatchlyMark from "./site/WatchlyMark";
import { getBillingPlan, getProfile } from "../services/api";
import "./dashboard/kit.css";

const NAV_GROUPS = [
    {
        label: "Monitoring",
        items: [
            { label: "Overview", path: "/dashboard", icon: LayoutDashboard },
            { label: "Websites", path: "/dashboard/websites", icon: Globe },
            { label: "Uptime", path: "/dashboard/uptime", icon: Activity },
            { label: "Incidents", path: "/dashboard/incidents", icon: TriangleAlert },
            { label: "Alerts", path: "/dashboard/alerts", icon: Bell },
        ],
    },
    {
        label: "Observability",
        items: [
            { label: "Logs", path: "/dashboard/logs", icon: ScrollText },
            { label: "Traffic", path: "/dashboard/traffic", icon: ChartColumn },
            { label: "API monitoring", path: "/dashboard/api-monitoring", icon: RadioTower },
            { label: "Agent runs", path: "/dashboard/agent-runs", icon: Bot },
            { label: "Analytics", path: "/dashboard/analytics", icon: ChartLine },
        ],
    },
    {
        label: "Infrastructure",
        items: [
            { label: "Containers", path: "/dashboard/containers", icon: Box },
            { label: "Deployments", path: "/dashboard/deployments", icon: Rocket },
            { label: "Pipelines", path: "/dashboard/pipelines", icon: GitBranch },
            { label: "Security", path: "/dashboard/security", icon: ShieldCheck },
        ],
    },
];

const BILLING_PATH = "/dashboard/billing";
const INCIDENTS_PATH = "/dashboard/incidents";
const ALERTS_PATH = "/dashboard/alerts";
const ADD_MONITOR_PATH = "/dashboard/websites";
const PLAN_NAMES = { free: "Free", starter: "Starter", pro: "Pro", business: "Business" };

// Every page renders its own layout, so the account is fetched once per visit and kept here.
let cachedAccount = null;

export default function DashboardLayout({
    children,
    pageTitle = "Overview",
    subtitle,
    actions,
    alertCount = 0,
    refreshing = false,
    onRefresh,
}) {
    const navigate = useNavigate();
    const location = useLocation();
    const [account, setAccount] = useState(cachedAccount);
    const [search, setSearch] = useState("");
    const searchRef = useRef(null);

    useEffect(() => {
        if (cachedAccount) return undefined;
        let isMounted = true;
        Promise.allSettled([getProfile(), getBillingPlan()]).then(([profile, billing]) => {
            cachedAccount = {
                name: profile.value?.data?.name || "",
                email: profile.value?.data?.email || "",
                plan: billing.value?.data?.plan || "free",
            };
            if (isMounted) setAccount(cachedAccount);
        });
        return () => { isMounted = false; };
    }, []);

    useEffect(() => {
        const handleShortcut = (e) => {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
                e.preventDefault();
                searchRef.current?.focus();
            }
        };
        window.addEventListener("keydown", handleShortcut);
        return () => window.removeEventListener("keydown", handleShortcut);
    }, []);

    const handleSearch = (e) => {
        e.preventDefault();
        const query = search.trim();
        navigate(query ? `${ADD_MONITOR_PATH}?q=${encodeURIComponent(query)}` : ADD_MONITOR_PATH);
    };

    const handleLogout = () => {
        cachedAccount = null;
        localStorage.removeItem("token");
        navigate("/login");
    };

    const group = NAV_GROUPS.find((g) => g.items.some((item) => item.path === location.pathname));
    const planName = PLAN_NAMES[account?.plan] || "Free";

    return (
        <div className="dashboard-layout kit-shell">
            <aside className="kit-sidebar">
                <Link to={BILLING_PATH} className="kit-workspace" title="Your plan">
                    <WatchlyMark size={24} />
                    <span className="kit-workspace__text">
                        <strong>Watchly</strong>
                        <span>{planName} plan</span>
                    </span>
                </Link>

                <nav className="kit-nav" aria-label="Dashboard">
                    {NAV_GROUPS.map(({ label, items }) => (
                        <div key={label} className="kit-nav__group">
                            <div className="kit-nav__label">{label}</div>
                            {items.map((item) => (
                                <NavItem key={item.path} item={item} pathname={location.pathname}
                                         badge={item.path === INCIDENTS_PATH ? alertCount : 0} />
                            ))}
                        </div>
                    ))}
                </nav>

                <div className="kit-nav kit-nav--bottom">
                    <NavItem item={{ label: "Billing", path: BILLING_PATH, icon: CreditCard }} pathname={location.pathname} />
                    <NavItem item={{ label: "Docs", path: "/docs", icon: BookOpen }} pathname={location.pathname} />
                </div>

                <UserMenu account={account} onLogout={handleLogout} />
            </aside>

            <div className="kit-main">
                <header className="kit-topbar">
                    <nav className="kit-breadcrumb" aria-label="Breadcrumb">
                        {group && <><span>{group.label}</span><span aria-hidden="true">/</span></>}
                        <span className="kit-breadcrumb__current">{pageTitle}</span>
                    </nav>

                    <div className="kit-topbar__actions">
                        <form className="kit-search" role="search" onSubmit={handleSearch}>
                            <Search size={14} aria-hidden="true" />
                            <input
                                ref={searchRef}
                                type="search"
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                placeholder="Search monitors"
                                aria-label="Search monitors"
                            />
                            <kbd>⌘K</kbd>
                        </form>
                        <Link to={ALERTS_PATH} className="btn btn--secondary btn--icon kit-bell"
                              aria-label={alertCount ? `Alerts, ${alertCount} open` : "Alerts"}>
                            <Bell size={15} />
                            {alertCount > 0 && <span className="kit-bell__dot" />}
                        </Link>
                        <Link to={ADD_MONITOR_PATH} className="btn btn--primary">
                            <Plus size={15} />
                            Add monitor
                        </Link>
                    </div>
                </header>

                <main className="dashboard-content kit-content">
                    <div className="kit-page-head">
                        <div>
                            <h1>{pageTitle}</h1>
                            {subtitle && <p>{subtitle}</p>}
                        </div>
                        {(actions || onRefresh) && (
                            <div className="kit-page-head__actions">
                                {actions}
                                {onRefresh && (
                                    <button type="button" className="btn btn--secondary" onClick={onRefresh} disabled={refreshing}>
                                        <RefreshCw size={14} className={refreshing ? "kit-spin" : undefined} />
                                        Refresh
                                    </button>
                                )}
                            </div>
                        )}
                    </div>
                    {children}
                </main>
            </div>
        </div>
    );
}

function NavItem({ item: { label, path, icon: Icon }, pathname, badge = 0 }) {
    const isActive = pathname === path;
    return (
        <Link to={path} className={`kit-nav__item${isActive ? " is-active" : ""}`} aria-current={isActive ? "page" : undefined}>
            <Icon size={16} aria-hidden="true" />
            <span>{label}</span>
            {badge > 0 && <span className="kit-nav__badge">{badge > 9 ? "9+" : badge}</span>}
        </Link>
    );
}

function UserMenu({ account, onLogout }) {
    const [isOpen, setIsOpen] = useState(false);
    const menuRef = useRef(null);

    useEffect(() => {
        if (!isOpen) return undefined;
        const handleOutside = (e) => { if (!menuRef.current?.contains(e.target)) setIsOpen(false); };
        const handleEscape = (e) => { if (e.key === "Escape") setIsOpen(false); };
        document.addEventListener("mousedown", handleOutside);
        document.addEventListener("keydown", handleEscape);
        return () => {
            document.removeEventListener("mousedown", handleOutside);
            document.removeEventListener("keydown", handleEscape);
        };
    }, [isOpen]);

    const name = account?.name || account?.email?.split("@")[0] || "Account";
    const email = account?.email || "";

    return (
        <div className="kit-user" ref={menuRef}>
            {isOpen && (
                <div className="kit-popover" role="menu">
                    <div className="kit-popover__head">
                        <strong>{name}</strong>
                        <span>{email}</span>
                    </div>
                    <Link role="menuitem" to={BILLING_PATH} className="kit-popover__item"><CreditCard size={15} />Billing</Link>
                    <Link role="menuitem" to="/docs" className="kit-popover__item"><BookOpen size={15} />Docs</Link>
                    <div className="kit-popover__divider" />
                    <button role="menuitem" type="button" className="kit-popover__item" onClick={onLogout}>
                        <LogOut size={15} />Log out
                    </button>
                </div>
            )}
            <button type="button" className="kit-user__trigger" onClick={() => setIsOpen((open) => !open)}
                    aria-haspopup="menu" aria-expanded={isOpen}>
                <span className="kit-user__avatar">{toInitials(name)}</span>
                <span className="kit-user__text">
                    <strong>{name}</strong>
                    <span>{email}</span>
                </span>
                <ChevronsUpDown size={14} aria-hidden="true" />
            </button>
        </div>
    );
}

function toInitials(name) {
    const words = name.trim().split(/[\s._-]+/).filter(Boolean);
    return (words.length > 1 ? words[0][0] + words[1][0] : name.slice(0, 2)).toUpperCase();
}
