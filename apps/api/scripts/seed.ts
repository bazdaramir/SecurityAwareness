import { hashPassword } from "../src/auth/crypto.js";
import type { Role } from "../src/auth/permissions.js";
import { loadConfig } from "../src/config.js";
import { syncContent } from "../src/content-sync.js";
import { createPool, maybeOne, one, type Pool } from "../src/db/db.js";
import { migrate } from "../src/db/migrate.js";
import { mulberry32, SimulatedLearner, type LearnerProfile } from "../src/demo/simulation.js";
import { createServices, type Services } from "../src/services.js";

/**
 * Seeds the database.
 *   npm run seed               → migrations + shipped content library (safe in any environment)
 *   npm run seed -- --demo     → also creates the fictional "Halvorsen Freight" demo organization with
 *                                simulated history (development only; refused in production)
 */

const config = loadConfig();
const pool = createPool(config.databaseUrl);
const DAY_MS = 86_400_000;

async function main() {
  await migrate(pool, (m) => console.log(`migration: ${m}`));
  const baseServices = createServices(config, pool);
  await syncContent(pool, baseServices.catalog, (m) => console.log(`content: ${m}`));

  if (!process.argv.includes("--demo")) return;
  if (config.env === "production") throw new Error("Refusing to create demo data in production.");
  const password = process.env.DEMO_PASSWORD;
  if (!password || password.length < 12) throw new Error("Set DEMO_PASSWORD (at least 12 characters) to create demo accounts.");
  if (await maybeOne(pool, "SELECT 1 FROM users LIMIT 1")) {
    console.log("demo: users already exist — skipping demo organization. Reset the database to re-seed (docker compose down -v).");
    return;
  }
  await seedDemo(pool, password);
}

const DEPARTMENTS: Array<{ name: string; size: number; roles: string[]; segments: string[]; cues: Record<string, number>; base: number }> = [
  { name: "Finance", size: 8, roles: ["Accounts payable specialist", "Financial controller", "Payroll specialist"], segments: ["all_users", "finance"], cues: { authority: -0.18, urgency: -0.1, trust: -0.05 }, base: 0.62 },
  { name: "Operations", size: 9, roles: ["Operations coordinator", "Planner"], segments: ["all_users"], cues: { familiarity: -0.12, curiosity: -0.08 }, base: 0.6 },
  { name: "Customer Service", size: 8, roles: ["Customer service agent", "Team lead"], segments: ["all_users"], cues: { helpfulness: -0.15, social_pressure: -0.12 }, base: 0.58 },
  { name: "Warehouse & Logistics", size: 9, roles: ["Warehouse supervisor", "Logistics analyst"], segments: ["all_users"], cues: { urgency: -0.12, impersonation: -0.08 }, base: 0.52 },
  { name: "IT", size: 6, roles: ["Systems administrator", "Service desk analyst"], segments: ["all_users", "privileged_access", "significant_responsibility"], cues: { familiarity: -0.05 }, base: 0.74 },
  { name: "Sales", size: 7, roles: ["Account manager", "Sales representative"], segments: ["all_users"], cues: { reward: -0.1, urgency: -0.08, trust: -0.08 }, base: 0.57 },
  { name: "HR", size: 5, roles: ["HR advisor", "Recruiter"], segments: ["all_users"], cues: { authority: -0.08, fear: -0.06 }, base: 0.64 },
];

const FIRST = ["Maja", "Omar", "Lena", "Jonas", "Aisha", "Tomas", "Priya", "Erik", "Sofia", "Daniel", "Ingrid", "Mateo", "Nora", "Kwame", "Elif", "Lukas", "Hana", "Pedro", "Freya", "Arjun", "Clara", "Idris", "Mei", "Oskar", "Zara", "Felix", "Amara", "Viktor", "Leila", "Henrik"];
const LAST = ["Berg", "Haddad", "Nilsen", "Okafor", "Lindqvist", "Santos", "Novak", "Kaur", "Dahl", "Moreau", "Andersen", "Yilmaz", "Fischer", "Tanaka", "Mensah", "Costa", "Larsen", "Ibrahim", "Kowalski", "Sato"];

async function createUser(
  db: Pool,
  u: { email: string; name: string; departmentId: string | null; jobRole: string; segments: string[]; roles: Role[]; passwordHash: string },
): Promise<string> {
  const row = await one<{ id: string }>(
    db,
    "INSERT INTO users (email, display_name, password_hash, department_id, job_role, audience_segments) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id",
    [u.email, u.name, u.passwordHash, u.departmentId, u.jobRole, u.segments],
  );
  for (const role of u.roles) await db.query("INSERT INTO user_roles (user_id, role) VALUES ($1, $2)", [row.id, role]);
  return row.id;
}

async function seedDemo(db: Pool, password: string) {
  const now = new Date();
  const start = new Date(now.getTime() - 210 * DAY_MS);
  const random = mulberry32(20260916);
  const passwordHash = await hashPassword(password);
  const services: Services = createServices(config, db);

  const departmentIds = new Map<string, string>();
  for (const d of DEPARTMENTS) departmentIds.set(d.name, (await one<{ id: string }>(db, "INSERT INTO departments (name) VALUES ($1) RETURNING id", [d.name])).id);
  const dep = (name: string) => departmentIds.get(name)!;

  // --- Named demo accounts (one per role) ----------------------------------------------------------
  const accounts = {
    admin: await createUser(db, { email: "admin@demo.local", name: "Rita Okonkwo", departmentId: dep("IT"), jobRole: "Security awareness program lead", segments: ["all_users", "significant_responsibility"], roles: ["program_admin", "learner"], passwordHash }),
    leader: await createUser(db, { email: "ciso@demo.local", name: "Marcus Lind", departmentId: dep("IT"), jobRole: "Chief Information Security Officer", segments: ["all_users", "privileged_access", "significant_responsibility", "people_managers"], roles: ["security_leader", "learner"], passwordHash }),
    executive: await createUser(db, { email: "exec@demo.local", name: "Margit Halvorsen", departmentId: null, jobRole: "Chief Executive Officer", segments: ["all_users", "people_managers"], roles: ["executive"], passwordHash }),
    manager: await createUser(db, { email: "manager@demo.local", name: "Daniel Okafor", departmentId: dep("Finance"), jobRole: "Head of Finance", segments: ["all_users", "finance", "people_managers"], roles: ["manager", "learner"], passwordHash }),
    author: await createUser(db, { email: "author@demo.local", name: "Yusuf Demir", departmentId: dep("IT"), jobRole: "Security awareness specialist", segments: ["all_users"], roles: ["author", "learner"], passwordHash }),
    reviewer: await createUser(db, { email: "reviewer@demo.local", name: "Anna Kowalczyk", departmentId: dep("IT"), jobRole: "Security analyst", segments: ["all_users", "privileged_access"], roles: ["reviewer", "learner"], passwordHash }),
    auditor: await createUser(db, { email: "auditor@demo.local", name: "Grace Whitfield", departmentId: null, jobRole: "Internal auditor", segments: ["all_users"], roles: ["auditor"], passwordHash }),
    newLearner: await createUser(db, { email: "learner@demo.local", name: "Sam Rivera", departmentId: dep("Operations"), jobRole: "Operations coordinator", segments: ["all_users"], roles: ["learner"], passwordHash }),
    alex: await createUser(db, { email: "alex@demo.local", name: "Alex Morgan", departmentId: dep("Finance"), jobRole: "Accounts payable specialist", segments: ["all_users", "finance"], roles: ["learner"], passwordHash }),
  };
  await db.query("INSERT INTO manager_departments (user_id, department_id) VALUES ($1, $2), ($1, $3)", [accounts.manager, dep("Finance"), dep("Operations")]);

  // --- Synthetic employees --------------------------------------------------------------------------
  const profiles: LearnerProfile[] = [];
  let n = 0;
  for (const d of DEPARTMENTS) {
    for (let i = 0; i < d.size; i++, n++) {
      const name = `${FIRST[n % FIRST.length]} ${LAST[(n * 7) % LAST.length]}`;
      const jobRole = d.roles[i % d.roles.length]!;
      const segments = i === 0 ? [...d.segments, "people_managers"] : d.segments;
      const id = await createUser(db, {
        email: `${name.toLowerCase().replace(/[^a-z]+/g, ".")}.${n}@demo.local`,
        name,
        departmentId: dep(d.name),
        jobRole,
        segments,
        roles: ["learner"],
        passwordHash,
      });
      profiles.push({ userId: id, departmentId: dep(d.name), jobRole, audienceSegments: segments, base: d.base + (random() - 0.5) * 0.2, cueAdjustments: d.cues, learningRate: 0.03 + random() * 0.05 });
    }
  }
  for (const [key, id] of [["manager", accounts.manager], ["author", accounts.author], ["reviewer", accounts.reviewer], ["leader", accounts.leader], ["admin", accounts.admin]] as const) {
    const user = await one<{ department_id: string | null; job_role: string; audience_segments: string[] }>(db, "SELECT department_id, job_role, audience_segments FROM users WHERE id = $1", [id]);
    profiles.push({ userId: id, departmentId: user.department_id, jobRole: user.job_role, audienceSegments: user.audience_segments, base: key === "manager" ? 0.66 : 0.8, cueAdjustments: {}, learningRate: 0.05 });
  }

  // --- Campaign: Finance payment-fraud focus ------------------------------------------------------------
  const campaignFrom = new Date(now.getTime() - 50 * DAY_MS);
  const campaignTo = new Date(now.getTime() + 30 * DAY_MS);
  const campaign = await one<{ id: string }>(
    db,
    "INSERT INTO campaigns (name, description, status, starts_at, ends_at, created_by) VALUES ($1, $2, 'active', $3, $4, $5) RETURNING id",
    ["Finance payment-fraud focus", "Targeted practice after an increase in invoice-fraud attempts reported by the finance team.", campaignFrom.toISOString(), campaignTo.toISOString(), accounts.admin],
  );
  await db.query("INSERT INTO campaign_scenarios (campaign_id, scenario_id) SELECT $1, id FROM scenarios WHERE key = ANY($2)", [campaign.id, ["BEC-001", "BEC-002", "BEC-003"]]);
  await db.query(
    "INSERT INTO campaign_participants (campaign_id, user_id, assigned_at) SELECT $1, u.id, $3 FROM users u JOIN user_roles r ON r.user_id = u.id AND r.role = 'learner' WHERE u.department_id = $2 AND u.id <> $4",
    [campaign.id, dep("Finance"), campaignFrom.toISOString(), accounts.alex],
  );

  // --- Simulate history --------------------------------------------------------------------------------
  let sessionsPlayed = 0;
  for (const [index, profile] of profiles.entries()) {
    const learner = new SimulatedLearner(services, profile, mulberry32(1000 + index));
    const joined = new Date(start.getTime() + random() * 60 * DAY_MS);
    const isFinance = profile.departmentId === dep("Finance");
    sessionsPlayed += await learner.simulatePeriod(joined, new Date(now.getTime() - 2 * DAY_MS), {
      meanGapDays: 13 + random() * 8,
      campaign: isFinance ? { id: campaign.id, keys: ["BEC-001", "BEC-002", "BEC-003"], from: campaignFrom, to: now } : undefined,
    });
    if (index % 10 === 9) console.log(`demo: simulated ${index + 1}/${profiles.length} learners (${sessionsPlayed} sessions)`);
  }

  // Alex: a scripted journey — difficulty under authority + urgency, targeted practice, then improvement.
  const alexProfile: LearnerProfile = {
    userId: accounts.alex,
    departmentId: dep("Finance"),
    jobRole: "Accounts payable specialist",
    audienceSegments: ["all_users", "finance"],
    base: 0.7,
    cueAdjustments: { authority: -0.35, urgency: -0.2 },
    learningRate: 0.0,
    override: (at) => (at.getTime() > now.getTime() - 70 * DAY_MS ? 0.9 : null),
  };
  const alex = new SimulatedLearner(services, alexProfile, mulberry32(4242));
  let at = new Date(now.getTime() - 160 * DAY_MS);
  for (const key of ["PHISH-001", "BEC-001", "BEC-003"]) {
    at = await alex.playSession(at, { scenarioKey: key });
    at = new Date(at.getTime() + 9 * DAY_MS);
  }
  at = new Date(now.getTime() - 100 * DAY_MS);
  while (at < new Date(now.getTime() - 6 * DAY_MS)) {
    const rec = await services.recommendations.generate(accounts.alex, alexProfile.audienceSegments, at);
    if (!rec) break;
    at = await alex.playSession(at, { recommendationId: rec.id });
    at = new Date(at.getTime() + 11 * DAY_MS);
    sessionsPlayed += 1;
  }

  // --- Program-level records -----------------------------------------------------------------------------
  const month = (offset: number) => {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - offset, 1));
    return d.toISOString().slice(0, 10);
  };
  const reported = [41, 48, 57, 63, 71, 78];
  const incidents = [6, 5, 5, 3, 3, 2];
  for (let i = 0; i < 6; i++) {
    await db.query(
      "INSERT INTO outcome_indicators (period_month, indicator, value, source, notes, entered_by) VALUES ($1, 'reported_suspicious_emails', $2, 'SOC ticketing system (monthly export)', '', $4), ($1, 'phishing_incidents', $3, 'SOC incident register', 'Confirmed incidents with employee interaction', $4)",
      [month(6 - i), reported[i], incidents[i], accounts.admin],
    );
  }
  await db.query(
    "INSERT INTO maturity_assessments (assessed_by, assessed_at, sans_stage, notes, evidence) VALUES ($1, $2, 3, $3, '{}')",
    [
      accounts.leader,
      new Date(now.getTime() - 30 * DAY_MS).toISOString(),
      "Ongoing scenario-based practice with behavior metrics (click, report, verification) is in place. Leadership reporting is quarterly. Not yet stage 4: culture measures and sustained multi-year trends are not established; technical metric alignment is manual.",
    ],
  );
  await db.query("UPDATE recommendations SET status = 'superseded' WHERE status = 'offered'");
  console.log(`demo: created ${profiles.length + 4} users and simulated ${sessionsPlayed} sessions.`);
}

try {
  await main();
} finally {
  await pool.end();
}
