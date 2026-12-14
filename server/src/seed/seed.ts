/**
 * Idempotent content seed.
 *  - Imports the revised English foundation curriculum (authoritative 13-lesson seed)
 *  - Imports authored Class 14–16, maths, fluency and supplementary units
 *  - Preserves the original RapidTyping records unchanged in source_records
 *  - Never overwrites a unit/activity that already exists (teacher edits are kept)
 *  - `--demo` adds clearly labelled demo accounts (refused in production)
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import {
  cleanImportedText, cumulativeSets, validateText, AUTHORED_UNITS, authoredUnitSets, FOUNDATION_META,
  DEFAULT_FOUNDATION_RULE, type UnitDef,
} from '@homerow/core';
import { pool, q, one, tx } from '../db/pool.js';
import { migrate } from '../db/migrate.js';
import { hashPassword } from '../auth/passwords.js';
import { config } from '../config.js';

const contentDir = fileURLToPath(new URL('../../../content/', import.meta.url));

export const RULES: Record<string, object> = {
  foundation: { ...DEFAULT_FOUNDATION_RULE },
  fluency: { ...DEFAULT_FOUNDATION_RULE, maxErrors: null, requiredSuccesses: 1 },
  intro: { minAccuracy: 0, minWpm: 0, maxErrors: null, requiredSuccesses: 1, requireCompletion: true, noCorrections: true, speedMeasure: 'gross' },
  assessment: { minAccuracy: 95, minWpm: 15, maxErrors: null, requiredSuccesses: 1, requireCompletion: false, noCorrections: true, speedMeasure: 'gross', assessment: true, interruptionLimitMs: 15000 },
  response: { minAccuracy: 0, minWpm: 0, maxErrors: null, requiredSuccesses: 1, requireCompletion: false, noCorrections: false, speedMeasure: 'gross' },
};

const ORDER: Record<string, number> = { foundation: 0, class14: 100, class15: 110, class16: 120, maths: 200, fluency: 300, supplementary: 400, custom: 900 };

export async function seedContent(log = (s: string) => console.log(s), data?: { curriculum: any; source: any }) {
  const curriculum = data?.curriculum ?? JSON.parse(readFileSync(contentDir + 'english_foundation_curriculum.json', 'utf8'));
  const source = data?.source ?? JSON.parse(readFileSync(contentDir + 'rapidtyping_source_courses.json', 'utf8'));

  await tx(async (c) => {
    // Course and curriculum version
    let course = await one<{ id: string }>('SELECT id FROM courses WHERE code=$1', ['en'], c);
    if (!course) {
      course = await one('INSERT INTO courses(code, language, layout_id, direction, title) VALUES ($1,$2,$3,$4,$5) RETURNING id',
        ['en', 'en', 'us-qwerty', 'ltr', 'English Touch Typing (US QWERTY)'], c);
      await q('INSERT INTO curriculum_versions(course_id, version, label, source) VALUES ($1,1,$2,$3)',
        [course!.id, 'Initial seed', `english_foundation_curriculum.json schema ${curriculum.schema_version}`], c);
      log('created course en');
    }
    const courseId = course!.id;

    for (const [code, params] of Object.entries(RULES)) {
      await q('INSERT INTO mastery_rules(code, version, params) VALUES ($1,1,$2) ON CONFLICT (code, version) DO NOTHING', [code, params], c);
    }

    // Foundation units from JSON
    const sets = cumulativeSets(curriculum.lessons.map((l: any) => ({ code: l.id, newKeys: l.new_keys })));
    let i = 0;
    for (const l of curriculum.lessons) {
      i++;
      const meta = FOUNDATION_META[l.id];
      const permitted = [...sets.get(l.id)!].join('');
      const unitId = await upsertUnit(c, courseId, {
        code: l.id, pathway: 'foundation', title: meta?.title ?? l.id, focus: meta?.focus ?? '', classNumber: meta?.classNumber,
        newKeys: l.new_keys, activities: [],
      }, i, permitted, l.source_reference_ids ?? []);
      if (!unitId) continue;
      let j = 0;
      for (const a of l.activities) {
        j++;
        const text = cleanImportedText(a.text);
        const v = validateText(text, sets.get(l.id)!);
        if (!v.ok) throw new Error(`Seed validation failed for ${l.id} ${a.type}: ${JSON.stringify(v.issues)}`);
        await insertActivity(c, unitId, {
          code: `${l.id}-${a.type}`, kind: a.type, rule: 'foundation', guidance: 'full',
          title: a.type === 'lesson' ? 'Lesson' : a.type === 'practice1' ? 'Practice 1' : 'Practice 2', text,
        }, j, 'Imported from english_foundation_curriculum.json');
      }
      log(`seeded ${l.id}`);
    }

    // Authored units
    const asets = authoredUnitSets();
    for (const u of AUTHORED_UNITS) {
      const permitted = [...asets.get(u.code)!].join('');
      const order = ORDER[u.pathway] + AUTHORED_UNITS.filter((x) => x.pathway === u.pathway).indexOf(u);
      const unitId = await upsertUnit(c, courseId, u, order, permitted, []);
      if (!unitId) continue;
      let j = 0;
      for (const a of u.activities) {
        j++;
        if (a.kind !== 'response') {
          const v = validateText(a.text, asets.get(u.code)!);
          if (!v.ok) throw new Error(`Seed validation failed for ${a.code}: ${JSON.stringify(v.issues)}`);
        }
        await insertActivity(c, unitId, a, j, 'Authored for HomeRow');
      }
      log(`seeded ${u.code}`);
    }
    // Container for teacher-created and generated exercises
    await upsertUnit(c, courseId, { code: 'CUSTOM', pathway: 'custom', title: 'Custom and generated exercises', focus: '', newKeys: [], activities: [] }, 900, null, []);

    // Original RapidTyping records (historical, unchanged)
    for (const [lang, list] of [['en', source.english], ['ar', source.arabic]] as const) {
      for (const r of list) {
        await q(`INSERT INTO source_records(language, source_id, name, text, imported_from) VALUES ($1,$2,$3,$4,$5)
                 ON CONFLICT (language, source_id, name) DO NOTHING`, [lang, r.ID, r.Name, r.Text, 'rapidtyping_source_courses.json'], c);
      }
    }
  });
}

async function upsertUnit(c: any, courseId: string, u: UnitDef, order: number, permitted: string | null, refs: number[]): Promise<string | null> {
  const existing = await one<{ id: string }>('SELECT id FROM units WHERE course_id=$1 AND code=$2', [courseId, u.code], c);
  if (existing) return null; // never overwrite existing (possibly teacher-edited) content
  const row = await one<{ id: string }>(
    `INSERT INTO units(course_id, code, pathway, title, focus, class_number, sort_order, new_keys, permitted, source_reference_ids)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
    [courseId, u.code, u.pathway, u.title, u.focus, u.classNumber ?? null, order, JSON.stringify(u.newKeys), permitted, JSON.stringify(refs)], c);
  return row!.id;
}

async function insertActivity(c: any, unitId: string, a: { code: string; kind: string; title: string; text: string; rule: string; guidance: string; timedSeconds?: number; form?: string; prompt?: string }, order: number, note: string) {
  const act = await one<{ id: string }>(
    `INSERT INTO activities(unit_id, code, kind, title, sort_order, rule_code, guidance, timed_seconds, form, prompt)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
    [unitId, a.code, a.kind, a.title, order, a.rule, a.guidance, a.timedSeconds ?? null, a.form ?? null, a.prompt ?? null], c);
  await q(`INSERT INTO activity_texts(activity_id, version, text, status, note, published_at) VALUES ($1,1,$2,'published',$3, now())`, [act!.id, a.text, note], c);
}

/** School + optional bootstrap admin (production: BOOTSTRAP_ADMIN_EMAIL, signs in with Entra ID). */
export async function seedSchool() {
  let school = await one<{ id: string }>('SELECT id FROM schools WHERE is_demo=false ORDER BY created_at LIMIT 1');
  if (!school) {
    school = await one('INSERT INTO schools(name, timezone, settings) VALUES ($1,$2,$3) RETURNING id', [
      process.env.SCHOOL_NAME ?? 'Amman National School', process.env.SCHOOL_TIMEZONE ?? 'Asia/Amman',
      { appName: 'HomeRow', retentionMonths: 24, showLiveSpeed: true },
    ]);
  }
  const adminEmail = process.env.BOOTSTRAP_ADMIN_EMAIL?.toLowerCase();
  if (adminEmail) {
    await q(`INSERT INTO users(school_id, email, display_name, role) VALUES ($1,$2,$3,'admin') ON CONFLICT (school_id, email) DO NOTHING`,
      [school!.id, adminEmail, process.env.BOOTSTRAP_ADMIN_NAME ?? 'Administrator']);
  }
  return school!.id;
}

/** Demo data for development/testing only. Emails use the reserved .demo domain. */
export async function seedDemo(schoolId: string) {
  if (config.isProd && !config.demoMode) throw new Error('Refusing to create demo accounts in production (set DEMO_MODE=true only for a trial site).');
  const pw = await hashPassword('practice123');
  const mk = async (email: string, name: string, role: string, grade: number | null) => {
    const r = await one<{ id: string }>(
      `INSERT INTO users(school_id, email, display_name, role, grade, password_hash, is_demo) VALUES ($1,$2,$3,$4,$5,$6,true)
       ON CONFLICT (school_id, email) DO UPDATE SET display_name=EXCLUDED.display_name RETURNING id`, [schoolId, email, name, role, grade, pw]);
    return r!.id;
  };
  const admin = await mk('admin@homerow.demo', 'Demo Admin', 'admin', null);
  const t1 = await mk('teacher@homerow.demo', 'Ms Demo Teacher', 'teacher', null);
  const t2 = await mk('teacher2@homerow.demo', 'Mr Other Teacher', 'teacher', null);
  const mkClass = async (name: string, grade: number) => {
    const ex = await one<{ id: string }>('SELECT id FROM classes WHERE school_id=$1 AND name=$2', [schoolId, name]);
    if (ex) return ex.id;
    return (await one<{ id: string }>('INSERT INTO classes(school_id, name, grade, academic_year) VALUES ($1,$2,$3,$4) RETURNING id', [schoolId, name, grade, '2026-2027']))!.id;
  };
  const c7 = await mkClass('Demo 7A', 7);
  const c8 = await mkClass('Demo 8B', 8);
  await q('INSERT INTO class_teachers VALUES ($1,$2) ON CONFLICT DO NOTHING', [c7, t1]);
  await q('INSERT INTO class_teachers VALUES ($1,$2) ON CONFLICT DO NOTHING', [c8, t2]);
  const students7 = ['Student One', 'Student Two', 'Student Three', 'Student Four'];
  for (let i = 0; i < students7.length; i++) {
    const s = await mk(`student${i + 1}@homerow.demo`, `${students7[i]} (demo)`, 'student', 7);
    await q('INSERT INTO enrolments(class_id, student_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [c7, s]);
  }
  // A brand-new student with no practice history, to experience the locks from the start
  const fresh = await mk('newstudent@homerow.demo', 'New Student (no history, demo)', 'student', 7);
  await q('INSERT INTO enrolments(class_id, student_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [c7, fresh]);
  for (let i = 0; i < 2; i++) {
    const s = await mk(`student8_${i + 1}@homerow.demo`, `Grade 8 Student ${i + 1} (demo)`, 'student', 8);
    await q('INSERT INTO enrolments(class_id, student_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [c8, s]);
  }
  void admin; void randomUUID;
  return { c7, c8 };
}

export async function ensureDemoSchool() {
  let demo = await one<{ id: string }>('SELECT id FROM schools WHERE is_demo=true LIMIT 1');
  if (!demo) demo = await one('INSERT INTO schools(name, timezone, settings, is_demo) VALUES ($1,$2,$3,true) RETURNING id', ['HomeRow Demo School', 'Asia/Amman', { appName: 'HomeRow', retentionMonths: 24, showLiveSpeed: true }]);
  return demo!.id;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  (async () => {
    await migrate();
    await seedContent();
    const schoolId = await seedSchool();
    if (process.argv.includes('--demo')) {
      // Demo accounts live in their own clearly-labelled demo school
      let demo = await one<{ id: string }>('SELECT id FROM schools WHERE is_demo=true LIMIT 1');
      if (!demo) demo = await one('INSERT INTO schools(name, timezone, settings, is_demo) VALUES ($1,$2,$3,true) RETURNING id', ['HomeRow Demo School', 'Asia/Amman', { appName: 'HomeRow', retentionMonths: 24, showLiveSpeed: true }]);
      await seedDemo(demo!.id);
      console.log('demo accounts ready (password: practice123) — development only');
    }
    void schoolId;
    await pool.end();
  })().catch((e) => { console.error(e); process.exit(1); });
}
