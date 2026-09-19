import { useState, type ReactNode } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { useAuth, type Permission } from "../api/auth";

interface NavItem {
  to: string;
  label: string;
  permission: Permission;
  end?: boolean;
}

const SECTIONS: Array<{ title: string; items: NavItem[] }> = [
  {
    title: "Practice",
    items: [
      { to: "/", label: "Home", permission: "practice:self", end: true },
      { to: "/profile", label: "My skills", permission: "practice:self" },
      { to: "/library", label: "Scenario library", permission: "practice:self" },
      { to: "/history", label: "History", permission: "practice:self" },
    ],
  },
  { title: "My team", items: [{ to: "/team", label: "Team patterns", permission: "reports:team" }] },
  {
    title: "Program",
    items: [
      { to: "/program", label: "Overview", permission: "reports:program", end: true },
      { to: "/program/behavior", label: "Behavior intelligence", permission: "reports:program" },
      { to: "/program/scenarios", label: "Scenario effectiveness", permission: "reports:program" },
      { to: "/program/scenario-intelligence", label: "Scenario intelligence", permission: "reports:program" },
      { to: "/program/campaigns", label: "Campaigns", permission: "campaigns:manage" },
      { to: "/program/people", label: "People & roles", permission: "users:manage" },
      { to: "/program/settings", label: "Maturity & settings", permission: "program:manage" },
    ],
  },
  {
    title: "Leadership",
    items: [
      { to: "/leadership", label: "Human risk", permission: "reports:leadership", end: true },
      { to: "/leadership/risk-map", label: "Human risk map", permission: "reports:leadership" },
      { to: "/executive", label: "Executive summary", permission: "reports:executive" },
    ],
  },
  { title: "Content", items: [{ to: "/studio", label: "Scenario studio", permission: "authoring:view" }] },
  { title: "Governance", items: [{ to: "/audit", label: "Audit log", permission: "audit:view" }] },
];

export function firstAllowedPath(can: (p: Permission) => boolean): string {
  for (const section of SECTIONS) for (const item of section.items) if (can(item.permission)) return item.to;
  return "/";
}

export function Layout({ children }: { children?: ReactNode }) {
  const { me, can, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const brand = (
    <div className="brand">
      <img src="/favicon.svg" width={30} height={30} alt="" />
      <div>
        <strong>Security Practice</strong>
        <span>Halvorsen Freight</span>
      </div>
    </div>
  );

  return (
    <div className="shell">
      <div className="mobile-bar">
        {brand}
        <button className="btn ghost" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-controls="sidebar">
          Menu
        </button>
      </div>
      <aside id="sidebar" className={`sidebar ${open ? "open" : ""}`} onClick={() => setOpen(false)}>
        {brand}
        <nav aria-label="Main">
          {SECTIONS.map((section) => {
            const items = section.items.filter((i) => can(i.permission));
            if (items.length === 0) return null;
            return (
              <div className="nav-section" key={section.title} style={{ marginBottom: 14 }}>
                <h4>{section.title}</h4>
                {items.map((item) => (
                  <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => (isActive ? "active" : "")}>
                    {item.label}
                  </NavLink>
                ))}
              </div>
            );
          })}
        </nav>
        <div className="sidebar-footer stack tight">
          <strong>{me?.user.displayName}</strong>
          <span className="xsmall muted">
            {me?.user.jobRole}
            {me?.user.departmentName ? ` · ${me.user.departmentName}` : ""}
          </span>
          <button className="btn ghost small" style={{ alignSelf: "flex-start", paddingLeft: 0 }} onClick={() => void logout()}>
            Sign out
          </button>
        </div>
      </aside>
      <main className="main" key={location.pathname}>
        <div className="content">{children ?? <Outlet />}</div>
      </main>
    </div>
  );
}
