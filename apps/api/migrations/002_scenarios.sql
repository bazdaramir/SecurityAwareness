-- Scenario library with immutable versions and an enforced authoring lifecycle.
-- docs/ARCHITECTURE.md §C.1, §D; TRACEABILITY.md T1, T8

CREATE TABLE scenarios (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL UNIQUE CHECK (key ~ '^[A-Z]{2,6}-[0-9]{3}$'),
  domain_id text NOT NULL,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE scenario_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scenario_id uuid NOT NULL REFERENCES scenarios(id),
  version integer NOT NULL CHECK (version >= 1),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'in_review', 'approved', 'published', 'retired')),
  definition jsonb NOT NULL,
  definition_hash text NOT NULL,
  schema_version integer NOT NULL,
  -- Denormalized, derived from `definition` at write time for selection and reporting.
  title text NOT NULL,
  domain_id text NOT NULL,
  target_skills text[] NOT NULL,
  cues text[] NOT NULL,
  audience text[] NOT NULL,
  measurable_behaviors text[] NOT NULL,
  difficulty jsonb NOT NULL,
  challenge_level smallint NOT NULL CHECK (challenge_level BETWEEN 1 AND 5),
  decision_points smallint NOT NULL,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  submitted_at timestamptz,
  reviewed_by uuid REFERENCES users(id),
  reviewed_at timestamptz,
  review_notes text,
  published_by uuid REFERENCES users(id),
  published_at timestamptz,
  retired_at timestamptz,
  UNIQUE (scenario_id, version)
);
CREATE UNIQUE INDEX scenario_versions_one_published ON scenario_versions (scenario_id) WHERE status = 'published';
CREATE INDEX scenario_versions_status_idx ON scenario_versions (status);

-- A version's content is frozen once it leaves draft; transitions follow the lifecycle.
CREATE FUNCTION guard_scenario_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' THEN
      RAISE EXCEPTION 'Only draft scenario versions can be deleted' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.status <> 'draft' AND (NEW.definition IS DISTINCT FROM OLD.definition OR NEW.definition_hash IS DISTINCT FROM OLD.definition_hash) THEN
    RAISE EXCEPTION 'Scenario version % v% is % and immutable; create a new version', OLD.scenario_id, OLD.version, OLD.status
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
       (OLD.status = 'draft' AND NEW.status = 'in_review')
    OR (OLD.status = 'in_review' AND NEW.status IN ('draft', 'approved'))
    OR (OLD.status = 'approved' AND NEW.status IN ('published', 'draft'))
    OR (OLD.status = 'published' AND NEW.status = 'retired')
  ) THEN
    RAISE EXCEPTION 'Invalid scenario lifecycle transition % -> %', OLD.status, NEW.status USING ERRCODE = 'integrity_constraint_violation';
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER scenario_versions_guard BEFORE UPDATE OR DELETE ON scenario_versions
  FOR EACH ROW EXECUTE FUNCTION guard_scenario_version();

CREATE TABLE scenario_status_log (
  id bigserial PRIMARY KEY,
  scenario_version_id uuid NOT NULL REFERENCES scenario_versions(id) ON DELETE CASCADE,
  from_status text,
  to_status text NOT NULL,
  actor_id uuid REFERENCES users(id),
  note text,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE training_modules (
  id text PRIMARY KEY,
  title text NOT NULL,
  skills text[] NOT NULL,
  cues text[] NOT NULL,
  definition jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE scoring_configs (
  version integer PRIMARY KEY,
  config jsonb NOT NULL,
  active boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX scoring_configs_one_active ON scoring_configs (active) WHERE active;
