-- DERIVED tables: interpretations of evidence. All can be truncated and rebuilt from
-- session_events + immutable scenario_versions + the active scoring config (npm run rebuild:derived).
-- docs/ARCHITECTURE.md §A.4.3, §C.2

CREATE TABLE decision_facts (
  session_event_id bigint PRIMARY KEY REFERENCES session_events(id),
  session_id uuid NOT NULL REFERENCES scenario_sessions(id),
  user_id uuid NOT NULL REFERENCES users(id),
  scenario_id uuid NOT NULL REFERENCES scenarios(id),
  scenario_version_id uuid NOT NULL REFERENCES scenario_versions(id),
  domain_id text NOT NULL,
  node_id text NOT NULL,
  option_id text NOT NULL,
  is_choice boolean NOT NULL,
  classification text NOT NULL CHECK (classification IN ('safe', 'partially_safe', 'unsafe', 'neutral')),
  behaviors text[] NOT NULL,
  cues text[] NOT NULL,
  score_delta integer NOT NULL,
  decision_ms integer,
  inspected_before boolean NOT NULL,
  department_id uuid,
  job_role text,
  occurred_at timestamptz NOT NULL
);
CREATE INDEX decision_facts_user_idx ON decision_facts (user_id, occurred_at);
CREATE INDEX decision_facts_time_idx ON decision_facts (occurred_at);
CREATE INDEX decision_facts_version_idx ON decision_facts (scenario_version_id);

CREATE TABLE skill_evidence (
  id bigserial PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id),
  skill_id text NOT NULL,
  session_id uuid NOT NULL REFERENCES scenario_sessions(id),
  session_event_id bigint NOT NULL REFERENCES session_events(id),
  scenario_version_id uuid NOT NULL REFERENCES scenario_versions(id),
  delta smallint NOT NULL,
  cues text[] NOT NULL,
  occurred_at timestamptz NOT NULL
);
CREATE INDEX skill_evidence_user_skill_idx ON skill_evidence (user_id, skill_id, occurred_at);

CREATE TABLE session_results (
  session_id uuid PRIMARY KEY REFERENCES scenario_sessions(id),
  safe_count integer NOT NULL,
  partially_safe_count integer NOT NULL,
  unsafe_count integer NOT NULL,
  neutral_count integer NOT NULL,
  score_total integer NOT NULL,
  outcome text NOT NULL,
  end_outcome text,
  reported boolean NOT NULL,
  completed_at timestamptz NOT NULL
);

CREATE TABLE user_skill_states (
  user_id uuid NOT NULL REFERENCES users(id),
  skill_id text NOT NULL,
  level text NOT NULL,
  estimate numeric(4, 3),
  confidence text NOT NULL,
  evidence_count integer NOT NULL,
  weighted_evidence numeric(8, 3) NOT NULL,
  recent_success_rate numeric(4, 3),
  recent_failure_rate numeric(4, 3),
  last_assessed_at timestamptz,
  trend text NOT NULL,
  stale boolean NOT NULL,
  explanation jsonb NOT NULL,
  scoring_config_version integer NOT NULL REFERENCES scoring_configs(version),
  computed_at timestamptz NOT NULL,
  PRIMARY KEY (user_id, skill_id)
);

CREATE TABLE skill_state_snapshots (
  id bigserial PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id),
  skill_id text NOT NULL,
  session_id uuid NOT NULL REFERENCES scenario_sessions(id),
  level text NOT NULL,
  estimate numeric(4, 3),
  evidence_count integer NOT NULL,
  scoring_config_version integer NOT NULL,
  captured_at timestamptz NOT NULL
);
CREATE INDEX skill_state_snapshots_user_idx ON skill_state_snapshots (user_id, skill_id, captured_at);
CREATE INDEX skill_state_snapshots_time_idx ON skill_state_snapshots (captured_at);

-- Program-level records (not individual scores).
CREATE TABLE maturity_assessments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  assessed_by uuid NOT NULL REFERENCES users(id),
  assessed_at timestamptz NOT NULL DEFAULT now(),
  -- SANS Security Awareness Maturity Model stage (1-5), as self-assessed by the program owner.
  sans_stage smallint NOT NULL CHECK (sans_stage BETWEEN 1 AND 5),
  notes text NOT NULL,
  evidence jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE outcome_indicators (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  period_month date NOT NULL CHECK (extract(day FROM period_month) = 1),
  indicator text NOT NULL CHECK (indicator IN ('reported_suspicious_emails', 'phishing_incidents', 'account_compromises', 'data_handling_incidents', 'malware_infections')),
  value numeric NOT NULL CHECK (value >= 0),
  source text NOT NULL,
  notes text NOT NULL DEFAULT '',
  entered_by uuid NOT NULL REFERENCES users(id),
  entered_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (period_month, indicator)
);
