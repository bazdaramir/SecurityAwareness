import { isDecisionNode, type DecisionNode, type Option } from "@awareness/domain";
import type { Services } from "../services.js";

/**
 * Demo-data simulation. Synthetic learners play scenarios THROUGH THE REAL SERVICES (session commands,
 * projections, rule-based recommendations) with a back-dated clock, so demo dashboards are produced by
 * exactly the same code paths as production data. The behavior model below is invented for demonstration
 * only and makes no empirical claim about how people behave.
 */

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface LearnerProfile {
  userId: string;
  departmentId: string | null;
  jobRole: string;
  audienceSegments: string[];
  /** Baseline probability of choosing a safe option. */
  base: number;
  /** Per-cue adjustments to the safe probability (negative = more susceptible in this simulation). */
  cueAdjustments: Record<string, number>;
  /** How much the learner improves on a cue after receiving feedback on an unsafe decision. */
  learningRate: number;
  /** Optional time-based override (e.g., a scripted improvement after a date). */
  override?: (at: Date) => number | null;
}

const DAY_MS = 86_400_000;

export class SimulatedLearner {
  private readonly learned: Record<string, number> = {};

  constructor(
    private readonly services: Services,
    readonly profile: LearnerProfile,
    private readonly random: () => number,
  ) {}

  private safeProbability(node: DecisionNode, challenge: number, at: Date): number {
    const override = this.profile.override?.(at);
    if (override !== null && override !== undefined) return override;
    const cueEffect = node.cues.reduce((sum, cue) => sum + (this.profile.cueAdjustments[cue] ?? 0) + (this.learned[cue] ?? 0), 0);
    return Math.min(0.96, Math.max(0.05, this.profile.base + cueEffect - 0.05 * (challenge - 2)));
  }

  private pickOption(options: Option[], pSafe: number): Option {
    const safe = options.filter((o) => o.classification === "safe");
    const partial = options.filter((o) => o.classification === "partially_safe");
    const unsafe = options.filter((o) => o.classification === "unsafe");
    const neutral = options.filter((o) => o.classification === "neutral");
    if (safe.length + partial.length + unsafe.length === 0) return neutral[0] ?? options[0]!;
    const r = this.random();
    if (r < pSafe && safe.length) return safe[Math.floor(this.random() * safe.length)]!;
    if (partial.length && this.random() < 0.35) return partial[Math.floor(this.random() * partial.length)]!;
    if (unsafe.length) return unsafe[Math.floor(this.random() * unsafe.length)]!;
    return (partial[0] ?? safe[0])!;
  }

  /** Plays one full session starting at `start`. Returns the time the learner finished. */
  async playSession(start: Date, input: { recommendationId: string } | { scenarioKey: string; campaignId?: string }, abandon = false): Promise<Date> {
    const { sessions, catalog } = this.services;
    let now = new Date(start);
    const tick = (minSeconds: number, maxSeconds: number) => {
      now = new Date(now.getTime() + (minSeconds + this.random() * (maxSeconds - minSeconds)) * 1000);
      return now;
    };
    const user = { id: this.profile.userId, departmentId: this.profile.departmentId, jobRole: this.profile.jobRole, audienceSegments: this.profile.audienceSegments };
    const started = await sessions.start(user, input, now);
    let view = started.view;
    const sessionId = started.sessionId;
    const versionId = (await this.services.pool.query<{ scenario_version_id: string }>("SELECT scenario_version_id FROM scenario_sessions WHERE id = $1", [sessionId])).rows[0]!.scenario_version_id;
    const version = await catalog.getVersion(versionId);

    let guard = 0;
    while (view.status === "in_progress" && guard++ < 40) {
      if (view.feedback) {
        view = await sessions.command(sessionId, user.id, view.seq, { type: "continue" }, tick(6, 25));
        continue;
      }
      const node = version.definition.nodes.find((n) => n.id === view.step?.nodeId);
      if (!isDecisionNode(node)) break;
      if (abandon && view.progress.decisionsMade >= 1) {
        await sessions.command(sessionId, user.id, view.seq, { type: "abandon" }, tick(20, 90));
        return now;
      }
      const pSafe = this.safeProbability(node, version.metadata.challengeLevel, now);
      if (node.inspectables.length && this.random() < 0.15 + 0.45 * pSafe) {
        const inspectable = node.inspectables[Math.floor(this.random() * node.inspectables.length)]!;
        view = await sessions.command(sessionId, user.id, view.seq, { type: "inspect", inspectableId: inspectable.id }, tick(4, 20));
      }
      const available = view.step!.options.map((o) => node.options.find((x) => x.id === o.id)!);
      const option = this.pickOption(available, pSafe);
      view = await sessions.command(sessionId, user.id, view.seq, { type: "select_option", optionId: option.id }, tick(option.behaviors.includes("reported") ? 6 : 10, 70));
      if (option.classification === "unsafe" || option.classification === "partially_safe") {
        for (const cue of node.cues) this.learned[cue] = Math.min(0.35, (this.learned[cue] ?? 0) + this.profile.learningRate);
      }
    }
    return now;
  }

  /** Simulates participation between two dates, mostly following the adaptive recommendations. */
  async simulatePeriod(from: Date, to: Date, options: { meanGapDays: number; campaign?: { id: string; keys: string[]; from: Date; to: Date } }): Promise<number> {
    const { recommendations, catalog, pool } = this.services;
    let at = new Date(from.getTime() + this.random() * options.meanGapDays * DAY_MS);
    let played = 0;
    const campaignRemaining = options.campaign ? [...options.campaign.keys] : [];

    while (at < to) {
      at = new Date(at.getTime() + (9 + Math.floor(this.random() * 8)) * 3600_000); // working hours
      const abandon = this.random() < 0.05;
      const campaign = options.campaign;
      if (campaign && campaignRemaining.length && at >= campaign.from && at < campaign.to && this.random() < 0.6) {
        await this.playSession(at, { scenarioKey: campaignRemaining.shift()!, campaignId: campaign.id }, abandon);
      } else if (this.random() < 0.78) {
        const rec = await recommendations.generate(this.profile.userId, this.profile.audienceSegments, at);
        if (!rec) break;
        if (rec.trainingModuleId && this.random() < 0.55) {
          await pool.query(
            "INSERT INTO learner_activity_events (user_id, event_type, ref_type, ref_id, occurred_at) VALUES ($1, 'training_viewed', 'training_module', $2, $3), ($1, 'training_completed', 'training_module', $2, $4)",
            [this.profile.userId, rec.trainingModuleId, at.toISOString(), new Date(at.getTime() + 150_000).toISOString()],
          );
          at = new Date(at.getTime() + 180_000);
        }
        if (this.random() < 0.3) {
          await pool.query(
            "INSERT INTO learner_activity_events (user_id, event_type, ref_type, ref_id, occurred_at) VALUES ($1, 'recommendation_explanation_viewed', 'recommendation', $2, $3)",
            [this.profile.userId, rec.id, at.toISOString()],
          );
        }
        await this.playSession(at, { recommendationId: rec.id }, abandon);
      } else {
        const library = (await catalog.publishedVersions()).filter((v) => v.metadata.audience.some((a) => this.profile.audienceSegments.includes(a)));
        const pick = library[Math.floor(this.random() * library.length)]!;
        await this.playSession(at, { scenarioKey: pick.key }, abandon);
      }
      played += 1;
      at = new Date(at.getTime() + (options.meanGapDays * (0.5 + this.random())) * DAY_MS);
    }
    return played;
  }
}
