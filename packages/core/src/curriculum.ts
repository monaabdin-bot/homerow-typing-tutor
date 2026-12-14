/**
 * Course structure, character-set progression and authored (non-foundation) content.
 * The 13 foundation lessons are imported from content/english_foundation_curriculum.json
 * (authoritative seed). Everything below is newly authored for Classes 14–16 and the
 * independent pathways, and is validated by the test suite against its permitted set.
 */
import { charsForKeyToken, UPPERCASE } from './charset.js';

export type Pathway = 'foundation' | 'class14' | 'class15' | 'class16' | 'maths' | 'fluency' | 'supplementary' | 'custom';
export type ActivityKind = 'lesson' | 'practice1' | 'practice2' | 'drill' | 'assessment' | 'response' | 'custom';
export type RuleCode = 'foundation' | 'fluency' | 'intro' | 'assessment' | 'response';
export type Guidance = 'full' | 'optional' | 'hidden-default' | 'hidden';

export interface ActivityDef {
  code: string;
  kind: ActivityKind;
  title: string;
  text: string;
  rule: RuleCode;
  guidance: Guidance;
  timedSeconds?: number;
  form?: string; // assessment form label (A/B)
  prompt?: string; // original-response question
}

export interface UnitDef {
  code: string;
  pathway: Pathway;
  title: string;
  focus: string;
  newKeys: string[]; // key tokens as in the curriculum JSON
  classNumber?: number;
  activities: ActivityDef[];
  /** Explicit permitted set override (otherwise cumulative introduced set) */
  permitted?: string;
}

export const FOUNDATION_META: Record<string, { title: string; focus: string; classNumber: number }> = {
  L01: { title: 'Home position: F J D K', focus: 'Home position, index and middle fingers, locate the F/J bumps, thumb on Space', classNumber: 1 },
  L02: { title: 'Home row: S L A ;', focus: 'Ring and little fingers', classNumber: 2 },
  L03: { title: 'Home row: G H', focus: 'Inward index finger movement', classNumber: 3 },
  L04: { title: 'Top row: R U T Y', focus: 'Upper row, index fingers', classNumber: 4 },
  L05: { title: 'Top row: E I', focus: 'Upper row, middle fingers', classNumber: 5 },
  L06: { title: 'Top row: W O', focus: 'Upper row, ring fingers', classNumber: 6 },
  L07: { title: 'Top row: Q P', focus: 'Upper row, little fingers', classNumber: 7 },
  L08: { title: 'Bottom row: V M B N', focus: 'Lower row, index fingers', classNumber: 8 },
  L09: { title: 'Bottom row: C X', focus: 'Lower row, middle and ring fingers', classNumber: 9 },
  L10: { title: 'Bottom row: Z', focus: 'Lower row little finger and alphabet consolidation', classNumber: 10 },
  L11: { title: 'Capitals: Left and Right Shift', focus: 'Capital letters with the opposite-hand Shift', classNumber: 11 },
  L12: { title: 'Comma and full stop', focus: 'Sentence punctuation', classNumber: 12 },
  L13: { title: 'Enter', focus: 'Line breaks and paragraphs', classNumber: 13 },
};

export const ACTIVITY_KIND_LABEL: Record<ActivityKind, string> = {
  lesson: 'Lesson', practice1: 'Practice 1', practice2: 'Practice 2', drill: 'Drill', assessment: 'Assessment', response: 'Writing', custom: 'Custom',
};

export const LOWER = 'abcdefghijklmnopqrstuvwxyz';
/** Full set after the 13 foundation lessons. */
export const FOUNDATION_SET = LOWER + UPPERCASE + ' ,.;\n';
export const DIGITS = '0123456789';
export const MATH_SYMBOLS = '+-*/=%()';

/** Compute cumulative permitted sets for an ordered list of units. */
export function cumulativeSets(units: { code: string; newKeys: string[]; permitted?: string }[]): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  const acc = new Set<string>();
  for (const u of units) {
    for (const k of u.newKeys) for (const c of charsForKeyToken(k)) acc.add(c);
    out.set(u.code, u.permitted ? new Set([...u.permitted]) : new Set(acc));
  }
  return out;
}

// ---------------------------------------------------------------------------
// Class 14 — Fluency and independent assessment (no new characters)
// ---------------------------------------------------------------------------
const C14_SET = FOUNDATION_SET; // letters, space, comma, full stop, Enter, semicolon

export const ASSESSMENT_FORM_A = `Every morning the school gates open at a quarter past seven. Students walk across the yard, greet their friends and find their classrooms. Some carry heavy bags full of books, while others bring only a laptop and a small lunch box. The day begins with a short assembly, and then the first lesson starts.
In science, the class is studying the water cycle. The teacher explains how the sun warms the oceans, how water rises as vapour and how clouds form high above the land. Later, the clouds become heavy and rain falls on the hills, filling rivers that flow back to the sea. Students draw a diagram and label each stage carefully.
During the break, the library is quiet and calm. A group of friends reads about famous explorers who crossed deserts and frozen seas. One student finds a book about the history of flight and shares it with the others. They decide to make a short presentation for their class next week.
After lunch, the mathematics lesson focuses on patterns. The class looks at shapes that repeat on tiles, fabrics and buildings. Each student designs a pattern of their own and explains the rule behind it. The teacher reminds them that a clear explanation is just as important as a correct answer.
At the end of the day, students pack their bags and say goodbye. Some walk home with their families, some take the bus and others stay for clubs. Tomorrow will bring new questions, new ideas and new chances to learn something useful.
Learning is a journey that never truly ends. Each small step, taken with patience and care, adds up over weeks and months. Good habits, practised every day, become part of who we are.`;

export const ASSESSMENT_FORM_B = `The city market opens early on Saturday, long before the streets become busy. Farmers arrive with boxes of fresh fruit, crisp vegetables and fragrant herbs. Bakers place warm bread on wooden shelves, and the smell fills the air. Families walk slowly between the stalls, comparing prices and choosing what they need for the week.
In one corner, a young woman sells handmade notebooks. Each cover is decorated with patterns inspired by old mosaics. She explains that every design takes several hours to finish. Visitors stop to admire her work, and a few buy notebooks as gifts for friends who enjoy writing.
Near the fountain, a group of students runs a small stall for a school project. They are collecting ideas about how to reduce waste in their neighbourhood. They ask shoppers to bring reusable bags, to buy only what they need and to recycle glass, paper and metal. Many people stop to listen, and some promise to change one habit this month.
By midday the sun is high and the market is crowded. Sellers call out their best offers, children carry bright balloons and musicians play a gentle tune. An elderly man sits on a bench and watches the busy scene, remembering how the market looked when he was a boy.
Later in the afternoon, the stalls begin to close. Boxes are folded, tables are cleaned and the square slowly becomes quiet again. The students count the ideas they collected and plan how to present them to their class.
Small actions, repeated by many people, can make a real difference. When a community works together, simple ideas grow into lasting change. Patience, cooperation and care help every neighbourhood become a better place to live.`;

export const CLASS14: UnitDef = {
  code: 'C14', pathway: 'class14', title: 'Class 14: Fluency and independent assessment', classNumber: 14,
  focus: 'Everyday and academic vocabulary, complete sentences and an independent assessment',
  newKeys: [], permitted: C14_SET,
  activities: [
    { code: 'C14-V1', kind: 'drill', rule: 'fluency', guidance: 'optional', title: 'Everyday vocabulary',
      text: 'family friend morning quiet garden window kitchen weekend holiday jacket market bicycle juice zebra quick puzzle yellow orange breakfast village mountain' },
    { code: 'C14-V2', kind: 'drill', rule: 'fluency', guidance: 'optional', title: 'Academic vocabulary',
      text: 'paragraph evidence analyse hypothesis equation variable fraction triangle energy molecule climate culture society economy prototype design justify evaluate quiz' },
    { code: 'C14-S1', kind: 'drill', rule: 'fluency', guidance: 'hidden-default', title: 'Complete sentences',
      text: 'We read the question carefully before we answer. Scientists test ideas with fair experiments.\nA clear paragraph has one main idea, supporting evidence and a short conclusion.\nGood typing lets us focus on our thinking; it saves time in every subject.' },
    { code: 'C14-A', kind: 'assessment', rule: 'assessment', guidance: 'hidden', title: 'Independent typing assessment (Form A)', timedSeconds: 300, form: 'A', text: ASSESSMENT_FORM_A },
    { code: 'C14-B', kind: 'assessment', rule: 'assessment', guidance: 'hidden', title: 'Independent typing assessment (Form B)', timedSeconds: 300, form: 'B', text: ASSESSMENT_FORM_B },
  ],
};

// ---------------------------------------------------------------------------
// Class 15 — Examination readiness
// ---------------------------------------------------------------------------
export const CLASS15_PARAGRAPHS = `Technology has changed the way students learn in many parts of the world. In the past, most learning took place in classrooms, with printed books and handwritten notes. Today, students can search for information online, watch short explanations, take part in virtual experiments and share their work with classmates in seconds.
However, access to information is not the same as understanding. Students still need to read carefully, compare sources and decide which evidence is reliable. A strong learner asks questions, checks facts and explains ideas in their own words. Teachers guide this process by setting clear goals and giving useful feedback.
Digital tools can also help students organise their thinking. A simple document can hold a plan, a draft and a final answer. Comments from a teacher or a classmate can point out what is clear and what needs more work. When students review their writing, they often notice mistakes that were easy to miss the first time.
In examinations, the ability to type accurately and steadily is a real advantage. When fingers move automatically, the mind is free to focus on the question, recall knowledge, organise ideas and manage time. A student who searches for every key loses minutes that could be spent improving an answer.
Building this skill takes patience. Short, regular practice is more effective than one long session. Correct posture, eyes on the screen and the right finger for each key are the foundations of fluent typing. With steady effort, typing becomes effortless, and students can give their full attention to learning.`;

export const ORIGINAL_PROMPT = 'Explain how technology can improve the learning experience of students. Support your answer with relevant examples.';

export const CLASS15: UnitDef = {
  code: 'C15', pathway: 'class15', title: 'Class 15: Examination readiness', classNumber: 15,
  focus: 'Academic paragraph transcription, an original-response simulation and your proficiency report',
  newKeys: [], permitted: C14_SET,
  activities: [
    { code: 'C15-P', kind: 'assessment', rule: 'assessment', guidance: 'hidden', title: 'Academic paragraph transcription', timedSeconds: 360, form: 'P', text: CLASS15_PARAGRAPHS },
    { code: 'C15-R', kind: 'response', rule: 'response', guidance: 'hidden', title: 'Original response: examination simulation', timedSeconds: 600, text: '', prompt: ORIGINAL_PROMPT },
  ],
};

// ---------------------------------------------------------------------------
// Class 16 — Introduction to numbers and mathematical symbols
// ---------------------------------------------------------------------------
const NUM_SET = FOUNDATION_SET + DIGITS + MATH_SYMBOLS;

export const CLASS16: UnitDef = {
  code: 'C16', pathway: 'class16', title: 'Class 16: Numbers and mathematics (introduction)', classNumber: 16,
  focus: 'Number row finger positions, numbers, symbols with Shift and copying expressions. An introduction, not mastery.',
  newKeys: [], permitted: NUM_SET,
  activities: [
    { code: 'C16-1', kind: 'drill', rule: 'intro', guidance: 'full', title: 'Number row and finger positions',
      text: '4 5 6 7 4 5 6 7 3 8 3 8 2 9 2 9 1 0 1 0 45 67 38 29 10 4567 3829 10 1234567890 0987654321 46 57 39 28' },
    { code: 'C16-2', kind: 'drill', rule: 'intro', guidance: 'full', title: 'Guided numbers',
      text: '12 25 36 47 58 69 70 81 92 30 144 256 365 400 512 1000 75 18 63 9 27 50 88 105 240 2.5 7.5 12.5 0.25' },
    { code: 'C16-3', kind: 'drill', rule: 'intro', guidance: 'full', title: 'Symbols and Shift',
      text: '+ - * / = % ( ) + + - - = = * * / / % % ( ) (1) (2 + 3) 5 - 1 4 * 2 8 / 4 = 2 50% 25% (6 + 4) = 10' },
    { code: 'C16-4', kind: 'drill', rule: 'intro', guidance: 'full', title: 'Copying expressions',
      text: '25 + 17 = 42\n64 - 23 = 41\n8 * 7 = 56\n144 / 12 = 12\n(15 + 5) * 2 = 40\n12.5 + 7.5 = 20\n25% of 200 = 50' },
  ],
};

// ---------------------------------------------------------------------------
// Numbers and Mathematics pathway M1–M5 (independent, number-row touch typing)
// ---------------------------------------------------------------------------
export const MATHS_UNITS: UnitDef[] = [
  { code: 'M1', pathway: 'maths', title: 'M1: Numbers 4 5 6 7', focus: 'Index fingers reach up to the number row', newKeys: ['4', '5', '6', '7'], activities: [
    { code: 'M1-L', kind: 'lesson', rule: 'foundation', guidance: 'full', title: 'Lesson', text: '4 5 6 7 4 5 6 7 44 55 66 77 45 54 67 76 47 74 56 65 456 567 674 745 4567 7654 4 5 6 7 46 57 64 75 44' },
    { code: 'M1-P1', kind: 'practice1', rule: 'foundation', guidance: 'full', title: 'Practice 1', text: '45 67 54 76 446 557 664 775 4 apples 5 pears 6 desks 7 chairs 47 56 65 74 room 46 page 57 bus 64' },
    { code: 'M1-P2', kind: 'practice2', rule: 'foundation', guidance: 'full', title: 'Practice 2', text: 'We have 45 pupils, 6 teachers and 7 classes. Page 56 has 4 tasks. Room 74 is on level 5. Add 46 and 57.' },
  ] },
  { code: 'M2', pathway: 'maths', title: 'M2: Numbers 3 and 8', focus: 'Middle fingers reach up to the number row', newKeys: ['3', '8'], activities: [
    { code: 'M2-L', kind: 'lesson', rule: 'foundation', guidance: 'full', title: 'Lesson', text: '3 8 3 8 33 88 38 83 3 8 343 838 383 848 3 8 35 83 38 63 78 834 438 3456 8765 3 8 38 83 33 88 3 8 38' },
    { code: 'M2-P1', kind: 'practice1', rule: 'foundation', guidance: 'full', title: 'Practice 1', text: '38 83 334 887 36 85 73 48 page 38 room 83 bus 37 grade 8 3 groups 8 tables 38 kites 63 seats 483 38' },
    { code: 'M2-P2', kind: 'practice2', rule: 'foundation', guidance: 'full', title: 'Practice 2', text: 'There are 38 pupils in grade 8. We need 3 boxes, 6 pens and 47 cards. Page 83 has 5 tasks and 4 notes.' },
  ] },
  { code: 'M3', pathway: 'maths', title: 'M3: Numbers 2 and 9', focus: 'Ring fingers reach up to the number row', newKeys: ['2', '9'], activities: [
    { code: 'M3-L', kind: 'lesson', rule: 'foundation', guidance: 'full', title: 'Lesson', text: '2 9 2 9 22 99 29 92 2 9 232 989 292 929 24 92 29 72 98 29 2 9 2345 6789 9876 5432 2 9 29 92 22 99 29' },
    { code: 'M3-P1', kind: 'practice1', rule: 'foundation', guidance: 'full', title: 'Practice 1', text: '29 92 229 992 27 94 52 89 page 29 room 92 bus 26 grade 9 2 groups 9 tables 29 kites 92 seats 2349 92' },
    { code: 'M3-P2', kind: 'practice2', rule: 'foundation', guidance: 'full', title: 'Practice 2', text: 'Grade 9 has 29 pupils and 2 teachers. The bus leaves at 8 and returns at 3. We read 92 pages in 9 days.' },
  ] },
  { code: 'M4', pathway: 'maths', title: 'M4: Numbers 1 and 0', focus: 'Little fingers reach up to the number row', newKeys: ['1', '0'], activities: [
    { code: 'M4-L', kind: 'lesson', rule: 'foundation', guidance: 'full', title: 'Lesson', text: '1 0 1 0 11 00 10 01 1 0 121 909 101 010 10 20 30 40 50 60 70 80 90 100 1 0 1234567890 10 01 11 00 10' },
    { code: 'M4-P1', kind: 'practice1', rule: 'foundation', guidance: 'full', title: 'Practice 1', text: '10 01 110 100 1000 21 30 41 50 page 10 room 101 bus 11 grade 10 1 group 100 seats 2010 1987 3105 10' },
    { code: 'M4-P2', kind: 'practice2', rule: 'foundation', guidance: 'full', title: 'Practice 2', text: 'A year has 12 months and 365 days. The school has 1080 pupils in 40 classes. We scored 10 out of 10.' },
  ] },
  { code: 'M5', pathway: 'maths', title: 'M5: Maths symbols', focus: 'Symbols in small groups: = + then - * then / % then ( ). Shift with the opposite hand.', newKeys: ['+', '-', '*', '/', '=', '%', '(', ')'], activities: [
    { code: 'M5-L', kind: 'lesson', rule: 'foundation', guidance: 'full', title: 'Lesson', text: '= = + + = + 2 + 2 = 4 - - 9 - 4 = 5 * * 3 * 4 = 12 / / 8 / 2 = 4 % % 50% 25% ( ) (2 + 3) (4 * 5) (9 - 1)' },
    { code: 'M5-P1', kind: 'practice1', rule: 'foundation', guidance: 'full', title: 'Practice 1', text: '12 + 8 = 20\n45 - 15 = 30\n6 * 7 = 42\n81 / 9 = 9\n10% of 50 = 5\n(3 + 4) * 2 = 14\n100 - 1 = 99\n7 + 3 = 10' },
    { code: 'M5-P2', kind: 'practice2', rule: 'foundation', guidance: 'full', title: 'Practice 2', text: '36 / 4 = 9\n(7 + 8) * 3 = 45\n90 - 45.5 = 44.5\n20% of 80 = 16\n3 * (12 - 4) = 24\n100 / 8 = 12.5' },
  ] },
];

// ---------------------------------------------------------------------------
// Advance My Typing — F1..F5 (not locked; optional milestones 15/20/25/30/40/50)
// ---------------------------------------------------------------------------
export const FLUENCY_UNITS: UnitDef[] = [
  { code: 'F1', pathway: 'fluency', title: 'F1: Everyday vocabulary', focus: 'Common words with steady rhythm', newKeys: [], permitted: FOUNDATION_SET, activities: [
    { code: 'F1-1', kind: 'drill', rule: 'fluency', guidance: 'optional', title: 'Home and family', text: 'home family mother father sister brother uncle aunt cousin table chair kitchen garden window door stairs sofa lamp' },
    { code: 'F1-2', kind: 'drill', rule: 'fluency', guidance: 'optional', title: 'Food and markets', text: 'bread cheese olive lemon apple orange banana yoghurt rice soup salad juice market basket price fresh quick dozen' },
    { code: 'F1-3', kind: 'drill', rule: 'fluency', guidance: 'optional', title: 'Weather and nature', text: 'sunny cloudy windy rain snow storm breeze desert valley river forest flower butterfly eagle zebra jungle quiet sky' },
  ] },
  { code: 'F2', pathway: 'fluency', title: 'F2: Academic vocabulary', focus: 'Subject words from across the curriculum', newKeys: [], permitted: FOUNDATION_SET, activities: [
    { code: 'F2-1', kind: 'drill', rule: 'fluency', guidance: 'optional', title: 'Sciences', text: 'atom molecule cell organism energy force gravity friction velocity experiment hypothesis variable evidence conclusion' },
    { code: 'F2-2', kind: 'drill', rule: 'fluency', guidance: 'optional', title: 'Mathematics', text: 'fraction decimal percentage equation expression variable triangle polygon perimeter volume probability average graph' },
    { code: 'F2-3', kind: 'drill', rule: 'fluency', guidance: 'optional', title: 'Individuals, societies and design', text: 'citizen society economy culture migration climate resource prototype design criteria specification evaluate justify' },
  ] },
  { code: 'F3', pathway: 'fluency', title: 'F3: Sentence fluency', focus: 'Capitals, commas and full stops in flowing sentences', newKeys: [], permitted: FOUNDATION_SET, activities: [
    { code: 'F3-1', kind: 'drill', rule: 'fluency', guidance: 'hidden-default', title: 'Sentences 1', text: 'Plants need light, water and air to grow. Bees carry pollen from one flower to the next. Rivers shape the land over many years.' },
    { code: 'F3-2', kind: 'drill', rule: 'fluency', guidance: 'hidden-default', title: 'Sentences 2', text: 'A good design solves a real problem. Engineers test each prototype, record the results and improve the next version.' },
    { code: 'F3-3', kind: 'drill', rule: 'fluency', guidance: 'hidden-default', title: 'Sentences 3', text: 'Read the question twice. Plan your answer, write clearly and check your work. Quiet focus helps you think; rushing leads to mistakes.' },
  ] },
  { code: 'F4', pathway: 'fluency', title: 'F4: Paragraph typing', focus: 'Longer passages and sustained concentration', newKeys: [], permitted: FOUNDATION_SET, activities: [
    { code: 'F4-1', kind: 'drill', rule: 'fluency', guidance: 'hidden-default', title: 'Paragraph: the library',
      text: 'The school library is a calm place to read, research and think. Shelves hold novels, atlases, science books and biographies of people who changed the world. Students sit at long tables, take notes and quietly discuss their projects.\nThe librarian helps them find reliable sources and reminds them to record where each idea comes from. A good researcher is patient, curious and careful.' },
    { code: 'F4-2', kind: 'drill', rule: 'fluency', guidance: 'hidden-default', title: 'Paragraph: a design project',
      text: 'In digital design, students follow a clear process. First they investigate a problem and ask who will use their product. Next they develop ideas, sketch possible solutions and choose the strongest one.\nThen they create a prototype, test it with real users and collect feedback. Finally they evaluate the result against their criteria and explain how the design could be improved in the future.' },
  ] },
  { code: 'F5', pathway: 'fluency', title: 'F5: Examination readiness', focus: 'Timed transcription and original-response practice', newKeys: [], permitted: FOUNDATION_SET, activities: [
    { code: 'F5-1', kind: 'drill', rule: 'fluency', guidance: 'hidden', title: 'Timed transcription practice (3 minutes)', timedSeconds: 180, text: ASSESSMENT_FORM_B },
    { code: 'F5-2', kind: 'response', rule: 'response', guidance: 'hidden', title: 'Original response practice', timedSeconds: 600, text: '',
      prompt: 'Describe a skill you have improved through regular practice. Explain what helped you improve and what advice you would give to another student.' },
  ] },
];

// ---------------------------------------------------------------------------
// Optional supplementary punctuation (taught before any assessed use)
// ---------------------------------------------------------------------------
export const SUPPLEMENTARY_UNITS: UnitDef[] = [
  { code: 'S1', pathway: 'supplementary', title: 'S1: Apostrophe and question mark', focus: "Right little finger: ' and Shift + / for ?", newKeys: ["'", '?'], activities: [
    { code: 'S1-L', kind: 'lesson', rule: 'fluency', guidance: 'full', title: 'Lesson', text: "' ' ? ? ;' '; ?? '' it's we're can't don't I'm you're Who? What? Why? Where? How? it's ok? ' ?" },
    { code: 'S1-P1', kind: 'practice1', rule: 'fluency', guidance: 'full', title: 'Practice 1', text: "Where's the library? It's next to the hall. Can't we start now? We're ready. Isn't it late? I'm not sure." },
    { code: 'S1-P2', kind: 'practice2', rule: 'fluency', guidance: 'optional', title: 'Practice 2', text: "What is the main idea of the text? The writer's view is clear. Why does it matter? It's about our future." },
  ] },
  { code: 'S2', pathway: 'supplementary', title: 'S2: Exclamation mark, colon and hyphen', focus: 'Shift + 1 for !, Shift + ; for :, right little finger for -', newKeys: ['!', ':', '-'], activities: [
    { code: 'S2-L', kind: 'lesson', rule: 'fluency', guidance: 'full', title: 'Lesson', text: '! ! : : - - !! :: -- well-known self-check up-to-date Note: Warning! Great job! Steps: plan, draft, check.' },
    { code: 'S2-P1', kind: 'practice1', rule: 'fluency', guidance: 'full', title: 'Practice 1', text: 'You will need: a pencil, a ruler and a well-organised plan. What a day! Our year-long project is finished!' },
    { code: 'S2-P2', kind: 'practice2', rule: 'fluency', guidance: 'optional', title: 'Practice 2', text: 'Remember: read the task first. Check the time-limit. Use a step-by-step plan. Well done: you made it!' },
  ] },
  { code: 'S3', pathway: 'supplementary', title: 'S3: Quotation marks', focus: 'Shift + \' for " with the left Shift', newKeys: ['"'], activities: [
    { code: 'S3-L', kind: 'lesson', rule: 'fluency', guidance: 'full', title: 'Lesson', text: '" " "" "a" "the" "quote" "yes" "no" "hello" "ready" "steady" "Go!" "Why?" "a" "b" "c" "" " "' },
    { code: 'S3-P1', kind: 'practice1', rule: 'fluency', guidance: 'full', title: 'Practice 1', text: 'She said, "Practice makes progress." He asked, "Can we start?" The sign read "Quiet please" in large letters.' },
    { code: 'S3-P2', kind: 'practice2', rule: 'fluency', guidance: 'optional', title: 'Practice 2', text: 'The poem is called "The River". Our teacher said, "Check your work." I replied, "I will!" and smiled.' },
  ] },
];

/** Permitted sets for authored units that build on the foundation (maths & supplementary are cumulative). */
export function authoredUnitSets(): Map<string, Set<string>> {
  const m = new Map<string, Set<string>>();
  for (const u of [CLASS14, CLASS15, CLASS16, ...FLUENCY_UNITS]) m.set(u.code, new Set([...(u.permitted ?? FOUNDATION_SET)]));
  const maths = cumulativeSets([{ code: '_base', newKeys: [], permitted: undefined }, ...MATHS_UNITS].map((u) => ({ ...u, newKeys: u.newKeys })));
  for (const u of MATHS_UNITS) m.set(u.code, new Set([...FOUNDATION_SET, ...maths.get(u.code)!, '.']));
  const supp = cumulativeSets(SUPPLEMENTARY_UNITS);
  for (const u of SUPPLEMENTARY_UNITS) m.set(u.code, new Set([...FOUNDATION_SET, ...supp.get(u.code)!]));
  return m;
}

export const AUTHORED_UNITS: UnitDef[] = [CLASS14, CLASS15, CLASS16, ...MATHS_UNITS, ...FLUENCY_UNITS, ...SUPPLEMENTARY_UNITS];
