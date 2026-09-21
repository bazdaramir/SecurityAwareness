import { useState, type ReactNode } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { useAuth, type Permission } from "../api/auth";
import { useLanguage } from "../lib/i18n";

interface NavItem {
  to: string;
  labelEn: string;
  labelFa: string;
  icon: string;
  permission: Permission;
  end?: boolean;
  badgeEn?: string;
  badgeFa?: string;
  descEn?: string;
  descFa?: string;
}

interface NavCategory {
  id: string;
  categoryFa: string;
  categoryEn: string;
  icon: string;
  colorClass: string;
  accentColor: string;
  items: NavItem[];
}

const FIVE_MAIN_CATEGORIES: NavCategory[] = [
  {
    id: "practice",
    categoryFa: "۱. تمرین و یادگیری فردی",
    categoryEn: "1. Individual Learning",
    icon: "🎯",
    colorClass: "grc-badge-teal",
    accentColor: "#0d9488",
    items: [
      { to: "/", labelEn: "GRC Skill Dashboard", labelFa: "داشبورد تحلیلی مهارت‌ها", icon: "📊", permission: "practice:self", end: true, badgeFa: "اصلی", badgeEn: "Main", descFa: "نمای جامع وضعیت و توصیه‌ها", descEn: "Comprehensive skills overview" },
      { to: "/learner-home", labelEn: "Adaptive Practice", labelFa: "تمرین هوشمند و تطبیقی", icon: "⚡", permission: "practice:self", descFa: "پیشنهاد اختصاصی بر مبنای ضعف‌ها", descEn: "Personalized practice based on gaps" },
      { to: "/profile", labelEn: "Skills Passport (NIST)", labelFa: "شناسنامه مهارت‌ها (NIST)", icon: "📋", permission: "practice:self", descFa: "ماتریس تسلط و کدهای کنترلی", descEn: "Mastery matrix and control mappings" },
      { to: "/library", labelEn: "Scenario Library", labelFa: "بانک سناریوهای شبیه‌سازی", icon: "🗂️", permission: "practice:self", descFa: "۱۵ سناریوی تعاملی و تمرینی", descEn: "15 interactive practice scenarios" },
      { to: "/history", labelEn: "Practice History", labelFa: "سوابق و تاریخچه تمرین‌ها", icon: "📜", permission: "practice:self", descFa: "نتایج و بازخوردهای گذشته", descEn: "Past session outcomes and debriefs" },
    ],
  },
  {
    id: "team_management",
    categoryFa: "۲. مدیریت و الگوهای تیمی",
    categoryEn: "2. Team Behavioral Patterns",
    icon: "👥",
    colorClass: "grc-badge-cyan",
    accentColor: "#0284c7",
    items: [
      { to: "/team", labelEn: "Team Vulnerability Patterns", labelFa: "شاخص‌ها و الگوهای تیم", icon: "👥", permission: "reports:team", descFa: "گزارش ویژه سرپرستان و مدیران میانی", descEn: "For managers & team supervisors" },
    ],
  },
  {
    id: "program_management",
    categoryFa: "۳. مدیریت برنامه و کمپین‌ها",
    categoryEn: "3. Program & Campaigns",
    icon: "📈",
    colorClass: "grc-badge-indigo",
    accentColor: "#4f46e5",
    items: [
      { to: "/program", labelEn: "Program Metrics Overview", labelFa: "نمای کلی شاخص‌ها (Program)", icon: "🧭", permission: "reports:program", end: true, descFa: "تفکیک رفتار، مهارت و دپارتمان", descEn: "Behavior, skill, & department metrics" },
      { to: "/program/scenarios", labelEn: "Scenario Effectiveness", labelFa: "اثربخشی و کالیبراسیون", icon: "⚖️", permission: "reports:program", descFa: "تحلیل گره‌ها، ابهام و سختی", descEn: "Node analysis, ambiguity & difficulty" },
      { to: "/program/campaigns", labelEn: "Targeted Campaigns", labelFa: "کمپین‌های آموزشی هدفمند", icon: "📢", permission: "campaigns:manage", descFa: "تخصیص سناریو به دپارتمان‌ها", descEn: "Assign scenarios to departments" },
      { to: "/program/people", labelEn: "Users & RBAC Roles", labelFa: "کاربران، نقش‌ها و دسترسی‌ها", icon: "👤", permission: "users:manage", descFa: "مدیریت پرسنل و سطوح RBAC", descEn: "User roster & permission levels" },
    ],
  },
  {
    id: "leadership_reporting",
    categoryFa: "۴. گزارشات ارشد و CISO",
    categoryEn: "4. Leadership & CISO",
    icon: "🏛️",
    colorClass: "grc-badge-purple",
    accentColor: "#9333ea",
    items: [
      { to: "/leadership", labelEn: "Human Risk Dashboard", labelFa: "ریسک عامل انسانی (Human Risk)", icon: "⚠️", permission: "reports:leadership", descFa: "شاخص‌های کلان سازمان و بازآموزی", descEn: "Macro organizational risk indicators" },
      { to: "/executive", labelEn: "Executive Board Briefing", labelFa: "خلاصه مدیریتی هیئت‌مدیره", icon: "👔", permission: "reports:executive", descFa: "گزارش فشرده و پیشنهادات راهبردی", descEn: "One-page executive summary" },
    ],
  },
  {
    id: "governance_authoring",
    categoryFa: "۵. استودیو، حاکمیت و ممیزی",
    categoryEn: "5. Studio & Governance",
    icon: "🔒",
    colorClass: "grc-badge-rose",
    accentColor: "#e11d48",
    items: [
      { to: "/studio", labelEn: "Scenario Studio & Editor", labelFa: "استودیو طراحی و ویرایش سناریو", icon: "💡", permission: "authoring:view", descFa: "تولید و تدوین سناریوهای تعاملی", descEn: "Author & branch interactive scenarios" },
      { to: "/program/settings", labelEn: "SANS Maturity & Settings", labelFa: "سطح بلوغ SANS و تنظیمات", icon: "⚙️", permission: "program:manage", descFa: "خودارزیابی و تنظیمات حریم خصوصی", descEn: "Maturity stage & privacy controls" },
      { to: "/audit", labelEn: "Security Audit Log", labelFa: "دفتر کل ممیزی امنیتی (Audit Log)", icon: "🔍", permission: "audit:view", descFa: "ردگیری تغییرات و دسترسی‌ها", descEn: "Immutable access and event trail" },
    ],
  },
];

export function firstAllowedPath(can: (p: Permission) => boolean): string {
  for (const cat of FIVE_MAIN_CATEGORIES) {
    for (const item of cat.items) {
      if (can(item.permission)) return item.to;
    }
  }
  return "/";
}

export function Layout({ children }: { children?: ReactNode }) {
  const { me, can, logout } = useAuth();
  const { lang, toggleLang, isFa, t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const location = useLocation();

  const brand = (
    <div className="brand" style={{ padding: collapsed ? "0 4px" : "0 8px", justifyContent: collapsed ? "center" : "flex-start", gap: 12 }}>
      <div
        className="grc-icon-badge"
        style={{
          width: 44,
          height: 44,
          fontSize: "1.3rem",
          background: "linear-gradient(135deg, #4f46e5 0%, #7c3aed 50%, #c026d3 100%)",
          color: "#fff",
          borderRadius: 14,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          boxShadow: "0 8px 20px -4px rgba(79, 70, 229, 0.45)",
          flexShrink: 0,
          position: "relative",
        }}
      >
        🛡️
        <span
          style={{
            position: "absolute",
            top: -2,
            right: -2,
            width: 11,
            height: 11,
            borderRadius: "50%",
            background: "#10b981",
            border: "2px solid #fff",
          }}
          title={isFa ? "سامانه فعال و متصل است" : "System active and connected"}
        />
      </div>
      {!collapsed && (
        <div style={{ overflow: "hidden", display: "flex", flexDirection: "column", gap: 1 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <strong style={{ fontSize: "1rem", fontWeight: 800, color: "var(--ink)", letterSpacing: "-0.01em" }}>
              {isFa ? "سامانه آگاهی‌بخشی" : "Security Awareness"}
            </strong>
            <span className="grc-tag grc-badge-indigo" style={{ fontSize: "0.65rem", padding: "1px 5px", fontWeight: 800 }}>GRC</span>
          </div>
          <span style={{ fontSize: "0.75rem", color: "var(--ink-muted)", fontWeight: 500 }}>NIST SP 800-50r1 & SANS</span>
        </div>
      )}
    </div>
  );

  return (
    <div className={`shell ${collapsed ? "shell-collapsed" : ""}`}>
      {/* Mobile bar */}
      <div className="mobile-bar glass-card">
        {brand}
        <button className="btn ghost" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-controls="sidebar" style={{ fontSize: "1.2rem", fontWeight: 700 }}>
          {open ? "✕" : "☰"}
        </button>
      </div>

      {open && <div className="sidebar-backdrop" onClick={() => setOpen(false)} />}

      {/* Main Professional 5-Category Sidebar */}
      <aside id="sidebar" className={`sidebar ${open ? "open" : ""} ${collapsed ? "collapsed" : ""}`}>
        {/* Toggle Collapse Button on Border */}
        <button
          className="sidebar-collapse-btn"
          onClick={() => setCollapsed((v) => !v)}
          title={collapsed ? "گسترش سایدبار" : "جمع کردن سایدبار"}
          aria-label="تغییر وضعیت سایدبار"
        >
          {collapsed ? "◂" : "▸"}
        </button>

        {brand}

        <nav aria-label="منوی اصلی سامانه" style={{ flex: 1, display: "flex", flexDirection: "column", gap: 14, marginTop: 8 }}>
          {FIVE_MAIN_CATEGORIES.map((category) => {
            const allowedItems = category.items.filter((i) => can(i.permission));
            if (allowedItems.length === 0) return null;

            return (
              <div
                key={category.id}
                className="nav-category-block"
                style={{
                  background: collapsed ? "transparent" : "var(--surface-2)",
                  border: collapsed ? "none" : "1px solid var(--border)",
                  borderRadius: 12,
                  padding: collapsed ? "0" : "8px 8px 8px 8px",
                  boxShadow: collapsed ? "none" : "0 2px 6px rgba(0, 0, 0, 0.02)",
                  transition: "all 0.2s ease",
                }}
              >
                {/* Category Header */}
                {!collapsed ? (
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: "2px 6px 6px 6px",
                      marginBottom: 4,
                      borderBottom: "1px solid var(--border)",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <span style={{ fontSize: "0.95rem" }}>{category.icon}</span>
                      <strong style={{ fontSize: "0.8rem", fontWeight: 800, color: "var(--ink)" }}>
                        {isFa ? category.categoryFa : category.categoryEn}
                      </strong>
                    </div>
                    <span
                      style={{
                        fontSize: "0.65rem",
                        padding: "1px 5px",
                        borderRadius: 8,
                        fontWeight: 700,
                        background: category.accentColor,
                        color: "#fff",
                      }}
                    >
                      {allowedItems.length}
                    </span>
                  </div>
                ) : (
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "center",
                      padding: "4px 0",
                      marginBottom: 4,
                      borderBottom: "1px solid var(--border)",
                    }}
                    title={isFa ? category.categoryFa : category.categoryEn}
                  >
                    <span style={{ fontSize: "1.05rem" }}>{category.icon}</span>
                  </div>
                )}

                {/* Category Items */}
                <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                  {allowedItems.map((item) => {
                    const itemLabel = isFa ? item.labelFa : item.labelEn;
                    const itemBadge = isFa ? item.badgeFa : item.badgeEn;
                    const itemDesc = isFa ? item.descFa : item.descEn;

                    return (
                      <NavLink
                        key={item.to}
                        to={item.to}
                        end={item.end}
                        onClick={() => setOpen(false)}
                        className={({ isActive }) => `nav-link-item ${isActive ? "active" : ""}`}
                        title={collapsed ? `${itemLabel}${itemDesc ? ` (${itemDesc})` : ""}` : undefined}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 10,
                          padding: collapsed ? "9px 0" : "7px 10px",
                          justifyContent: collapsed ? "center" : "flex-start",
                          borderRadius: "8px",
                          fontSize: "0.85rem",
                          textDecoration: "none",
                          position: "relative",
                          transition: "all 0.18s cubic-bezier(0.22, 1, 0.36, 1)",
                        }}
                      >
                        <span className="nav-icon" style={{ fontSize: "1.05rem", lineHeight: 1, flexShrink: 0 }}>
                          {item.icon}
                        </span>
                        {!collapsed && (
                          <div style={{ display: "flex", flexDirection: "column", flex: 1, minWidth: 0 }}>
                            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 4 }}>
                              <span style={{ fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                                {itemLabel}
                              </span>
                              {itemBadge && (
                                <span
                                  className="grc-tag grc-badge-indigo"
                                  style={{ fontSize: "0.62rem", padding: "1px 5px", borderRadius: 4, fontWeight: 700, flexShrink: 0 }}
                                >
                                  {itemBadge}
                                </span>
                              )}
                            </div>
                            {itemDesc && (
                              <span className="xsmall muted" style={{ fontSize: "0.71rem", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", marginTop: 1 }}>
                                {itemDesc}
                              </span>
                            )}
                          </div>
                        )}
                      </NavLink>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        {/* Sidebar Footer with Language Switcher and User Profile */}
        <div className="sidebar-footer" style={{ borderTop: "1px solid var(--border)", paddingTop: 12, marginTop: "auto", display: "flex", flexDirection: "column", gap: 10 }}>
          {/* Language Toggle Button */}
          {!collapsed ? (
            <button
              onClick={toggleLang}
              className="btn small"
              style={{
                width: "100%",
                justifyContent: "space-between",
                padding: "7px 12px",
                background: "var(--surface-2)",
                border: "1px solid var(--border)",
                borderRadius: 8,
                fontWeight: 700,
                fontSize: "0.82rem",
                color: "var(--ink)",
                cursor: "pointer",
                transition: "all 0.2s ease",
              }}
              title={isFa ? "تغییر زبان به انگلیسی (Switch to English)" : "تغییر زبان به فارسی (Switch to Persian)"}
            >
              <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                🌐 {isFa ? "زبان سامانه" : "Language"}
              </span>
              <span
                style={{
                  background: "var(--accent)",
                  color: "#fff",
                  padding: "2px 8px",
                  borderRadius: 6,
                  fontSize: "0.75rem",
                  fontWeight: 800,
                  letterSpacing: "0.5px",
                }}
              >
                {isFa ? "فارسی (FA)" : "English (EN)"}
              </span>
            </button>
          ) : (
            <button
              onClick={toggleLang}
              className="btn small"
              style={{
                width: "100%",
                justifyContent: "center",
                padding: "6px 0",
                background: "var(--surface-2)",
                border: "1px solid var(--border)",
                borderRadius: 8,
                fontWeight: 800,
                fontSize: "0.78rem",
                color: "var(--accent)",
                cursor: "pointer",
              }}
              title={isFa ? "تغییر به انگلیسی (EN)" : "تغییر به فارسی (FA)"}
            >
              {isFa ? "FA" : "EN"}
            </button>
          )}

          {!collapsed ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <div
                  style={{
                    width: 38,
                    height: 38,
                    borderRadius: "50%",
                    background: "var(--accent-soft)",
                    color: "var(--accent)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontWeight: 800,
                    fontSize: "1rem",
                    flexShrink: 0,
                    boxShadow: "0 2px 8px rgba(99, 102, 241, 0.2)",
                  }}
                >
                  {me?.user.displayName?.slice(0, 1) || "U"}
                </div>
                <div style={{ overflow: "hidden", display: "flex", flexDirection: "column" }}>
                  <strong style={{ fontSize: "0.88rem", color: "var(--ink)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                    {me?.user.displayName}
                  </strong>
                  <span className="xsmall muted" style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                    {me?.user.jobRole} {me?.user.departmentName ? `· ${me.user.departmentName}` : ""}
                  </span>
                </div>
              </div>
              <button
                className="btn ghost small"
                style={{
                  width: "100%",
                  justifyContent: "center",
                  color: "#e11d48",
                  padding: "6px 10px",
                  borderRadius: 8,
                  fontSize: "0.82rem",
                  fontWeight: 700,
                  background: "rgba(225, 29, 72, 0.06)",
                }}
                onClick={() => void logout()}
              >
                {isFa ? "خروج از حساب کاربری 🚪" : "Sign Out 🚪"}
              </button>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
              <div
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: "50%",
                  background: "var(--accent-soft)",
                  color: "var(--accent)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontWeight: 800,
                  fontSize: "0.95rem",
                }}
                title={`${me?.user.displayName} (${me?.user.jobRole})`}
              >
                {me?.user.displayName?.slice(0, 1) || "U"}
              </div>
              <button
                className="btn ghost small"
                style={{ padding: "4px 6px", color: "#e11d48" }}
                onClick={() => void logout()}
                title={isFa ? "خروج از حساب" : "Sign out"}
              >
                🚪
              </button>
            </div>
          )}
        </div>
      </aside>

      <main className="main" key={`${location.pathname}-${lang}`}>
        {/* Floating Top Global Language Quick Switcher Header */}
        <div
          className="glass-card"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "8px 18px",
            marginBottom: 20,
            borderRadius: 14,
            border: "1px solid var(--border)",
            background: "var(--surface)",
            boxShadow: "0 2px 10px rgba(0, 0, 0, 0.03)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: "0.85rem", color: "var(--ink-muted)" }}>
            <span style={{ fontSize: "1.1rem" }}>🏛️</span>
            <span style={{ fontWeight: 600 }}>
              {isFa ? "چارچوب حاکمیت و سنجش رفتار امنیتی NIST & SANS" : "GRC Behavioral Security & NIST Framework"}
            </span>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            {/* Lang switcher pill */}
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                background: "var(--surface-2)",
                padding: "3px",
                borderRadius: 20,
                border: "1px solid var(--border)",
                gap: 2,
              }}
            >
              <button
                onClick={() => toggleLang()}
                style={{
                  border: "none",
                  cursor: "pointer",
                  padding: "4px 12px",
                  borderRadius: 16,
                  fontSize: "0.78rem",
                  fontWeight: isFa ? 800 : 500,
                  background: isFa ? "var(--accent)" : "transparent",
                  color: isFa ? "#fff" : "var(--ink-muted)",
                  transition: "all 0.18s ease",
                  boxShadow: isFa ? "0 2px 6px rgba(99, 102, 241, 0.35)" : "none",
                }}
              >
                🇮🇷 فارسی (FA)
              </button>
              <button
                onClick={() => toggleLang()}
                style={{
                  border: "none",
                  cursor: "pointer",
                  padding: "4px 12px",
                  borderRadius: 16,
                  fontSize: "0.78rem",
                  fontWeight: !isFa ? 800 : 500,
                  background: !isFa ? "var(--accent)" : "transparent",
                  color: !isFa ? "#fff" : "var(--ink-muted)",
                  transition: "all 0.18s ease",
                  boxShadow: !isFa ? "0 2px 6px rgba(99, 102, 241, 0.35)" : "none",
                }}
              >
                🇬🇧 English (EN)
              </button>
            </div>
          </div>
        </div>

        <div className="content">{children ?? <Outlet />}</div>
      </main>
    </div>
  );
}
