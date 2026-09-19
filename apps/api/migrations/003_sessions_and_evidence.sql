-- Behavioral evidence: sessions and append-only events, plus campaigns and recommendations.
-- docs/ARCHITECTURE.md §C.1, §E

CREATE TABLE campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'closed')),
  starts_at timestamptz,
  ends_at timestamptz,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at)
);

CREATE TABLE campaign_scenarios (
  campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  scenario_id uuid NOT NULL REFERENCES scenarios(id),
  PRIMARY KEY (campaign_id, scenario_id)
);

CREATE TABLE campaign_participants (
  campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id),
  assigned_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (campaign_id, user_id)
);

CREATE TABLE recommendations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id),
  scenario_version_id uuid NOT NULL REFERENCES scenario_versions(id),
  training_module_id text REFERENCES training_modules(id),
  primary_rule text NOT NULL,
  reason_codes text[] NOT NULL,
  explanation text NOT NULL,
  reasons jsonb NOT NULL,
  rule_trace jsonb NOT NULL,
  candidate_scores jsonb NOT NULL,
  focus_skills text[] NOT NULL,
  focus_cues text[] NOT NULL,
  target_challenge smallint NOT NULL,
  scoring_config_version integer NOT NULL REFERENCES scoring_configs(version),
  status text NOT NULL DEFAULT 'offered' CHECK (status IN ('offered', 'started', 'superseded')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX recommendations_user_idx ON recommendations (user_id, created_at DESC);
CREATE UNIQUE INDEX recommendations_one_offered ON recommendations (user_id) WHERE status = 'offered';

CREATE TABLE scenario_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id),
  scenario_version_id uuid NOT NULL REFERENCES scenario_versions(id),
  origin text NOT NULL CHECK (origin IN ('recommended', 'campaign', 'library', 'preview')),
  recommendation_id uuid REFERENCES recommendations(id),
  campaign_id uuid REFERENCES campaigns(id),
  -- Snapshots at session start so historical reporting reflects the org structure at the time.
  department_id uuid REFERENCES departments(id),
  job_role text,
  started_at timestamptz NOT NULL,
  -- Projection columns (rebuildable from session_events).
  status text NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'completed', 'abandoned')),
  current_node_id text,
  last_seq integer NOT NULL DEFAULT 0,
  completed_at timestamptz
);
CREATE INDEX scenario_sessions_user_idx ON scenario_sessions (user_id, started_at DESC);
CREATE INDEX scenario_sessions_version_idx ON scenario_sessions (scenario_version_id);
CREATE UNIQUE INDEX scenario_sessions_one_active_per_version ON scenario_sessions (user_id, scenario_version_id) WHERE status = 'in_progress';

CREATE TABLE session_events (
  id bigserial PRIMARY KEY,
  session_id uuid NOT NULL REFERENCES scenario_sessions(id),
  seq integer NOT NULL CHECK (seq >= 1),
  user_id uuid NOT NULL REFERENCES users(id),
  scenario_version_id uuid NOT NULL REFERENCES scenario_versions(id),
  event_type text NOT NULL CHECK (event_type IN (
    'scenario_started', 'node_viewed', 'sender_inspected', 'link_inspected', 'attachment_inspected',
    'header_inspected', 'caller_inspected', 'url_inspected', 'request_inspected', 'option_selected',
    'verification_attempted', 'report_attempted', 'feedback_viewed', 'scenario_completed', 'scenario_abandoned'
  )),
  node_id text,
  option_id text,
  target_id text,
  occurred_at timestamptz NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (session_id, seq)
);
CREATE INDEX session_events_user_idx ON session_events (user_id, occurred_at);
CREATE INDEX session_events_type_idx ON session_events (event_type, occurred_at);

CREATE TRIGGER session_events_append_only BEFORE UPDATE OR DELETE ON session_events
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

CREATE TABLE learner_activity_events (
  id bigserial PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id),
  event_type text NOT NULL CHECK (event_type IN ('recommendation_viewed', 'recommendation_explanation_viewed', 'training_viewed', 'training_completed')),
  ref_type text NOT NULL,
  ref_id text NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX learner_activity_user_idx ON learner_activity_events (user_id, occurred_at);

CREATE TRIGGER learner_activity_append_only BEFORE UPDATE OR DELETE ON learner_activity_events
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
