/**
 * Pre-Tender Dashboard demo data (development only) — bhaveshTask.md Task 3.
 *
 *   npm run db:seed-pre-tender-demo             add the demo projects (skips if present)
 *   npm run db:seed-pre-tender-demo -- --reset  remove them, then add them again
 *   npm run db:seed-pre-tender-demo -- --remove remove them only
 *
 * Adds 8 projects at each of the six Pre-Tender stages (48) covering every
 * status each stage can show, plus 3 projects already transferred to the
 * Tender Dashboard (NIT Published) so its read-only Pre-Tender History tab
 * has examples. Nothing existing is read for writing, changed or deleted.
 *
 * Demo records are unmistakable:
 *   - every project name ends in "(Demo)";
 *   - the project brief starts with "DEMO RECORD";
 *   - every history entry is by a "(demo)" user and the workflow row is
 *     created by "demo-seed", which is how --reset / --remove find them;
 *   - audit entries are written as user "demo-seed".
 *
 * Each project's timeline is consistent: stages follow one another, field
 * dates fall inside the stage they belong to, "days in stage" and delays
 * are realistic, and every forward move passes the same gate the API uses
 * (checked here with missingForStage before it is recorded).
 */
import { eq, inArray, sql } from 'drizzle-orm';
import { db, pool } from './client.js';
import { assertDemoSeedingAllowed } from './seedGuard.js';
import {
  auditLog,
  district,
  division,
  preTenderDocument,
  preTenderStageHistory,
  preTenderWorkflow,
  project,
  scheme,
  sector,
} from './schema.js';
import type { AuditActor } from '../lib/audit.js';
import { deleteDocumentFile, saveDocument, sha256Hex } from '../lib/documentStorage.js';
import {
  PRE_TENDER_STAGES,
  TENDER_ENTRY_SUB_STAGE,
  missingForStage,
  type PreTenderFieldKey,
  type PreTenderStageKey,
} from '../lib/preTenderStages.js';
import { createProjectSchema } from '../lib/projectFields.js';
import { insertProjectRow } from '../services/projectsService.js';

const SEED_LABEL = 'demo-seed';
const SEED_ACTOR: AuditActor = { userId: null, username: SEED_LABEL, role: 'MD' };
const DEMO_SUFFIX = ' (Demo)';

/* ------------------------------------------------------------------ */
/* Deterministic randomness — the same data set on every run           */
/* ------------------------------------------------------------------ */

let rngState = 20261202;
const rnd = (): number => {
  rngState = (rngState * 1103515245 + 12345) % 2147483648;
  return rngState / 2147483648;
};
const between = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1));
const pick = <T,>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)]!;
const round2 = (n: number): number => Math.round(n * 100) / 100;

/* ------------------------------------------------------------------ */
/* Reference projects (realistic Bihar urban-infrastructure works)     */
/* ------------------------------------------------------------------ */

const UDHD = 'Urban Development & Housing Department, Govt. of Bihar';
const NMCG = 'National Mission for Clean Ganga (NMCG)';
const PMC = 'Patna Municipal Corporation';

interface Ref {
  name: string;
  division: string;
  district: string;
  sector: 'Sewerage' | 'SWD' | 'Water Supply' | 'Crematorium' | 'Others';
  schemes: string[];
  dept: string;
  cost: [number, number];
}

const REFS: Ref[] = [
  { name: 'Darbhanga Sewerage Network Phase-II', division: 'Darbhanga', district: 'Darbhanga', sector: 'Sewerage', schemes: ['AMRUT 2.0'], dept: UDHD, cost: [120, 180] },
  { name: 'Gaya Storm Water Drainage Zone-3', division: 'Gaya', district: 'Gaya', sector: 'SWD', schemes: ['STATE FUNDED'], dept: UDHD, cost: [45, 80] },
  { name: 'Purnea Water Supply Augmentation', division: 'Purnea', district: 'Purnia', sector: 'Water Supply', schemes: ['AMRUT 2.0'], dept: UDHD, cost: [60, 95] },
  { name: 'Bhagalpur Electric Crematorium, Barari Ghat', division: 'Bhagalpur', district: 'Bhagalpur', sector: 'Crematorium', schemes: ['SAAT NISHCHAY'], dept: UDHD, cost: [6, 11] },
  { name: 'Muzaffarpur STP 25 MLD, Akhara Ghat', division: 'Muzaffarpur', district: 'Muzaffarpur', sector: 'Sewerage', schemes: ['Namami Gange'], dept: NMCG, cost: [140, 190] },
  { name: 'Patna Interception & Diversion, Digha', division: 'Patna West', district: 'Patna', sector: 'Sewerage', schemes: ['Namami Gange'], dept: NMCG, cost: [200, 260] },
  { name: 'Begusarai Riverfront Development, Simaria Ghat', division: 'Begusarai', district: 'Begusarai', sector: 'Others', schemes: ['Namami Gange', 'Pragati Yatra'], dept: NMCG, cost: [35, 70] },
  { name: 'Ara Storm Water Drainage Network', division: 'Bhojpur', district: 'Bhojpur', sector: 'SWD', schemes: ['AMRUT 2.0'], dept: UDHD, cost: [40, 75] },
  { name: 'Chhapra Water Supply Scheme Phase-I', division: 'Saran', district: 'Saran', sector: 'Water Supply', schemes: ['AMRUT 2.0'], dept: UDHD, cost: [55, 90] },
  { name: 'Hajipur Sewerage Network & STP', division: 'Vaishali', district: 'Vaishali', sector: 'Sewerage', schemes: ['Namami Gange'], dept: NMCG, cost: [110, 160] },
  { name: 'Munger Ganga Ghats Development', division: 'Munger', district: 'Munger', sector: 'Others', schemes: ['Namami Gange'], dept: NMCG, cost: [25, 45] },
  { name: 'Katihar Drain Rejuvenation & Desilting', division: 'Katihar', district: 'Katihar', sector: 'SWD', schemes: ['STATE FUNDED'], dept: UDHD, cost: [12, 28] },
  { name: 'Saharsa 24x7 Water Supply Pilot Zone', division: 'Saharsa', district: 'Saharsa', sector: 'Water Supply', schemes: ['AMRUT 2.0'], dept: UDHD, cost: [38, 62] },
  { name: 'Sitamarhi Integrated Solid Waste Processing Plant', division: 'Sitamarahi', district: 'Sitamarhi', sector: 'Others', schemes: ['SAAT NISHCHAY'], dept: UDHD, cost: [22, 40] },
  { name: 'Motihari Moti Jheel Rejuvenation', division: 'East Champaran', district: 'East Champaran', sector: 'Others', schemes: ['Pragati Yatra'], dept: UDHD, cost: [18, 34] },
  { name: 'Bettiah Storm Water Drainage', division: 'West Champaran', district: 'West Champaran', sector: 'SWD', schemes: ['AMRUT 2.0'], dept: UDHD, cost: [30, 55] },
  { name: 'Bihar Sharif Water Supply Augmentation', division: 'Nalanda', district: 'Nalanda', sector: 'Water Supply', schemes: ['AMRUT 2.0', 'SAAT NISHCHAY'], dept: UDHD, cost: [48, 80] },
  { name: 'Rajgir Sewerage Network Phase-I', division: 'Nalanda', district: 'Nalanda', sector: 'Sewerage', schemes: ['STATE FUNDED'], dept: UDHD, cost: [70, 110] },
  { name: 'Buxar Interception & Diversion of Drains', division: 'Buxar', district: 'Buxar', sector: 'Sewerage', schemes: ['Namami Gange'], dept: NMCG, cost: [60, 95] },
  { name: 'Kishanganj Water Supply Scheme', division: 'Kishanganj', district: 'Kishanganj', sector: 'Water Supply', schemes: ['AMRUT 2.0'], dept: UDHD, cost: [32, 58] },
  { name: 'Araria Electric Crematorium', division: 'Araria', district: 'Araria', sector: 'Crematorium', schemes: ['SAAT NISHCHAY'], dept: UDHD, cost: [5, 9] },
  { name: 'Madhubani Ganga Sagar Pond Rejuvenation', division: 'Madhubani', district: 'Madhubani', sector: 'Others', schemes: ['Pragati Yatra'], dept: UDHD, cost: [10, 22] },
  { name: 'Samastipur Storm Water Drainage', division: 'Smastipur', district: 'Samastipur', sector: 'SWD', schemes: ['AMRUT 2.0'], dept: UDHD, cost: [35, 60] },
  { name: 'Siwan Water Supply Scheme', division: 'Siwaan', district: 'Siwan', sector: 'Water Supply', schemes: ['AMRUT 2.0'], dept: UDHD, cost: [40, 70] },
  { name: 'Gopalganj Drainage Network', division: 'Goplaganj', district: 'Gopalganj', sector: 'SWD', schemes: ['STATE FUNDED'], dept: UDHD, cost: [20, 38] },
  { name: 'Jehanabad Sewerage Scheme', division: 'Jehanabad', district: 'Jehanabad', sector: 'Sewerage', schemes: ['STATE FUNDED'], dept: UDHD, cost: [55, 85] },
  { name: 'Aurangabad Water Supply Augmentation', division: 'Aurangabad', district: 'Aurangabad', sector: 'Water Supply', schemes: ['AMRUT 2.0'], dept: UDHD, cost: [36, 60] },
  { name: 'Nawada Storm Water Drainage', division: 'Nawada', district: 'Nawada', sector: 'SWD', schemes: ['AMRUT 2.0'], dept: UDHD, cost: [28, 50] },
  { name: 'Sasaram Water Supply Scheme', division: 'Rohtas', district: 'Rohtas', sector: 'Water Supply', schemes: ['AMRUT 2.0'], dept: UDHD, cost: [42, 72] },
  { name: 'Dehri-on-Sone Riverfront Development', division: 'Rohtas', district: 'Rohtas', sector: 'Others', schemes: ['Pragati Yatra'], dept: UDHD, cost: [24, 46] },
  { name: 'Lakhisarai Electric Crematorium', division: 'Lakhisarai', district: 'Lakhisarai', sector: 'Crematorium', schemes: ['SAAT NISHCHAY'], dept: UDHD, cost: [5, 8] },
  { name: 'Jamui Urban Park & Open Space Development', division: 'Jamui', district: 'Jamui', sector: 'Others', schemes: ['AMRUT 2.0'], dept: UDHD, cost: [8, 16] },
  { name: 'Supaul Water Supply Scheme', division: 'Supaul', district: 'Supaul', sector: 'Water Supply', schemes: ['AMRUT 1.0'], dept: UDHD, cost: [30, 50] },
  { name: 'Madhepura Drainage Network', division: 'Madhepura', district: 'Madhepura', sector: 'SWD', schemes: ['STATE FUNDED'], dept: UDHD, cost: [18, 34] },
  { name: 'Khagaria Storm Water Drainage', division: 'Khagaria', district: 'Khagaria', sector: 'SWD', schemes: ['AMRUT 2.0'], dept: UDHD, cost: [22, 40] },
  { name: 'Sheikhpura Water Supply Scheme', division: 'Sheikhpura', district: 'Sheikhpura', sector: 'Water Supply', schemes: ['AMRUT 1.0'], dept: UDHD, cost: [20, 36] },
  { name: 'Arwal Electric Crematorium', division: 'Arwal', district: 'Arwal', sector: 'Crematorium', schemes: ['SAAT NISHCHAY'], dept: UDHD, cost: [4, 8] },
  { name: 'Bhabua Water Supply Augmentation', division: 'Kaimur', district: 'Kaimur', sector: 'Water Supply', schemes: ['AMRUT 2.0'], dept: UDHD, cost: [26, 44] },
  { name: 'Banka Storm Water Drainage', division: 'Banka', district: 'Banka', sector: 'SWD', schemes: ['STATE FUNDED'], dept: UDHD, cost: [16, 30] },
  { name: 'Sheohar Water Supply Scheme', division: 'Sheohar', district: 'Sheohar', sector: 'Water Supply', schemes: ['AMRUT 1.0'], dept: UDHD, cost: [14, 26] },
  { name: 'Hajipur Konhara Ghat Development', division: 'Vaishali', district: 'Vaishali', sector: 'Others', schemes: ['Namami Gange'], dept: NMCG, cost: [18, 32] },
  { name: 'Patna Saidpur Nala Covering & Road', division: 'Patna Kankarbagh', district: 'Patna', sector: 'SWD', schemes: ['Patna Smart City'], dept: PMC, cost: [60, 95] },
  { name: 'Patna Bakarganj Nala Rejuvenation', division: 'Patna Bankipur', district: 'Patna', sector: 'SWD', schemes: ['Patna Smart City'], dept: PMC, cost: [40, 70] },
  { name: 'Danapur Water Supply Augmentation', division: 'Patna West', district: 'Patna', sector: 'Water Supply', schemes: ['AMRUT 2.0'], dept: UDHD, cost: [50, 85] },
  { name: 'Phulwari Sharif Sewerage Network', division: 'Patna Patliputra', district: 'Patna', sector: 'Sewerage', schemes: ['AMRUT 2.0'], dept: UDHD, cost: [90, 140] },
  { name: 'Bodh Gaya Storm Water Drainage', division: 'Gaya', district: 'Gaya', sector: 'SWD', schemes: ['Pragati Yatra'], dept: UDHD, cost: [30, 52] },
  { name: 'Bhagalpur 24x7 Water Supply Zone-2', division: 'Bhagalpur', district: 'Bhagalpur', sector: 'Water Supply', schemes: ['AMRUT 2.0'], dept: UDHD, cost: [58, 92] },
  { name: 'Darbhanga Harahi Pond Rejuvenation', division: 'Darbhanga', district: 'Darbhanga', sector: 'Others', schemes: ['Pragati Yatra'], dept: UDHD, cost: [9, 18] },
  { name: 'Muzaffarpur Sikandarpur Lake Development', division: 'Muzaffarpur', district: 'Muzaffarpur', sector: 'Others', schemes: ['Pragati Yatra'], dept: UDHD, cost: [15, 28] },
  { name: 'Purnea Electric Crematorium', division: 'Purnea', district: 'Purnia', sector: 'Crematorium', schemes: ['SAAT NISHCHAY'], dept: UDHD, cost: [5, 9] },
  { name: 'Patna City Gai Ghat Sewerage', division: 'Patna City', district: 'Patna', sector: 'Sewerage', schemes: ['Namami Gange'], dept: NMCG, cost: [130, 180] },
];

const CONSULTANTS = [
  'Voyants Solutions Pvt. Ltd.',
  'Tata Consulting Engineers Ltd.',
  'WAPCOS Ltd.',
  'Mott MacDonald Pvt. Ltd.',
  'LEA Associates South Asia Pvt. Ltd.',
  'RITES Ltd.',
  'Egis India Consulting Engineers Pvt. Ltd.',
  'Feedback Infra Pvt. Ltd.',
];
const PDS = ['Sh. Anil Kumar', 'Sh. Rajesh Ranjan', 'Smt. Nidhi Singh', 'Sh. Manoj Verma', 'Sh. Pankaj Kumar', 'Smt. Ritu Raj'];

/* ------------------------------------------------------------------ */
/* Scenarios — what each project looks like at its current stage       */
/* ------------------------------------------------------------------ */

type Scenario =
  | 'empty' | 'partial1' | 'partial2' | 'ready' | 'overdue' | 'sentBack'
  | 'pending' | 'rejected' | 'dprOnly' | 'notApproved' | 'notScheduled'
  | 'onHold' | 'numberOnly' | 'noBoq' | 'tsApproved' | 'boqSentBack' | 'transferred';

const PLAN: Array<{ stage: PreTenderStageKey; scenarios: Scenario[] }> = [
  { stage: 'DPR_CONSULTANT', scenarios: ['ready', 'ready', 'partial2', 'partial1', 'empty', 'overdue', 'sentBack', 'partial2'] },
  { stage: 'FEASIBILITY', scenarios: ['pending', 'pending', 'pending', 'rejected', 'ready', 'ready', 'sentBack', 'overdue'] },
  { stage: 'FINAL_DPR', scenarios: ['dprOnly', 'pending', 'pending', 'pending', 'notApproved', 'ready', 'ready', 'overdue'] },
  { stage: 'SLTC', scenarios: ['notScheduled', 'pending', 'pending', 'sentBack', 'onHold', 'onHold', 'ready', 'ready'] },
  { stage: 'AA', scenarios: ['numberOnly', 'numberOnly', 'pending', 'pending', 'sentBack', 'onHold', 'ready', 'ready'] },
  { stage: 'TS_BOQ', scenarios: ['noBoq', 'noBoq', 'tsApproved', 'tsApproved', 'boqSentBack', 'onHold', 'ready', 'ready'] },
  { stage: 'TS_BOQ', scenarios: ['transferred', 'transferred', 'transferred'] },
];

const STAGE_KEYS = PRE_TENDER_STAGES.map((s) => s.key);
const SLA = Object.fromEntries(PRE_TENDER_STAGES.map((s) => [s.key, s.slaDays])) as Record<PreTenderStageKey, number>;

const DAY = 86_400_000;
const at = (base: Date, days: number, hour = 11): Date => {
  const d = new Date(base.getTime() + Math.round(days) * DAY);
  d.setHours(hour, between(0, 59), 0, 0);
  return d;
};
const iso = (d: Date): string => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
};

/** Valid single-page PDF so View / Download open a real document. */
function demoPdf(title: string, lines: string[]): Buffer {
  const esc = (s: string): string => s.replace(/[^\x20-\x7e]/g, '-').replace(/[\\()]/g, (m) => `\\${m}`);
  const content = [
    'BT', '/F1 16 Tf', '50 790 Td', `(${esc(title)}) Tj`, '/F1 11 Tf',
    ...lines.flatMap((l) => ['0 -22 Td', `(${esc(l)}) Tj`]),
    '0 -40 Td', '(DEMO DOCUMENT - sample data for the BUIDCO Pre-Tender Dashboard.) Tj', 'ET',
  ].join('\n');
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(Buffer.byteLength(out, 'latin1'));
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

/* ------------------------------------------------------------------ */
/* Remove                                                              */
/* ------------------------------------------------------------------ */

async function removeDemo(): Promise<number> {
  const rows = await db
    .select({ projectId: preTenderWorkflow.projectId })
    .from(preTenderWorkflow)
    .where(eq(preTenderWorkflow.createdByLabel, SEED_LABEL));
  const ids = rows.map((r) => r.projectId);
  if (ids.length > 0) {
    const refs = await db
      .select({ ref: preTenderDocument.storageRef })
      .from(preTenderDocument)
      .where(inArray(preTenderDocument.projectId, ids));
    // Deleting the project cascades to its workflow, history, documents and scheme links.
    await db.delete(project).where(inArray(project.projectId, ids));
    await Promise.all(refs.map((r) => deleteDocumentFile(r.ref)));
  }
  await db.delete(auditLog).where(eq(auditLog.userLabel, SEED_LABEL));
  return ids.length;
}

/* ------------------------------------------------------------------ */
/* Main                                                                */
/* ------------------------------------------------------------------ */

async function main(): Promise<void> {
  await assertDemoSeedingAllowed('seedPreTenderDemo');
  const args = new Set(process.argv.slice(2));
  if (args.has('--remove') || args.has('--reset')) {
    process.stdout.write(`Removed ${await removeDemo()} demo Pre-Tender project(s).\n`);
    if (args.has('--remove')) return;
  } else {
    const [hit] = await db
      .select({ n: sql<number>`COUNT(*)::int` })
      .from(preTenderWorkflow)
      .where(eq(preTenderWorkflow.createdByLabel, SEED_LABEL));
    if ((hit?.n ?? 0) > 0) {
      process.stdout.write(`${hit!.n} demo Pre-Tender projects already exist. Use --reset to recreate them.\n`);
      return;
    }
  }

  const [divs, dists, schemes, sectors] = await Promise.all([
    db.select().from(division),
    db.select().from(district),
    db.select().from(scheme),
    db.select().from(sector),
  ]);
  const idOf = <T extends Record<string, unknown>>(rows: T[], key: keyof T, idKey: keyof T, name: string): number => {
    const row = rows.find((r) => r[key] === name);
    if (!row) throw new Error(`Lookup "${name}" not found`);
    return row[idKey] as number;
  };

  // Check every name the demo projects use BEFORE writing anything, so a
  // database with different reference data (e.g. a live one) gets a clear
  // list instead of half a demo set.
  const total = PLAN.reduce((sum, g) => sum + g.scenarios.length, 0);
  const missing = new Set<string>();
  for (const ref of REFS.slice(0, total)) {
    if (!divs.some((r) => r.divisionName === ref.division)) missing.add(`division "${ref.division}"`);
    if (!dists.some((r) => r.districtName === ref.district)) missing.add(`district "${ref.district}"`);
    if (!sectors.some((r) => r.sectorName === ref.sector)) missing.add(`sector "${ref.sector}"`);
    for (const s of ref.schemes) if (!schemes.some((r) => r.schemeName === s)) missing.add(`scheme "${s}"`);
  }
  if (missing.size > 0) {
    throw new Error(
      `Nothing was written. This database has no ${[...missing].join(', ')}. ` +
        'Add them (Sectors / Schemes pages, or the reference data) and run the script again.',
    );
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  let n = 0;
  const counts: Record<string, number> = {};

  for (const group of PLAN) {
    for (const scenario of group.scenarios) {
      const ref = REFS[n]!;
      n++;
      const stage = group.stage;
      const k = STAGE_KEYS.indexOf(stage);
      const div = ref.division;
      const entry: AuditActor = { userId: null, username: `AE, ${div} (demo)`, role: 'PD' };
      const approver: AuditActor = { userId: null, username: `EE, ${div} (demo)`, role: 'Admin' };
      const hq: AuditActor = { userId: null, username: 'HQ Tender Cell (demo)', role: 'MD' };

      /* ---- timeline ---- */
      const sla = SLA[stage];
      const daysInStage =
        scenario === 'overdue' ? between(sla + 15, sla + 50)
          : scenario === 'onHold' ? between(sla + 5, sla + 35)
            : scenario === 'transferred' ? between(4, 20)
              : scenario === 'ready' ? between(6, sla)
                : scenario === 'empty' ? between(1, 6)
                  : between(3, sla + 8);
      const durations = STAGE_KEYS.map((key) => Math.max(8, Math.round(SLA[key] * (0.6 + rnd() * 0.55))));
      const sentBackGap = scenario === 'sentBack' ? between(6, 18) : 0; // time spent at the next stage before the send-back
      const entered = at(today, -daysInStage, 10);
      // Stage start dates: start[k] = entry into the current stage (first time).
      const start: Date[] = [];
      start[k] = scenario === 'sentBack' ? at(entered, -(sentBackGap + durations[k]!), 10) : entered;
      for (let i = k - 1; i >= 0; i--) start[i] = at(start[i + 1]!, -durations[i]!, 10);
      // Stages not reached yet get projected dates (only a sent-back project's
      // next stage is ever used — it ended on the send-back date).
      for (let i = k + 1; i < STAGE_KEYS.length; i++) start[i] = at(start[i - 1]!, durations[i - 1]!, 10);
      const transferredAt = scenario === 'transferred' ? at(today, -daysInStage, 15) : null;
      const stageEnd = (i: number): Date => {
        if (i < k) return start[i + 1]!;
        if (i === k) return transferredAt ?? (scenario === 'sentBack' ? start[k + 1]! : today);
        if (i === k + 1 && scenario === 'sentBack') return entered;
        return at(start[i]!, durations[i]!, 16);
      };
      const inStage = (i: number, frac: number): Date => {
        const s = start[i]!.getTime();
        const e = Math.min(stageEnd(i).getTime(), today.getTime());
        return new Date(s + Math.max(0, e - s) * frac);
      };

      /* ---- amounts ---- */
      const est = round2(ref.cost[0] + rnd() * (ref.cost[1] - ref.cost[0]));
      const aa = round2(est * (0.97 + rnd() * 0.06));
      const boq = round2(aa * (0.95 + rnd() * 0.03));
      const yr = String(start[0]!.getFullYear());

      /* ---- stage field values (complete versions) ---- */
      const complete: Record<PreTenderStageKey, Partial<Record<PreTenderFieldKey, string | null>>> = {
        DPR_CONSULTANT: {
          consultantName: pick(CONSULTANTS),
          consultantHiredOn: iso(inStage(0, 0.25)),
          feasibilityReceivedOn: iso(inStage(0, 0.85)),
        },
        FEASIBILITY: {
          feasibilityStatus: 'Accepted',
          feasibilityAcceptedOn: iso(inStage(1, 0.8)),
          feasibilityReviewRemarks: 'Technically and financially feasible; preferred option has the lowest life-cycle cost and needs no major land acquisition.',
        },
        FINAL_DPR: {
          dprSubmittedOn: iso(inStage(2, 0.3)),
          taNumber: `TA/BUIDCo/${yr}/${String(300 + n).padStart(4, '0')}`,
          taDate: iso(inStage(2, 0.85)),
          taStatus: 'Approved',
        },
        SLTC: {
          sltcMeetingDate: iso(inStage(3, 0.7)),
          sltcRef: `SLTC/${yr}/M-${between(4, 15)}`,
          sltcDecision: 'Cleared',
          sltcRemarks: 'Proposal cleared by the State Level Technical Committee with UDHD and Finance representatives present.',
        },
        AA: {
          aaNumber: `UDHD/AA/${yr}/${between(1000, 9999)}`,
          aaDate: iso(inStage(4, 0.8)),
          aaAmountCr: String(aa),
          aaStatus: 'Approved',
        },
        TS_BOQ: {
          tsNumber: `TS/BUIDCo/${yr}/${String(700 + n).padStart(4, '0')}`,
          tsDate: iso(inStage(5, 0.5)),
          boqAmountCr: String(boq),
          tsStatus: 'Approved',
          boqStatus: 'Approved',
        },
      };

      /* ---- current-stage values by scenario ---- */
      const c = { ...complete[stage] };
      let remark: string | null = null;
      let boqDocs: Array<{ version: number; current: boolean; at: Date }> = [];
      let sentBackRemark: string | null = null;
      switch (stage) {
        case 'DPR_CONSULTANT':
          if (scenario === 'empty') Object.assign(c, { consultantName: null, consultantHiredOn: null, feasibilityReceivedOn: null });
          if (scenario === 'partial1') Object.assign(c, { consultantHiredOn: null, feasibilityReceivedOn: null });
          if (scenario === 'partial2' || scenario === 'overdue') c.feasibilityReceivedOn = null;
          if (scenario === 'overdue') remark = 'Consultant yet to submit the Feasibility Report; reminder issued.';
          if (scenario === 'partial2' && rnd() > 0.5) remark = 'Inception report received; field survey in progress.';
          if (scenario === 'sentBack') sentBackRemark = 'Feasibility report returned: demand projection and option study to be revised by the consultant.';
          break;
        case 'FEASIBILITY':
          if (scenario === 'pending' || scenario === 'overdue') Object.assign(c, { feasibilityStatus: 'Pending', feasibilityAcceptedOn: null, feasibilityReviewRemarks: 'Under technical review at HQ.' });
          if (scenario === 'rejected') Object.assign(c, { feasibilityStatus: 'Rejected', feasibilityAcceptedOn: null, feasibilityReviewRemarks: 'Hydraulic design basis not acceptable; consultant to revise and resubmit.' });
          if (scenario === 'overdue') remark = 'Feasibility review pending beyond target; follow-up with HQ technical cell.';
          if (scenario === 'sentBack') {
            Object.assign(c, { feasibilityStatus: 'Pending', feasibilityAcceptedOn: null, feasibilityReviewRemarks: 'Re-examination requested by the TA cell.' });
            sentBackRemark = 'TA cell: alignment differs from the accepted feasibility option; feasibility to be re-examined.';
          }
          break;
        case 'FINAL_DPR':
          if (scenario === 'dprOnly') Object.assign(c, { taNumber: null, taDate: null, taStatus: null });
          if (scenario === 'pending' || scenario === 'overdue') Object.assign(c, { taNumber: null, taDate: null, taStatus: 'Pending' });
          if (scenario === 'notApproved') Object.assign(c, { taDate: null, taStatus: 'Not Approved' });
          if (scenario === 'notApproved') remark = 'TA not approved: rates to be revised as per BSR 2025.';
          if (scenario === 'overdue') remark = 'TA file awaiting vetting by the Chief Engineer.';
          break;
        case 'SLTC':
          if (scenario === 'notScheduled') Object.assign(c, { sltcMeetingDate: null, sltcRef: null, sltcDecision: null, sltcRemarks: null });
          if (scenario === 'pending') Object.assign(c, { sltcDecision: 'Pending', sltcRemarks: 'Placed on the agenda of the next SLTC meeting.' });
          if (scenario === 'sentBack') Object.assign(c, { sltcDecision: 'Sent Back', sltcRemarks: 'SLTC sought revised O&M cost and tariff recovery plan.' });
          if (scenario === 'onHold') Object.assign(c, { sltcDecision: 'On Hold', sltcRemarks: 'Deferred pending land transfer from the Revenue Department.' });
          if (scenario === 'onHold') remark = 'Awaiting land transfer NOC.';
          break;
        case 'AA':
          if (scenario === 'numberOnly') Object.assign(c, { aaDate: null, aaAmountCr: null, aaStatus: 'Pending' });
          if (scenario === 'pending') Object.assign(c, { aaStatus: 'Pending' });
          if (scenario === 'pending' && rnd() > 0.4) remark = 'AA file with Finance Department.';
          if (scenario === 'sentBack') Object.assign(c, { aaStatus: 'Sent Back' });
          if (scenario === 'sentBack') remark = 'AA returned: fund-sharing pattern to be confirmed.';
          if (scenario === 'onHold') Object.assign(c, { aaStatus: 'On Hold' });
          if (scenario === 'onHold') remark = 'Held for budget-head confirmation in the current financial year.';
          break;
        case 'TS_BOQ': {
          const docAt = inStage(5, 0.6);
          if (scenario === 'noBoq') Object.assign(c, { tsStatus: 'Pending', boqStatus: 'Pending' });
          if (scenario === 'tsApproved') {
            Object.assign(c, { boqStatus: 'Pending' });
            boqDocs = [{ version: 1, current: true, at: docAt }];
          }
          if (scenario === 'boqSentBack') {
            Object.assign(c, { boqStatus: 'Sent Back' });
            boqDocs = [{ version: 1, current: true, at: docAt }];
            remark = 'BOQ returned: earthwork quantities to match approved drawings.';
          }
          if (scenario === 'onHold') {
            Object.assign(c, { tsStatus: 'On Hold', boqStatus: 'On Hold' });
            boqDocs = [{ version: 1, current: true, at: docAt }];
          }
          if (scenario === 'ready' || scenario === 'transferred') {
            boqDocs = rnd() > 0.5
              ? [{ version: 1, current: false, at: inStage(5, 0.35) }, { version: 2, current: true, at: docAt }]
              : [{ version: 1, current: true, at: docAt }];
            if (scenario === 'ready') remark = 'TS & BOQ approved; ready for NIT.';
          }
          break;
        }
      }

      /* ---- write everything in one transaction ---- */
      const docRefs: string[] = [];
      try {
        await db.transaction(async (tx) => {
          const input = createProjectSchema.parse({
            projectName: `${ref.name}${DEMO_SUFFIX}`,
            divisionId: idOf(divs, 'divisionName', 'divisionId', ref.division),
            districtId: idOf(dists, 'districtName', 'districtId', ref.district),
            sectorId: idOf(sectors, 'sectorName', 'sectorId', ref.sector),
            schemes: ref.schemes.map((s) => idOf(schemes, 'schemeName', 'schemeId', s)),
            sponsoringDept: ref.dept,
            implementingAgency: 'BUIDCo',
            city: ref.division.replace(/^Patna .*/, 'Patna'),
            pd: pick(PDS),
            priority: pick(['High', 'Medium', 'Low']),
            mainWork: ref.name,
            projectBrief: `DEMO RECORD — sample data for the Pre-Tender Dashboard. ${ref.name}, estimated cost Rs. ${est} Cr.`,
            status: 'Not Started',
            projectStageV2: 'Pre-Tender',
          });
          const projectId = await insertProjectRow(tx, input, SEED_ACTOR, null, { preTender: true });
          await tx.update(project).set({ createdAt: start[0]!, remark }).where(eq(project.projectId, projectId));

          // All stage fields: completed stages full; current stage per scenario; the
          // stage a sent-back project had reached keeps what was entered there.
          const values: Partial<Record<PreTenderFieldKey, string | null>> = {};
          for (let i = 0; i < k; i++) Object.assign(values, complete[STAGE_KEYS[i]!]);
          Object.assign(values, c);
          if (scenario === 'sentBack' && k + 1 < STAGE_KEYS.length) {
            const next = STAGE_KEYS[k + 1]!;
            const firstField = PRE_TENDER_STAGES[k + 1]!.fields[0]!.key;
            values[firstField] = complete[next][firstField] ?? null;
          }

          const history: Array<typeof preTenderStageHistory.$inferInsert> = [];
          const h = (a: AuditActor, row: Omit<typeof preTenderStageHistory.$inferInsert, 'projectId' | 'performedByLabel' | 'performedByRole'>): void => {
            // Nothing is ever stamped later than the moment the seeder runs.
            const performedAt = new Date(Math.min((row.performedAt as Date).getTime(), Date.now() - 60_000));
            history.push({ projectId, performedByLabel: a.username, performedByRole: a.role, ...row, performedAt });
          };
          const labelsOf = (fields: Partial<Record<PreTenderFieldKey, string | null>>, key: PreTenderStageKey): string =>
            PRE_TENDER_STAGES.find((s) => s.key === key)!.fields.filter((f) => fields[f.key]).map((f) => f.label).join(', ');

          h(entry, { action: 'CREATED', toStage: 'DPR_CONSULTANT', performedAt: start[0]! });
          for (let i = 0; i < k; i++) {
            const key = STAGE_KEYS[i]!;
            h(entry, { action: 'FIELDS_UPDATED', fromStage: key, toStage: key, detail: labelsOf(complete[key], key), performedAt: at(inStage(i, 0.9), 0, 12) });
            const miss = missingForStage(key, complete[key], true);
            if (miss.length) throw new Error(`Seed data would not pass the ${key} gate: ${miss.join('; ')}`);
            h(approver, {
              action: 'MOVED_NEXT',
              fromStage: key,
              toStage: STAGE_KEYS[i + 1]!,
              performedAt: start[i + 1]!,
              detailsSnapshot: { stage: key, ...complete[key] },
            });
          }
          const curLabels = labelsOf(c, stage);
          if (curLabels) h(entry, { action: 'FIELDS_UPDATED', fromStage: stage, toStage: stage, detail: curLabels, performedAt: at(inStage(k, 0.5), 0, 12) });
          for (const d of boqDocs) {
            h(entry, { action: 'DOCUMENT_UPLOADED', fromStage: stage, toStage: stage, detail: `BOQ document v${d.version}: ${ref.name.replace(/[^A-Za-z0-9]+/g, '_')}_BOQ_v${d.version}.pdf`, performedAt: at(d.at, 0, 13) });
          }
          if (scenario === 'sentBack') {
            const next = STAGE_KEYS[k + 1]!;
            h(approver, { action: 'MOVED_NEXT', fromStage: stage, toStage: next, performedAt: start[k + 1]! });
            h(approver, { action: 'SENT_BACK', fromStage: next, toStage: stage, remarks: sentBackRemark, performedAt: entered });
          }
          if (remark) h(entry, { action: 'REMARKS_UPDATED', fromStage: stage, toStage: stage, remarks: remark, performedAt: at(today, -between(0, Math.min(daysInStage, 10)), 17) });
          if (scenario === 'transferred') {
            const miss = missingForStage(stage, values, boqDocs.length > 0);
            if (miss.length) throw new Error(`Transfer data would not pass: ${miss.join('; ')}`);
            h(hq, { action: 'TRANSFERRED', fromStage: 'TS_BOQ', toStage: `Tender: ${TENDER_ENTRY_SUB_STAGE}`, performedAt: transferredAt!, detailsSnapshot: values });
          }
          history.sort((a, b) => (a.performedAt as Date).getTime() - (b.performedAt as Date).getTime());

          await tx.insert(preTenderWorkflow).values({
            ...values,
            projectId,
            currentStage: stage,
            // The exact moment of the move (or send-back) into the current stage.
            stageEnteredAt: entered,
            createdAt: start[0]!,
            createdByLabel: SEED_LABEL,
            updatedAt: history[history.length - 1]!.performedAt as Date,
            ...(transferredAt ? { transferredAt, transferredByLabel: hq.username } : {}),
          } as typeof preTenderWorkflow.$inferInsert);
          // History is append-only; the whole back-dated timeline is inserted at once.
          await tx.insert(preTenderStageHistory).values(history);

          for (const d of boqDocs) {
            const fileName = `${ref.name.replace(/[^A-Za-z0-9]+/g, '_')}_BOQ_v${d.version}.pdf`;
            const pdf = demoPdf(`Bill of Quantities (BOQ) - v${d.version}`, [
              `Project: ${ref.name} (Demo)`,
              `Division: ${ref.division}`,
              `BOQ amount: Rs. ${boq} Cr`,
              `TS number: ${values.tsNumber ?? '-'}`,
            ]);
            const storageRef = await saveDocument(pdf);
            docRefs.push(storageRef);
            await tx.insert(preTenderDocument).values({
              projectId,
              docType: 'BOQ',
              version: d.version,
              isCurrent: d.current,
              fileName,
              storageRef,
              sizeBytes: pdf.length,
              sha256: sha256Hex(pdf),
              uploadedByLabel: entry.username,
              uploadedAt: new Date(Math.min(at(d.at, 0, 13).getTime(), Date.now() - 60_000)),
            });
          }

          if (scenario === 'transferred') {
            await tx
              .update(project)
              .set({
                lifecycleModule: 'TENDER',
                projectStageV2: 'Tender',
                tenderSubStage: TENDER_ENTRY_SUB_STAGE,
                aaAmountCr: values.aaAmountCr ?? null,
                sanctionDate: values.aaDate ?? null,
              })
              .where(eq(project.projectId, projectId));
          }
        });
      } catch (err) {
        await Promise.all(docRefs.map((r) => deleteDocumentFile(r)));
        throw err;
      }
      counts[`${stage}${scenario === 'transferred' ? ' (transferred)' : ''}`] = (counts[`${stage}${scenario === 'transferred' ? ' (transferred)' : ''}`] ?? 0) + 1;
      process.stdout.write(`  ${String(n).padStart(2)}  ${stage.padEnd(14)} ${scenario.padEnd(12)} ${daysInStage}d  ${ref.name}${DEMO_SUFFIX}\n`);
    }
  }

  process.stdout.write(`\nPre-Tender demo seed complete — ${n} projects:\n`);
  for (const [k, v] of Object.entries(counts)) process.stdout.write(`  ${k}: ${v}\n`);
}

main()
  .catch((err) => {
    process.stderr.write(`${err instanceof Error ? err.stack ?? err.message : String(err)}\n`);
    process.exitCode = 1;
  })
  .finally(() => {
    void pool.end();
  });
