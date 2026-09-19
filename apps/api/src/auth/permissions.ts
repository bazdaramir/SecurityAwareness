/**
 * Role → permission mapping (least privilege). docs/ARCHITECTURE.md §L.
 * Individual-level behavioral data is only reachable with `individual:view` (program_admin), and
 * every such access is audited. Managers, leaders and executives receive aggregates only.
 */

export const ROLES = ["learner", "manager", "author", "reviewer", "program_admin", "security_leader", "executive", "auditor"] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  "practice:self",
  "reports:team",
  "reports:program",
  "reports:leadership",
  "reports:executive",
  "authoring:view",
  "authoring:edit",
  "authoring:review",
  "authoring:publish",
  "campaigns:manage",
  "users:manage",
  "individual:view",
  "program:manage",
  "audit:view",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  learner: ["practice:self"],
  manager: ["reports:team"],
  author: ["authoring:view", "authoring:edit"],
  reviewer: ["authoring:view", "authoring:review"],
  program_admin: [
    "reports:program",
    "reports:leadership",
    "authoring:view",
    "authoring:publish",
    "campaigns:manage",
    "users:manage",
    "individual:view",
    "program:manage",
    "audit:view",
  ],
  security_leader: ["reports:leadership", "reports:executive", "program:manage"],
  executive: ["reports:executive"],
  auditor: ["audit:view"],
};

export function permissionsFor(roles: readonly Role[]): Permission[] {
  return [...new Set(roles.flatMap((role) => ROLE_PERMISSIONS[role]))].sort();
}

export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  learner: "Practices scenarios and sees their own skill profile.",
  manager: "Sees aggregate patterns for their own departments (small groups suppressed).",
  author: "Creates and edits draft scenarios.",
  reviewer: "Reviews and approves or returns scenarios.",
  program_admin: "Runs the program: publishing, campaigns, users, program and scenario analytics.",
  security_leader: "Sees organization-level human-risk indicators and program maturity.",
  executive: "Sees a concise executive summary.",
  auditor: "Reads the audit log.",
};
