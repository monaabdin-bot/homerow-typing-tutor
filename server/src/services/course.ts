/** Course structure (units, activities, current published texts) with a small cache. */
import { LAYOUTS, type KeyboardLayout, type MasteryRule } from '@homerow/core';
import { q, one } from '../db/pool.js';

export interface ActivityRow {
  id: string; code: string; kind: string; title: string; sort_order: number; rule_code: string; guidance: string;
  timed_seconds: number | null; form: string | null; prompt: string | null; published: boolean; permitted: string | null;
  is_generated: boolean;
  unit_id: string; unit_code: string; pathway: string; unit_title: string; unit_focus: string; class_number: number | null;
  unit_order: number; unit_permitted: string | null; new_keys: string[];
  text_id: string | null; text: string | null; text_version: number | null;
}

export interface Course {
  id: string; code: string; layout: KeyboardLayout; direction: string;
  activities: ActivityRow[]; // published, non-custom, ordered
  byId: Map<string, ActivityRow>;
  units: { id: string; code: string; pathway: string; title: string; focus: string; class_number: number | null; new_keys: string[]; permitted: string | null; sort_order: number; activities: ActivityRow[] }[];
  rules: Map<string, { id: string; params: MasteryRule & Record<string, unknown> }>;
}

let cache: Course | null = null;
let cacheAt = 0;

export function invalidateCourse() { cache = null; }

const ACT_SQL = `
  SELECT a.id, a.code, a.kind, a.title, a.sort_order, a.rule_code, a.guidance, a.timed_seconds, a.form, a.prompt, a.published,
         a.permitted, a.is_generated,
         u.id AS unit_id, u.code AS unit_code, u.pathway, u.title AS unit_title, u.focus AS unit_focus, u.class_number,
         u.sort_order AS unit_order, u.permitted AS unit_permitted, u.new_keys,
         t.id AS text_id, t.text, t.version AS text_version
    FROM activities a
    JOIN units u ON u.id = a.unit_id
    LEFT JOIN LATERAL (SELECT id, text, version FROM activity_texts WHERE activity_id=a.id AND status='published' ORDER BY version DESC LIMIT 1) t ON true`;

export async function getCourse(code = 'en'): Promise<Course> {
  if (cache && Date.now() - cacheAt < 60_000) return cache;
  const c = await one<any>('SELECT id, code, layout_id, direction FROM courses WHERE code=$1', [code]);
  if (!c) throw new Error('Course not seeded. Run npm run db:seed');
  const acts = await q<ActivityRow>(`${ACT_SQL} WHERE u.course_id=$1 AND u.pathway <> 'custom' ORDER BY u.sort_order, a.sort_order`, [c.id]);
  const unitsRaw = await q<any>(`SELECT id, code, pathway, title, focus, class_number, new_keys, permitted, sort_order FROM units WHERE course_id=$1 AND pathway <> 'custom' ORDER BY sort_order`, [c.id]);
  const rulesRaw = await q<any>(`SELECT DISTINCT ON (code) id, code, params FROM mastery_rules ORDER BY code, version DESC`);
  const published = acts.filter((a) => a.published && a.text_id != null || (a.published && a.kind === 'response'));
  cache = {
    id: c.id, code: c.code, layout: LAYOUTS[c.layout_id], direction: c.direction,
    activities: published,
    byId: new Map(acts.map((a) => [a.id, a])),
    units: unitsRaw.map((u) => ({ ...u, activities: published.filter((a) => a.unit_id === u.id) })),
    rules: new Map(rulesRaw.map((r) => [r.code, { id: r.id, params: r.params }])),
  };
  cacheAt = Date.now();
  return cache;
}

/** Load any activity (including custom/generated ones, which are not cached). */
export async function getActivity(id: string): Promise<ActivityRow | null> {
  const course = await getCourse();
  const cached = course.byId.get(id);
  if (cached) return cached;
  return one<ActivityRow>(`${ACT_SQL} WHERE a.id=$1`, [id]);
}

export function permittedSet(a: ActivityRow): Set<string> {
  return new Set([...(a.permitted ?? a.unit_permitted ?? '')]);
}
