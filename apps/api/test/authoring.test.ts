import { scenarioDocuments } from "@awareness/content";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { one } from "../src/db/db.js";
import { createHarness, type Client, type Harness } from "./harness.js";

let h: Harness;
let author: Client;
let reviewer: Client;
let admin: Client;

const baseDoc = () => structuredClone(scenarioDocuments.find((d) => (d as { key: string }).key === "PHISH-001")) as Record<string, any>;

beforeAll(async () => {
  h = await createHarness();
  await h.createUser({ email: "author@test.local", roles: ["author", "reviewer"] });
  await h.createUser({ email: "reviewer@test.local", roles: ["reviewer"] });
  await h.createUser({ email: "admin@test.local", roles: ["program_admin"] });
  author = await h.login("author@test.local");
  reviewer = await h.login("reviewer@test.local");
  admin = await h.login("admin@test.local");
});
afterAll(async () => h?.close());

describe("scenario authoring lifecycle", () => {
  let scenarioId: string;
  let versionId: string;

  it("validates documents and reports structural and semantic problems", async () => {
    const bad = baseDoc();
    bad.nodes[0].options[0].next = "nowhere";
    const result = (await author.post("/api/authoring/validate", { definition: bad })).json();
    expect(result.valid).toBe(false);
    expect(result.errors.map((e: { code: string }) => e.code)).toContain("unknown_next_node");
  });

  it("creates a draft scenario as data", async () => {
    const doc = baseDoc();
    doc.key = "PHISH-900";
    doc.title = "Mailbox Almost Full (authored copy)";
    const response = await author.post("/api/authoring/scenarios", { definition: doc });
    expect(response.statusCode).toBe(201);
    ({ scenarioId, versionId } = response.json());
    const detail = (await author.get(`/api/authoring/scenarios/${scenarioId}`)).json();
    expect(detail.versions[0]).toMatchObject({ version: 1, status: "draft" });
    expect(detail.versions[0].validation.valid).toBe(true);
  });

  it("allows editing drafts but not changing the key", async () => {
    const doc = baseDoc();
    doc.key = "PHISH-900";
    doc.summary = "Edited summary";
    expect((await author.put(`/api/authoring/versions/${versionId}`, { definition: doc })).statusCode).toBe(200);
    doc.key = "PHISH-901";
    expect((await author.put(`/api/authoring/versions/${versionId}`, { definition: doc })).statusCode).toBe(400);
  });

  it("enforces who can move a scenario through review and publication", async () => {
    expect((await reviewer.post(`/api/authoring/versions/${versionId}/transition`, { to: "in_review" })).statusCode).toBe(403);
    expect((await author.post(`/api/authoring/versions/${versionId}/transition`, { to: "in_review" })).statusCode).toBe(200);
    // Separation of duties: the author also holds the reviewer role but cannot approve their own work.
    expect((await author.post(`/api/authoring/versions/${versionId}/transition`, { to: "approved" })).statusCode).toBe(403);
    expect((await reviewer.post(`/api/authoring/versions/${versionId}/transition`, { to: "draft" })).statusCode).toBe(400); // note required
    expect((await reviewer.post(`/api/authoring/versions/${versionId}/transition`, { to: "approved", note: "Looks good" })).statusCode).toBe(200);
    expect((await reviewer.post(`/api/authoring/versions/${versionId}/transition`, { to: "published" })).statusCode).toBe(403);
    expect((await admin.post(`/api/authoring/versions/${versionId}/transition`, { to: "published" })).statusCode).toBe(200);
    expect((await admin.post(`/api/authoring/versions/${versionId}/transition`, { to: "draft", note: "x" })).statusCode).toBe(409);
  });

  it("freezes published versions at the database level", async () => {
    await expect(h.pool.query("UPDATE scenario_versions SET definition = '{}'::jsonb WHERE id = $1", [versionId])).rejects.toThrow(/immutable/);
    const doc = baseDoc();
    doc.key = "PHISH-900";
    expect((await author.put(`/api/authoring/versions/${versionId}`, { definition: doc })).statusCode).toBe(409);
  });

  it("creates a new version for changes and retires the old one on publish, preserving history", async () => {
    const draft = (await author.post(`/api/authoring/scenarios/${scenarioId}/drafts`)).json();
    expect(draft.version).toBe(2);
    expect((await author.post(`/api/authoring/scenarios/${scenarioId}/drafts`)).statusCode).toBe(409);
    await author.post(`/api/authoring/versions/${draft.versionId}/transition`, { to: "in_review" });
    await reviewer.post(`/api/authoring/versions/${draft.versionId}/transition`, { to: "approved", note: "ok" });
    await admin.post(`/api/authoring/versions/${draft.versionId}/transition`, { to: "published" });
    const v1 = await one<{ status: string }>(h.pool, "SELECT status FROM scenario_versions WHERE id = $1", [versionId]);
    const v2 = await one<{ status: string }>(h.pool, "SELECT status FROM scenario_versions WHERE id = $1", [draft.versionId]);
    expect([v1.status, v2.status]).toEqual(["retired", "published"]);
  });

  it("refuses to submit invalid scenarios for review", async () => {
    const doc = baseDoc();
    doc.key = "PHISH-902";
    doc.nodes[0].options[0].skillEffects.push({ skill: "data_protection", delta: -1 }); // not a target skill
    const created = (await author.post("/api/authoring/scenarios", { definition: doc })).json();
    const response = await author.post(`/api/authoring/versions/${created.versionId}/transition`, { to: "in_review" });
    expect(response.statusCode).toBe(422);
    expect(response.json().error.details.map((d: { code: string }) => d.code)).toContain("skill_not_targeted");
  });
});
