-- HomeRow typing tutor — initial schema (PostgreSQL 14+)
-- All timestamps are stored as timestamptz (UTC) and displayed in the school
-- timezone (default Asia/Amman).

-- gen_random_uuid() is built into PostgreSQL 13+ (no extension needed)

CREATE TABLE schools (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name          text NOT NULL,
  timezone      text NOT NULL DEFAULT 'Asia/Amman',
  settings      jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_demo       boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id      uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  email          text NOT NULL,
  display_name   text NOT NULL,
  role           text NOT NULL CHECK (role IN ('student','teacher','admin')),
  grade          int,
  password_hash  text,             -- local/dev accounts only; null for Entra ID users
  external_id    text,             -- Entra ID object id (oid)
  active         boolean NOT NULL DEFAULT true,
  preferences    jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_demo        boolean NOT NULL DEFAULT false,
  created_at     timestamptz NOT NULL DEFAULT now(),
  last_login_at  timestamptz,
  UNIQUE (school_id, email)
);
CREATE UNIQUE INDEX users_external_id ON users(external_id) WHERE external_id IS NOT NULL;

CREATE TABLE sessions (
  id_hash      text PRIMARY KEY,   -- sha256 of the session token (token itself never stored)
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf_token   text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  user_agent   text
);
CREATE INDEX sessions_user ON sessions(user_id);

CREATE TABLE classes (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id     uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  name          text NOT NULL,
  grade         int NOT NULL,
  academic_year text NOT NULL,
  archived      boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE class_teachers (
  class_id  uuid NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  user_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (class_id, user_id)
);

CREATE TABLE enrolments (
  class_id    uuid NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  student_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (class_id, student_id)
);
CREATE INDEX enrolments_student ON enrolments(student_id);

-- Courses are language/layout specific (English now, Arabic in Phase 2).
CREATE TABLE courses (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code        text NOT NULL UNIQUE,        -- e.g. 'en'
  language    text NOT NULL,               -- BCP-47
  layout_id   text NOT NULL,               -- e.g. 'us-qwerty'
  direction   text NOT NULL CHECK (direction IN ('ltr','rtl')),
  title       text NOT NULL,
  status      text NOT NULL DEFAULT 'active' CHECK (status IN ('active','draft','hidden')),
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE curriculum_versions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id   uuid NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  version     int NOT NULL,
  label       text NOT NULL,
  source      text,                        -- e.g. 'english_foundation_curriculum.json schema 1'
  created_by  uuid REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (course_id, version)
);

-- Mastery rules are immutable once used; edits create a new version row.
CREATE TABLE mastery_rules (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code        text NOT NULL,               -- foundation, fluency, intro, assessment, response
  version     int NOT NULL,
  params      jsonb NOT NULL,
  created_by  uuid REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (code, version)
);

CREATE TABLE units (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id     uuid NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  code          text NOT NULL,             -- L01, C14, M1, F2 ...
  pathway       text NOT NULL,             -- foundation, class14, class15, class16, maths, fluency, supplementary, custom
  title         text NOT NULL,
  focus         text NOT NULL DEFAULT '',
  class_number  int,
  sort_order    int NOT NULL,
  new_keys      jsonb NOT NULL DEFAULT '[]'::jsonb,   -- key tokens
  permitted     text,                      -- explicit permitted set (null = cumulative within pathway)
  source_reference_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  UNIQUE (course_id, code)
);

CREATE TABLE activities (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_id        uuid NOT NULL REFERENCES units(id) ON DELETE CASCADE,
  code           text NOT NULL UNIQUE,     -- L01-lesson, L01-practice1, C14-A, custom-xxxx
  kind           text NOT NULL,            -- lesson, practice1, practice2, drill, assessment, response, custom
  title          text NOT NULL,
  sort_order     int NOT NULL,
  rule_code      text NOT NULL,
  guidance       text NOT NULL DEFAULT 'full' CHECK (guidance IN ('full','optional','hidden-default','hidden')),
  timed_seconds  int,
  form           text,
  prompt         text,
  permitted      text,                     -- explicit permitted set override (custom/generated)
  published      boolean NOT NULL DEFAULT true,
  is_generated   boolean NOT NULL DEFAULT false,
  created_by     uuid REFERENCES users(id),
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX activities_unit ON activities(unit_id, sort_order);

-- Every edit of an exercise text is a new version; attempts reference the exact version.
CREATE TABLE activity_texts (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  activity_id  uuid NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  version      int NOT NULL,
  text         text NOT NULL,
  status       text NOT NULL CHECK (status IN ('draft','published','retired')),
  note         text,
  created_by   uuid REFERENCES users(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  UNIQUE (activity_id, version)
);
CREATE INDEX activity_texts_current ON activity_texts(activity_id, status);

-- Original RapidTyping records, preserved unchanged and separate from published content.
CREATE TABLE source_records (
  id           serial PRIMARY KEY,
  language     text NOT NULL,
  source_id    text NOT NULL,
  name         text NOT NULL,
  text         text NOT NULL,
  imported_from text NOT NULL,
  imported_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (language, source_id, name)
);

-- Teacher-controlled access to Classes 14-16 and independent pathways.
CREATE TABLE access_grants (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  feature     text NOT NULL,               -- class14, class15, class16, maths, fluency
  class_id    uuid REFERENCES classes(id) ON DELETE CASCADE,
  student_id  uuid REFERENCES users(id) ON DELETE CASCADE,
  granted_by  uuid NOT NULL REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  revoked_at  timestamptz,
  revoked_by  uuid REFERENCES users(id),
  CHECK ((class_id IS NULL) <> (student_id IS NULL))
);

-- Individual accommodations / targets (audited). activity_id null = all foundation activities.
CREATE TABLE student_targets (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activity_id uuid REFERENCES activities(id) ON DELETE CASCADE,
  params      jsonb NOT NULL,              -- partial MasteryRule
  reason      text NOT NULL,
  set_by      uuid NOT NULL REFERENCES users(id),
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Audited manual unlocks/completions by teachers.
CREATE TABLE progress_overrides (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activity_id uuid NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  action      text NOT NULL CHECK (action IN ('unlock','complete')),
  reason      text NOT NULL,
  set_by      uuid NOT NULL REFERENCES users(id),
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE assignments (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id     uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  title         text NOT NULL,
  instructions  text NOT NULL DEFAULT '',
  activity_id   uuid NOT NULL REFERENCES activities(id),
  created_by    uuid NOT NULL REFERENCES users(id),
  due_at        timestamptz,
  target_params jsonb,                     -- optional partial MasteryRule
  required_successes int NOT NULL DEFAULT 1,
  archived      boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE assignment_targets (
  assignment_id uuid NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
  student_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  class_id      uuid REFERENCES classes(id) ON DELETE SET NULL,
  PRIMARY KEY (assignment_id, student_id)
);

CREATE TABLE recommendations (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  signature     text NOT NULL,
  kind          text NOT NULL,
  title         text NOT NULL,
  reason        text NOT NULL,
  target_keys   jsonb NOT NULL DEFAULT '[]'::jsonb,
  area          text NOT NULL DEFAULT '',
  priority      int NOT NULL DEFAULT 2,
  activity_ids  jsonb NOT NULL DEFAULT '[]'::jsonb,   -- existing + generated activities, in order
  exercise_count int NOT NULL DEFAULT 1,
  estimated_minutes int NOT NULL DEFAULT 10,
  target        jsonb NOT NULL DEFAULT '{}'::jsonb,
  evidence      jsonb NOT NULL DEFAULT '{}'::jsonb,
  status        text NOT NULL DEFAULT 'active' CHECK (status IN ('active','completed','resolved','dismissed','suppressed')),
  source        text NOT NULL DEFAULT 'system' CHECK (source IN ('system','teacher')),
  teacher_edited boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  closed_at     timestamptz
);
CREATE INDEX recommendations_student ON recommendations(student_id, status);

CREATE TABLE attempts (
  id               uuid PRIMARY KEY,                 -- generated client-side or server-side; idempotency key
  student_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activity_id      uuid NOT NULL REFERENCES activities(id),
  activity_text_id uuid NOT NULL REFERENCES activity_texts(id),
  reference_text   text NOT NULL,                    -- immutable snapshot
  rule_id          uuid REFERENCES mastery_rules(id),
  rule_snapshot    jsonb NOT NULL,                   -- effective rule incl. accommodations
  mode             text NOT NULL CHECK (mode IN ('practice','assessment')),
  context          jsonb NOT NULL DEFAULT '{}'::jsonb, -- assignment / recommendation ids
  status           text NOT NULL DEFAULT 'active' CHECK (status IN ('active','completed','abandoned','invalidated')),
  started_at       timestamptz NOT NULL DEFAULT now(),
  finalized_at     timestamptz,
  assessed_chars   int,
  correct_chars    int,
  errors           int,
  accuracy         double precision,
  gross_wpm        double precision,
  net_wpm          double precision,
  elapsed_ms       int,
  paused_ms        int NOT NULL DEFAULT 0,
  coverage         double precision,
  corrections      int NOT NULL DEFAULT 0,
  backspace_attempts int NOT NULL DEFAULT 0,
  passed           boolean,
  fail_reasons     jsonb NOT NULL DEFAULT '[]'::jsonb,
  interruptions    jsonb NOT NULL DEFAULT '[]'::jsonb,
  guidance_shown   boolean NOT NULL DEFAULT true,
  client_info      jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX attempts_student ON attempts(student_id, started_at DESC);
CREATE INDEX attempts_activity ON attempts(student_id, activity_id, status);

-- Per-character events for structured exercises only.
CREATE TABLE attempt_keystrokes (
  attempt_id  uuid NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
  idx         int NOT NULL,
  expected    text NOT NULL,
  actual      text NOT NULL,
  correct     boolean NOT NULL,
  t_ms        int NOT NULL,
  latency_ms  int,
  PRIMARY KEY (attempt_id, idx)
);
CREATE INDEX keystrokes_expected ON attempt_keystrokes(expected);

CREATE TABLE original_responses (
  id           uuid PRIMARY KEY,
  student_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activity_id  uuid NOT NULL REFERENCES activities(id),
  prompt       text NOT NULL,
  text         text NOT NULL DEFAULT '',
  status       text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted')),
  started_at   timestamptz NOT NULL DEFAULT now(),
  submitted_at timestamptz,
  duration_ms  int,
  word_count   int,
  char_count   int,
  teacher_comment text,
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX responses_student ON original_responses(student_id);

CREATE TABLE teacher_observations (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  teacher_id    uuid NOT NULL REFERENCES users(id),
  observed_on   date NOT NULL,
  posture       int CHECK (posture BETWEEN 1 AND 4),
  hand_position int CHECK (hand_position BETWEEN 1 AND 4),
  finger_usage  int CHECK (finger_usage BETWEEN 1 AND 4),
  gaze          int CHECK (gaze BETWEEN 1 AND 4),
  concentration int CHECK (concentration BETWEEN 1 AND 4),
  perseverance  int CHECK (perseverance BETWEEN 1 AND 4),
  notes         text NOT NULL DEFAULT '',
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE achievements (
  student_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code        text NOT NULL,
  earned_at   timestamptz NOT NULL DEFAULT now(),
  data        jsonb NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY (student_id, code)
);

CREATE TABLE report_snapshots (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_by  uuid REFERENCES users(id),
  reason      text NOT NULL,
  data        jsonb NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE audit_log (
  id           bigserial PRIMARY KEY,
  school_id    uuid,
  actor_id     uuid,
  action       text NOT NULL,
  target_type  text,
  target_id    text,
  details      jsonb NOT NULL DEFAULT '{}'::jsonb,
  at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_at ON audit_log(at DESC);
