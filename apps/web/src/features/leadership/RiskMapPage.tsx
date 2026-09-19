import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { get } from "../../api/client";
import { SignedGap } from "../../components/behavior";
import { Card, ErrorNotice, Loading, PageHeader, Suppressed } from "../../components/ui";
import { pct } from "../../lib/format";
import type { ReportMeta } from "../program/reportTypes";
import { MetaLine, PERIODS, periodQuery } from "../program/shared";

interface GroupProfile {
  learners: number;
  safeDecisionRate: number | null;
  reportRate: number | null;
  reportedAfterMistakeRate: number | null;
  recoveryOpportunities: number;
  skillGaps: Array<{ skillId: string; name: string; unsafeEvidenceShare: number; observations: number }>;
  pressureHotspots: Array<{ id: string; name: string; unsafeRate: number; withoutUnsafeRate: number; gap: number; decisions: number }>;
}

type Hidden = { suppressed: true; reason: string };
type Role = { jobRole: string } & (Hidden | ({ suppressed: false } & GroupProfile));
type Department = { departmentId: string | null; name: string } & (Hidden | ({ suppressed: false; roles: Role[] } & GroupProfile));

type RiskMap = ReportMeta & { organization: Hidden | ({ suppressed: false } & GroupProfile); departments: Department[] };

export function RiskMapPage() {
  const [period, setPeriod] = useState("365");
  const report = useQuery({ queryKey: ["risk-map", period], queryFn: () => get<RiskMap>("/reports/risk-map", periodQuery(period)) });
  if (report.isLoading) return <Loading />;
  if (report.error) return <ErrorNotice error={report.error} />;
  const r = report.data!;
  const org = r.organization;
  return (
    <>
      <PageHeader
        eyebrow="Leadership"
        title="Human risk map"
        description="Where behavior needs support, by group and by pressure — so programs can target help. It never identifies, scores or ranks individual people."
        actions={
          <select className="input" value={period} onChange={(e) => setPeriod(e.target.value)} aria-label="Period">
            {PERIODS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        }
      />
      <MetaLine meta={r} />
      <Card title="Organization">{org.suppressed ? <Suppressed reason={org.reason} /> : <GroupSummary group={org} />}</Card>
      <h2 className="section-title">Departments</h2>
      <div className="risk-grid">
        {r.departments.map((d) => (
          <Card key={d.departmentId ?? "none"} title={d.name} subtitle={d.suppressed ? undefined : `${d.learners} learners`}>
            {d.suppressed ? (
              <Suppressed reason={d.reason} />
            ) : (
              <div className="stack">
                <GroupSummary group={d} />
                {d.roles.length > 0 && (
                  <details>
                    <summary className="small">Roles in {d.name}</summary>
                    <div className="table-wrap" tabIndex={0} role="region" aria-label={`Roles in ${d.name}`} style={{ marginTop: 8 }}>
                      <table className="data">
                        <caption className="sr-only">Behavior by role in {d.name}</caption>
                        <thead>
                          <tr>
                            <th>Role</th>
                            <th className="num">Safe decisions</th>
                            <th className="num">Reported after a mistake</th>
                            <th>Hardest pressure</th>
                          </tr>
                        </thead>
                        <tbody>
                          {d.roles.map((role) => (
                            <tr key={role.jobRole}>
                              <td>{role.jobRole}</td>
                              {role.suppressed ? (
                                <td colSpan={3} className="xsmall muted">
                                  {role.reason}
                                </td>
                              ) : (
                                <>
                                  <td className="num">{pct(role.safeDecisionRate)}</td>
                                  <td className="num">{pct(role.reportedAfterMistakeRate)}</td>
                                  <td className="small">{role.pressureHotspots[0]?.name ?? "—"}</td>
                                </>
                              )}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </details>
                )}
              </div>
            )}
          </Card>
        ))}
      </div>
      <p className="xsmall muted">
        A hotspot is a pressure under which a group's decisions were at least 15 points less safe than the same group's other decisions, with at least 10 decisions and enough people
        behind it. Groups are listed alphabetically, not ranked. When hiding one small group would let it be worked out by subtraction, a second group is hidden too.
      </p>
    </>
  );
}

function GroupSummary({ group }: { group: GroupProfile }) {
  return (
    <div className="stack">
      <div className="grid three">
        <div className="stat">
          <span className="label">Safe decisions</span>
          <span className="value">{pct(group.safeDecisionRate)}</span>
        </div>
        <div className="stat">
          <span className="label">Reported when possible</span>
          <span className="value">{pct(group.reportRate)}</span>
        </div>
        <div className="stat">
          <span className="label">Reported after a mistake</span>
          <span className="value">{pct(group.reportedAfterMistakeRate)}</span>
          <span className="xsmall muted">{group.recoveryOpportunities} chances</span>
        </div>
      </div>
      <div>
        <h3 className="small" style={{ marginBottom: 6 }}>
          Pressure hotspots
        </h3>
        {group.pressureHotspots.length === 0 ? (
          <p className="xsmall muted" style={{ margin: 0 }}>
            No pressure stands out for this group.
          </p>
        ) : (
          <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
            {group.pressureHotspots.map((h) => (
              <li key={h.id}>
                {h.name}: {pct(h.unsafeRate)} risky vs {pct(h.withoutUnsafeRate)} otherwise (<SignedGap gap={h.gap} />, {h.decisions} decisions)
              </li>
            ))}
          </ul>
        )}
      </div>
      <div>
        <h3 className="small" style={{ marginBottom: 6 }}>
          Skills needing the most support
        </h3>
        {group.skillGaps.length === 0 ? (
          <p className="xsmall muted" style={{ margin: 0 }}>
            Not enough evidence yet.
          </p>
        ) : (
          <div className="tag-list">
            {group.skillGaps.map((s) => (
              <span key={s.skillId} className="chip" title={`${s.observations} observations`}>
                {s.name} · {pct(s.unsafeEvidenceShare)} unsafe
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
