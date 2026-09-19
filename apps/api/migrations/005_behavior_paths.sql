-- Stage 3: decision path and recovery per completed session (docs/STAGE3_DESIGN.md §5).
-- DERIVED and rebuildable from session_events + immutable scenario_versions (npm run rebuild:derived).

CREATE TABLE session_paths (
  session_id uuid PRIMARY KEY REFERENCES scenario_sessions(id),
  user_id uuid NOT NULL REFERENCES users(id),
  scenario_version_id uuid NOT NULL REFERENCES scenario_versions(id),
  department_id uuid,
  job_role text,
  signals_available boolean NOT NULL,
  signal_inspected boolean NOT NULL,
  verification text NOT NULL CHECK (verification IN ('independent', 'in_band', 'none')),
  first_decision text CHECK (first_decision IN ('safe', 'partially_safe', 'unsafe', 'neutral')),
  consequence text,
  reported boolean NOT NULL,
  knowing_doing_gap boolean NOT NULL,
  mistake_node_id text,
  recovery_opportunity boolean NOT NULL,
  recovery_detected boolean,
  recovery_stopped boolean,
  recovery_reported boolean,
  recovery_concealed boolean,
  recovery_contained boolean,
  recovery_outcome text NOT NULL CHECK (recovery_outcome IN ('no_mistake', 'no_opportunity', 'recovered', 'partially_recovered', 'not_recovered')),
  completed_at timestamptz NOT NULL
);
CREATE INDEX session_paths_user_idx ON session_paths (user_id, completed_at);
CREATE INDEX session_paths_version_idx ON session_paths (scenario_version_id);

CREATE INDEX learner_activity_type_ref_idx ON learner_activity_events (event_type, ref_id, occurred_at);
