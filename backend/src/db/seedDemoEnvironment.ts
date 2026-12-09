/**
 * Demo environment — one complete, interlinked set of demo data for a
 * DEDICATED demo database (the online demo / presentation copy of BUIDCo).
 *
 *   npm run db:seed-demo-environment                       seed (safe to re-run)
 *   npm run db:seed-demo-environment -- --report           coverage report, writes nothing
 *   npm run db:seed-demo-environment -- --restore-files    rebuild missing Pre-Tender BOQ PDFs
 *   npm run db:seed-demo-environment -- --rotate-passwords set the demo accounts to the
 *                                                          current DEMO_ACCOUNT_PASSWORD
 *
 * Where it may run
 * ----------------
 * Only on a database its owner has marked as a demo database
 * (seedGuard.assertDemoEnvironmentDatabase):
 *
 *   ALTER DATABASE <demo_db> SET app.environment = 'demo';
 *   -- or, where the service refuses that:
 *   COMMENT ON DATABASE <demo_db> IS 'app.environment=demo';
 *
 * An unmarked database — production included — is refused before anything is
 * read or written. Seeding (not --report / --restore-files) also refuses
 * NODE_ENV=production and needs DEMO_ACCOUNT_PASSWORD (12+ characters), the
 * password of the demo_* sign-ins; it is never printed. The file is left out
 * of the production build (tsconfig.build.json).
 *
 * What it creates
 * ---------------
 *  - Accounts: demo_md, demo_admin, demo_admin_limited, demo_pd (Patna
 *    Bankipur), demo_pd_north (Muzaffarpur, Darbhanga, Vaishali),
 *    demo_pd_south (Gaya, Nalanda, Bhagalpur), demo_viewer, and two
 *    deactivated accounts with random passwords.
 *  - 83 projects across every stage, status, sector, scheme and all 45
 *    divisions: early stages; 3 per tender sub-stage; archived and
 *    re-tendered tenders; MMSVY (Tender Dashboard only); Construction in
 *    every Execution Status; completed works; O&M in every O&M status.
 *  - The Pre-Tender Dashboard set (seedPreTenderDemo.ts, run as a child
 *    process): 48 projects across the six stages plus 3 transferred to
 *    Tender, with BOQ PDFs.
 *  - Per project, as its stage warrants: contract & security (PBG,
 *    insurance, EMD, payments) with expiry dates spread around the 30-day
 *    alert window, Funds Flow & UC entries covering every funding source,
 *    agency, "UC sent to" and UC status, CoS/EoT items in every category,
 *    weighted milestones with six months of progress, geo photos (URL),
 *    management actions; plus MoMs with action points and Pre-Monsoon items.
 *
 * Every write goes through the same services, Zod schemas and workflow rules
 * as the API (projectsService, fundsUcService, …), performed as the demo
 * accounts, so the audit trail, stage gates and role rules are the real ones.
 * Projects walk the real lifecycle: created in Tender, moved stage by stage,
 * archived or moved on to Construction and O&M.
 *
 * Re-running
 * ----------
 * Records are found by natural key (username, exact project name, MoM
 * title, Pre-Monsoon topic). Missing ones are created; a project behind its
 * target stage is moved forward (never back); empty fields are filled;
 * child records are added only to a project that has none of that kind.
 * Nothing is deleted and no value someone has changed is overwritten, so a
 * second run creates nothing new. To start from scratch, recreate the demo
 * database (archived tenders and Pre-Tender history cannot be deleted by
 * design), run the migrations and seed again.
 *
 * Every record is unmistakable as demo data: project, MoM and Pre-Monsoon
 * names end in "(Demo)", project briefs start with "DEMO RECORD", contractor
 * names end in "(Demo)" and e-mail addresses are @example.com.
 */
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { access, mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { db, pool } from './client.js';
import { assertDemoEnvironmentDatabase, demoAccountPassword } from './seedGuard.js';
import { demoBoqPdf } from './demoPdf.js';
import {
  appUser,
  cosEotItem,
  division,
  geoPhoto,
  managementActionItem,
  minutesOfMeeting,
  preMonsoonItem,
  project,
  projectFundsUc,
  projectMilestone,
  scheme,
  sector,
  type Project,
} from './schema.js';
import {
  cosCategories,
  tenderSubStages,
  type FundingSource,
  type FundSanctionAgency,
  type UcSentTo,
  type UserRole,
} from './enums.js';
import type { AuditActor } from '../lib/audit.js';
import { createProjectSchema, updateProjectSchema } from '../lib/projectFields.js';
import { documentPath, documentStorageDir, sha256Hex, storageKeyOf } from '../lib/documentStorage.js';
import { todayIst } from '../lib/fundsUc.js';
import {
  archiveTenderProjects,
  createProject,
  tenderArchiveSchema,
  tenderTransferSchema,
  transferTenderSubStage,
  updateProject,
} from '../services/projectsService.js';
import { createUser, createUserSchema, updateUser } from '../services/usersService.js';
import { cosEotCreateSchema, createCosEot } from '../services/cosEotService.js';
import { createMgmtAction, mgmtActionCreateSchema } from '../services/managementActionService.js';
import { createGeoPhotoUrl, geoPhotoUrlCreateSchema } from '../services/geoPhotosService.js';
import {
  replaceMilestones,
  replaceMilestonesSchema,
  upsertMonthlyProgress,
  upsertMonthlyProgressSchema,
} from '../services/milestonesService.js';
import { actionPointCreateSchema, createActionPoint, createMom, momCreateSchema } from '../services/momService.js';
import { createPreMonsoon, preMonsoonCreateSchema } from '../services/preMonsoonService.js';
import { createFundsUc, fundsUcCreateSchema } from '../services/fundsUcService.js';

const SCRIPT = 'seedDemoEnvironment';
const SUFFIX = ' (Demo)';
const MMSVY = 'Mukhyamantri Samagra Shahri Vikas Yojana (MMSVY)';
const log = (line: string): void => {
  process.stdout.write(`${line}\n`);
};

/* ------------------------------------------------------------------ */
/* Dates (IST calendar days) and deterministic randomness              */
/* ------------------------------------------------------------------ */

const TODAY = todayIst();
const DAY_MS = 86_400_000;

function parts(iso: string): [number, number, number] {
  const [y, m, d] = iso.split('-').map(Number);
  return [y!, m!, d!];
}
function isoOf(t: number): string {
  return new Date(t).toISOString().slice(0, 10);
}
function addDays(iso: string, days: number): string {
  const [y, m, d] = parts(iso);
  return isoOf(Date.UTC(y, m - 1, d + days));
}
function addMonths(iso: string, months: number): string {
  const [y, m, d] = parts(iso);
  // Clamp to the target month's last day (31 Jan + 1 month = 28/29 Feb).
  const last = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  return isoOf(Date.UTC(y, m - 1 + months, Math.min(d, last)));
}
function daysFrom(a: string, b: string): number {
  const [ay, am, ad] = parts(a);
  const [by, bm, bd] = parts(b);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / DAY_MS);
}
function monthStart(iso: string, monthsBack: number): string {
  const [y, m] = parts(iso);
  return isoOf(Date.UTC(y, m - 1 - monthsBack, 1));
}
const ago = (days: number): string => addDays(TODAY, -days);
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function monthLabel(iso: string): string {
  const [y, m] = parts(iso);
  return `${MONTH_NAMES[m - 1]} ${y}`;
}

/** FNV-1a; seeds one generator per record so values do not shift when the catalogue changes. */
function hashOf(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
interface Rng {
  next(): number;
  between(min: number, max: number): number;
  int(min: number, max: number): number;
  pick<T>(list: readonly T[]): T;
}
function rngFor(key: string): Rng {
  let a = hashOf(key);
  const next = (): number => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    between: (min, max) => min + next() * (max - min),
    int: (min, max) => Math.floor(min + next() * (max - min + 1)),
    pick: (list) => list[Math.floor(next() * list.length)]!,
  };
}
const r2 = (n: number): number => Math.round(n * 100) / 100;
const r1 = (n: number): number => Math.round(n * 10) / 10;
const clamp = (n: number, min: number, max: number): number => Math.min(max, Math.max(min, n));

/* ------------------------------------------------------------------ */
/* Accounts                                                            */
/* ------------------------------------------------------------------ */

interface DemoUser {
  username: string;
  role: UserRole;
  fullName: string;
  divisions?: string[];
  active: boolean;
  flags?: { canCreateProjects?: boolean; canUpdateProjects?: boolean; canDeleteProjects?: boolean };
  /** Days since the last sign-in shown in User Management. */
  lastLoginDaysAgo: number;
}

const USERS: DemoUser[] = [
  { username: 'demo_md', role: 'MD', fullName: 'Demo Managing Director', active: true, lastLoginDaysAgo: 0 },
  { username: 'demo_admin', role: 'Admin', fullName: 'Demo Administrator', active: true, lastLoginDaysAgo: 1 },
  {
    username: 'demo_admin_limited',
    role: 'Admin',
    fullName: 'Demo Administrator (no create/delete)',
    active: true,
    flags: { canCreateProjects: false, canUpdateProjects: true, canDeleteProjects: false },
    lastLoginDaysAgo: 6,
  },
  {
    username: 'demo_pd',
    role: 'PD',
    fullName: 'Demo Project Director — Patna Bankipur',
    divisions: ['Patna Bankipur'],
    active: true,
    flags: { canUpdateProjects: true },
    lastLoginDaysAgo: 2,
  },
  {
    username: 'demo_pd_north',
    role: 'PD',
    fullName: 'Demo Project Director — North Bihar',
    divisions: ['Muzaffarpur', 'Darbhanga', 'Vaishali'],
    active: true,
    flags: { canUpdateProjects: true },
    lastLoginDaysAgo: 3,
  },
  {
    username: 'demo_pd_south',
    role: 'PD',
    fullName: 'Demo Project Director — South Bihar',
    divisions: ['Gaya', 'Nalanda', 'Bhagalpur'],
    active: true,
    flags: { canUpdateProjects: true },
    lastLoginDaysAgo: 9,
  },
  { username: 'demo_viewer', role: 'Viewer', fullName: 'Demo Viewer', active: true, lastLoginDaysAgo: 14 },
  {
    username: 'demo_former_admin',
    role: 'Admin',
    fullName: 'Demo Former Administrator (deactivated)',
    active: false,
    lastLoginDaysAgo: 210,
  },
  {
    username: 'demo_former_pd',
    role: 'PD',
    fullName: 'Demo Former Project Director (deactivated)',
    divisions: ['Saran'],
    active: false,
    lastLoginDaysAgo: 340,
  },
];

const SEED_ACTOR: AuditActor = { userId: null, username: 'system:demo-seed', role: 'MD' };

interface Actors {
  md: AuditActor;
  admin: AuditActor;
  viewer: AuditActor;
  /** PD actor and the division they act in, by division name. */
  pdFor: Map<string, { actor: AuditActor; divisionId: number }>;
}

async function seedUsers(divisionIdOf: (name: string) => number, rotate: boolean): Promise<Actors> {
  const password = demoAccountPassword();
  let creator = SEED_ACTOR;
  const byName = new Map<string, AuditActor>();
  let created = 0;
  for (const [i, u] of USERS.entries()) {
    const [existing] = await db.select().from(appUser).where(eq(appUser.username, u.username)).limit(1);
    let userId: number;
    if (existing) {
      userId = existing.userId;
      if (rotate && u.active) {
        await updateUser(userId, { password }, creator);
        log(`  password set from DEMO_ACCOUNT_PASSWORD: ${u.username}`);
      }
    } else {
      const input = createUserSchema.parse({
        username: u.username,
        // Deactivated accounts get a random password nobody knows.
        password: u.active ? password : randomBytes(24).toString('base64url'),
        fullName: u.fullName,
        role: u.role,
        ...(u.flags ?? {}),
        canViewProjects: true,
        divisions: u.divisions?.map(divisionIdOf),
        email: `${u.username.replace(/_/g, '.')}@example.com`,
        mobileNumber: `00000000${String(i + 1).padStart(2, '0')}`,
      });
      const out = await createUser(input, creator);
      userId = out.userId;
      if (!u.active) await updateUser(userId, { isActive: false }, creator);
      // Sign-in history for User Management; only on accounts created now.
      const lastLogin = new Date(Date.now() - u.lastLoginDaysAgo * DAY_MS - (i + 1) * 47 * 60_000);
      await db.update(appUser).set({ lastLogin }).where(eq(appUser.userId, userId));
      created++;
    }
    const actor: AuditActor = { userId, username: u.username, role: u.role };
    byName.set(u.username, actor);
    // demo_md creates every later account, as an MD would.
    if (u.username === 'demo_md') creator = actor;
  }
  log(`accounts: ${created} created, ${USERS.length - created} already present`);

  const pdFor = new Map<string, { actor: AuditActor; divisionId: number }>();
  for (const u of USERS) {
    if (u.role !== 'PD' || !u.active) continue;
    for (const d of u.divisions ?? []) pdFor.set(d, { actor: byName.get(u.username)!, divisionId: divisionIdOf(d) });
  }
  return { md: byName.get('demo_md')!, admin: byName.get('demo_admin')!, viewer: byName.get('demo_viewer')!, pdFor };
}

/* ------------------------------------------------------------------ */
/* Project catalogue                                                   */
/* ------------------------------------------------------------------ */

type SectorName = 'Crematorium' | 'Sewerage' | 'SWD' | 'Water Supply' | 'Others';
type SchemeName =
  | 'Namami Gange'
  | 'AMRUT 1.0'
  | 'AMRUT 2.0'
  | 'SAAT NISHCHAY'
  | 'STATE FUNDED'
  | 'Pragati Yatra'
  | 'Patna Smart City'
  | 'MMSSVY'
  | typeof MMSVY;
type BuildStatus = 'Not Started' | 'In Progress' | 'Delayed' | 'On Hold' | 'Completed';
type OmTarget = 'Ongoing' | 'Expiring Soon' | 'Expired' | 'Handed Over to ULB' | 'Not Started';
type Target =
  | { stage: 'Conceptualisation' | 'Design' | 'Other'; status: 'Not Started' | 'In Progress' | 'On Hold' }
  | { stage: 'Tender'; sub: number; archive?: 'archive' | 'retender'; noNit?: boolean }
  | { stage: 'Construction'; status: BuildStatus }
  | { stage: 'O&M'; om: OmTarget };

interface Entry {
  name: string;
  division: string;
  city?: string;
  sector: SectorName;
  schemes: SchemeName[];
  /** Administrative Approval, ₹ Cr. */
  aa: number;
  target: Target;
  /** Days past the planned end date today; negative = due in that many days. */
  delay?: number;
}

const early = (stage: 'Conceptualisation' | 'Design' | 'Other', status: 'Not Started' | 'In Progress' | 'On Hold'): Target => ({ stage, status });
const tender = (sub: number, extra: { archive?: 'archive' | 'retender'; noNit?: boolean } = {}): Target => ({ stage: 'Tender', sub, ...extra });
const build = (status: BuildStatus): Target => ({ stage: 'Construction', status });
const om = (status: OmTarget): Target => ({ stage: 'O&M', om: status });

const CATALOGUE: Entry[] = [
  // Early stages (7)
  { name: 'Patna Bankipur Multi-level Smart Parking', division: 'Patna Bankipur', sector: 'Others', schemes: ['Patna Smart City'], aa: 48.6, target: early('Conceptualisation', 'Not Started') },
  { name: 'Kishanganj Ramzan Riverfront Development', division: 'Kishanganj', sector: 'Others', schemes: ['Pragati Yatra'], aa: 36.2, target: early('Conceptualisation', 'Not Started') },
  { name: 'Sheohar Bus Stand & Vending Zone', division: 'Sheohar', sector: 'Others', schemes: ['MMSSVY'], aa: 9.8, target: early('Conceptualisation', 'On Hold') },
  { name: 'Darbhanga Lehriasarai Storm Water Master Plan', division: 'Darbhanga', sector: 'SWD', schemes: ['AMRUT 2.0'], aa: 64.5, target: early('Design', 'In Progress'), delay: -720 },
  { name: 'Rajgir Kund Area Drainage Improvement', division: 'Nalanda', city: 'Rajgir', sector: 'SWD', schemes: ['SAAT NISHCHAY'], aa: 22.4, target: early('Design', 'In Progress'), delay: -600 },
  { name: 'Third-party Quality Monitoring, South Bihar Package', division: 'Patna Nutan', sector: 'Others', schemes: ['STATE FUNDED'], aa: 6.5, target: early('Other', 'In Progress'), delay: -400 },
  { name: 'GIS Mapping of Water & Sewer Assets, Bhagalpur', division: 'Bhagalpur', sector: 'Others', schemes: ['AMRUT 2.0'], aa: 4.2, target: early('Other', 'Not Started'), delay: -300 },

  // Tender, active: three at every sub-stage (24)
  { name: 'Patna Bankipur Kadamkuan Drainage Upgrade', division: 'Patna Bankipur', sector: 'SWD', schemes: ['AMRUT 2.0'], aa: 38.4, target: tender(0), delay: -120 },
  { name: 'Arrah Water Supply Distribution Zone-4', division: 'Bhojpur', city: 'Arrah', sector: 'Water Supply', schemes: ['AMRUT 2.0'], aa: 52.7, target: tender(0, { noNit: true }), delay: -150 },
  { name: 'Jamui Sewerage Network Phase-I', division: 'Jamui', sector: 'Sewerage', schemes: ['SAAT NISHCHAY'], aa: 88.3, target: tender(0), delay: 20 },
  { name: 'Muzaffarpur Brahmpura Drain Remodelling', division: 'Muzaffarpur', sector: 'SWD', schemes: ['AMRUT 2.0'], aa: 41.9, target: tender(1), delay: -60 },
  { name: 'Bhabua Electric Crematorium', division: 'Kaimur', city: 'Bhabua', sector: 'Crematorium', schemes: ['SAAT NISHCHAY'], aa: 7.6, target: tender(1), delay: 45 },
  { name: 'Lakhisarai Water Supply Augmentation Phase-II', division: 'Lakhisarai', sector: 'Water Supply', schemes: ['STATE FUNDED'], aa: 29.4, target: tender(1), delay: 75 },
  { name: 'Gaya Vishnupad Electric Crematorium', division: 'Gaya', sector: 'Crematorium', schemes: ['SAAT NISHCHAY'], aa: 11.2, target: tender(2), delay: -30 },
  { name: 'Begusarai Sewerage Network & STP Phase-II', division: 'Begusarai', sector: 'Sewerage', schemes: ['Namami Gange'], aa: 186.5, target: tender(2), delay: 120 },
  { name: 'Madhepura Pond Rejuvenation Cluster', division: 'Madhepura', sector: 'Others', schemes: ['AMRUT 2.0'], aa: 12.8, target: tender(2), delay: 200 },
  { name: 'Patna Bankipur Rajendra Nagar Sewer Rehabilitation', division: 'Patna Bankipur', sector: 'Sewerage', schemes: ['AMRUT 1.0'], aa: 73.6, target: tender(3), delay: 45 },
  { name: 'Katihar Water Supply Scheme Phase-II', division: 'Katihar', sector: 'Water Supply', schemes: ['AMRUT 2.0'], aa: 66.1, target: tender(3), delay: 400 },
  { name: 'Supaul Storm Water Drainage Phase-I', division: 'Supaul', sector: 'SWD', schemes: ['SAAT NISHCHAY'], aa: 33.7, target: tender(3), delay: -20 },
  { name: 'Hajipur Water Supply Distribution Network', division: 'Vaishali', sector: 'Water Supply', schemes: ['AMRUT 2.0'], aa: 58.9, target: tender(4), delay: 75 },
  { name: 'Siwan Daha Ghat Electric Crematorium', division: 'Siwaan', city: 'Siwan', sector: 'Crematorium', schemes: ['SAAT NISHCHAY'], aa: 6.9, target: tender(4), delay: 550 },
  { name: 'Aurangabad Storm Water Drainage Phase-I', division: 'Aurangabad', sector: 'SWD', schemes: ['STATE FUNDED'], aa: 27.3, target: tender(4), delay: 20 },
  { name: 'Bihar Sharif Sewerage Network Phase-II', division: 'Nalanda', city: 'Bihar Sharif', sector: 'Sewerage', schemes: ['AMRUT 1.0'], aa: 142.8, target: tender(5), delay: -75 },
  { name: 'Saharsa Matsyaganda Lake Development', division: 'Saharsa', sector: 'Others', schemes: ['Pragati Yatra'], aa: 18.6, target: tender(5), delay: 120 },
  { name: 'Nawada Water Supply Augmentation Phase-II', division: 'Nawada', sector: 'Water Supply', schemes: ['AMRUT 2.0'], aa: 39.5, target: tender(5), delay: 200 },
  { name: 'Darbhanga Sewerage Network Zone-1', division: 'Darbhanga', sector: 'Sewerage', schemes: ['AMRUT 2.0'], aa: 118.4, target: tender(6), delay: -40 },
  { name: 'Banka Water Supply Scheme Phase-II', division: 'Banka', sector: 'Water Supply', schemes: ['STATE FUNDED'], aa: 24.6, target: tender(6), delay: 400 },
  { name: 'Madhubani Drainage Network Phase-I', division: 'Madhubani', sector: 'SWD', schemes: ['SAAT NISHCHAY'], aa: 31.2, target: tender(6), delay: 45 },
  { name: 'Patna City Mangal Talab Ghat Development', division: 'Patna City', sector: 'Others', schemes: ['Patna Smart City'], aa: 21.4, target: tender(7), delay: -200 },
  { name: 'Purnea Sewerage Network Phase-I', division: 'Purnea', sector: 'Sewerage', schemes: ['AMRUT 2.0'], aa: 96.8, target: tender(7), delay: 20 },
  { name: 'Sheikhpura Storm Water Drainage', division: 'Sheikhpura', sector: 'SWD', schemes: ['STATE FUNDED'], aa: 14.9, target: tender(7), delay: 75 },

  // Tender, archived (3 completed tenders) and re-tendered (2)
  { name: 'Bhagalpur Sewerage Network Zone-3', division: 'Bhagalpur', sector: 'Sewerage', schemes: ['Namami Gange'], aa: 164.2, target: tender(7, { archive: 'archive' }), delay: -500 },
  { name: 'Jehanabad Water Supply Distribution Zone-2', division: 'Jehanabad', sector: 'Water Supply', schemes: ['AMRUT 2.0'], aa: 28.7, target: tender(7, { archive: 'archive' }), delay: -420 },
  { name: 'Araria Storm Water Drainage Phase-I', division: 'Araria', sector: 'SWD', schemes: ['SAAT NISHCHAY'], aa: 26.1, target: tender(7, { archive: 'archive' }), delay: -380 },
  { name: 'Gopalganj Electric Crematorium', division: 'Goplaganj', city: 'Gopalganj', sector: 'Crematorium', schemes: ['SAAT NISHCHAY'], aa: 6.4, target: tender(2, { archive: 'retender' }), delay: 60 },
  { name: 'Khagaria Water Supply Scheme Phase-II', division: 'Khagaria', sector: 'Water Supply', schemes: ['STATE FUNDED'], aa: 34.8, target: tender(3, { archive: 'retender' }), delay: 150 },

  // MMSVY — Tender Dashboard only (9)
  { name: 'Bakhtiyarpur Community Hall & Library', division: 'Patna East', city: 'Bakhtiyarpur', sector: 'Others', schemes: [MMSVY], aa: 4.6, target: tender(0), delay: -100 },
  { name: 'Barh Vending Zone & Urban Haat', division: 'Patna East', city: 'Barh', sector: 'Others', schemes: [MMSVY], aa: 5.9, target: tender(0), delay: 45 },
  { name: 'Dumraon Town Park Development', division: 'Buxar', city: 'Dumraon', sector: 'Others', schemes: [MMSVY], aa: 3.8, target: tender(1), delay: -50 },
  { name: 'Jhanjharpur Drain & Road Improvement', division: 'Madhubani', city: 'Jhanjharpur', sector: 'SWD', schemes: [MMSVY], aa: 7.2, target: tender(2), delay: 120 },
  { name: 'Raxaul Ward Drainage Works', division: 'East Champaran', city: 'Raxaul', sector: 'SWD', schemes: [MMSVY], aa: 6.3, target: tender(3), delay: 20 },
  { name: 'Narkatiaganj Crematorium & Ghat', division: 'West Champaran', city: 'Narkatiaganj', sector: 'Crematorium', schemes: [MMSVY], aa: 4.1, target: tender(4), delay: 200 },
  { name: 'Mokama Water Kiosks & Pipeline Extension', division: 'Patna Azimabad', city: 'Mokama', sector: 'Water Supply', schemes: [MMSVY], aa: 5.4, target: tender(5), delay: -30 },
  { name: 'Forbesganj Town Hall Renovation', division: 'Araria', city: 'Forbesganj', sector: 'Others', schemes: [MMSVY], aa: 3.2, target: tender(6), delay: 75 },
  { name: 'Sonepur Mela Ground Drainage', division: 'Saran', city: 'Sonepur', sector: 'SWD', schemes: [MMSVY], aa: 6.8, target: tender(7), delay: -15 },

  // Construction — In Progress (14)
  { name: 'Patna Bankipur Sewerage Network Zone-B', division: 'Patna Bankipur', sector: 'Sewerage', schemes: ['Namami Gange'], aa: 312.6, target: build('In Progress'), delay: -240 },
  { name: 'Muzaffarpur Water Supply Scheme Phase-II', division: 'Muzaffarpur', sector: 'Water Supply', schemes: ['AMRUT 1.0'], aa: 124.5, target: build('In Progress'), delay: -150 },
  { name: 'Hajipur Storm Water Drainage Phase-I', division: 'Vaishali', sector: 'SWD', schemes: ['SAAT NISHCHAY'], aa: 47.3, target: build('In Progress'), delay: 60 },
  { name: 'Gaya Water Supply Distribution Network', division: 'Gaya', sector: 'Water Supply', schemes: ['AMRUT 1.0'], aa: 98.2, target: build('In Progress'), delay: -90 },
  { name: 'Munger Sewerage Network & STP', division: 'Munger', sector: 'Sewerage', schemes: ['Namami Gange'], aa: 226.4, target: build('In Progress'), delay: 30 },
  { name: 'Buxar Charitravan Electric Crematorium', division: 'Buxar', sector: 'Crematorium', schemes: ['Namami Gange'], aa: 9.4, target: build('In Progress'), delay: -45 },
  { name: 'Chhapra Storm Water Drainage Network', division: 'Saran', city: 'Chhapra', sector: 'SWD', schemes: ['AMRUT 2.0'], aa: 58.6, target: build('In Progress'), delay: -300 },
  { name: 'Patna Kankarbagh Sewer Rehabilitation', division: 'Patna Kankarbagh', sector: 'Sewerage', schemes: ['AMRUT 1.0'], aa: 84.7, target: build('In Progress'), delay: 90 },
  { name: 'Sasaram Sewerage Network Phase-I', division: 'Rohtas', city: 'Sasaram', sector: 'Sewerage', schemes: ['SAAT NISHCHAY'], aa: 102.3, target: build('In Progress'), delay: -400 },
  { name: 'Bettiah Water Supply Augmentation', division: 'West Champaran', city: 'Bettiah', sector: 'Water Supply', schemes: ['AMRUT 2.0'], aa: 44.9, target: build('In Progress'), delay: -200 },
  { name: 'Samastipur Sewerage Network Phase-I', division: 'Smastipur', city: 'Samastipur', sector: 'Sewerage', schemes: ['AMRUT 2.0'], aa: 131.8, target: build('In Progress'), delay: -500 },
  { name: 'Danapur Riverfront Promenade', division: 'Patna West', city: 'Danapur', sector: 'Others', schemes: ['Patna Smart City'], aa: 36.5, target: build('In Progress'), delay: -120 },
  { name: 'Bhagalpur Water Supply Scheme Phase-II', division: 'Bhagalpur', sector: 'Water Supply', schemes: ['AMRUT 1.0'], aa: 156.9, target: build('In Progress'), delay: -60 },
  { name: 'Sitamarhi Storm Water Drainage Phase-I', division: 'Sitamarahi', city: 'Sitamarhi', sector: 'SWD', schemes: ['SAAT NISHCHAY'], aa: 29.8, target: build('In Progress'), delay: -30 },
  // Construction — Delayed (6)
  { name: 'Patna Bankipur Water Supply Zone-C', division: 'Patna Bankipur', sector: 'Water Supply', schemes: ['AMRUT 1.0'], aa: 67.3, target: build('Delayed'), delay: 200 },
  { name: 'Darbhanga Water Supply Scheme Phase-I', division: 'Darbhanga', sector: 'Water Supply', schemes: ['AMRUT 1.0'], aa: 88.6, target: build('Delayed'), delay: 400 },
  { name: 'Motihari Sewerage Network Phase-I', division: 'East Champaran', city: 'Motihari', sector: 'Sewerage', schemes: ['SAAT NISHCHAY'], aa: 119.4, target: build('Delayed'), delay: 550 },
  { name: 'Purnea Storm Water Drainage Phase-II', division: 'Purnea', sector: 'SWD', schemes: ['AMRUT 2.0'], aa: 42.7, target: build('Delayed'), delay: 120 },
  { name: 'Arwal Water Supply Scheme', division: 'Arwal', sector: 'Water Supply', schemes: ['STATE FUNDED'], aa: 18.9, target: build('Delayed'), delay: 45 },
  { name: 'Kishanganj Storm Water Drainage', division: 'Kishanganj', sector: 'SWD', schemes: ['SAAT NISHCHAY'], aa: 23.6, target: build('Delayed'), delay: 75 },
  // Construction — On Hold (3)
  { name: 'Patna Azimabad Gulzarbagh Drain Covering', division: 'Patna Azimabad', sector: 'SWD', schemes: ['Patna Smart City'], aa: 32.4, target: build('On Hold'), delay: 150 },
  { name: 'Pawapuri Crematorium & Ghat', division: 'Nalanda', city: 'Pawapuri', sector: 'Crematorium', schemes: ['SAAT NISHCHAY'], aa: 5.7, target: build('On Hold'), delay: -60 },
  { name: 'Barauni Water Supply Scheme', division: 'Begusarai', city: 'Barauni', sector: 'Water Supply', schemes: ['AMRUT 2.0'], aa: 46.3, target: build('On Hold'), delay: 300 },
  // Construction — Not Started (3, recently awarded)
  { name: 'Patna Patliputra Smart Road & Utility Duct', division: 'Patna Patliputra', sector: 'Others', schemes: ['Patna Smart City'], aa: 54.2, target: build('Not Started'), delay: -540 },
  { name: 'Lalganj Electric Crematorium', division: 'Vaishali', city: 'Lalganj', sector: 'Crematorium', schemes: ['SAAT NISHCHAY'], aa: 6.2, target: build('Not Started'), delay: -330 },
  { name: 'Saharsa Water Supply Scheme Phase-II', division: 'Saharsa', sector: 'Water Supply', schemes: ['AMRUT 2.0'], aa: 37.8, target: build('Not Started'), delay: -450 },

  // Construction — Completed (3)
  { name: 'Gaya Manpur Water Treatment Plant 30 MLD', division: 'Gaya', sector: 'Water Supply', schemes: ['AMRUT 1.0'], aa: 78.4, target: build('Completed'), delay: 300 },
  { name: 'Muzaffarpur Sikandarpur Electric Crematorium', division: 'Muzaffarpur', sector: 'Crematorium', schemes: ['Namami Gange'], aa: 8.7, target: build('Completed'), delay: 120 },
  { name: 'Jehanabad Storm Water Drainage Phase-I', division: 'Jehanabad', sector: 'SWD', schemes: ['SAAT NISHCHAY'], aa: 19.6, target: build('Completed'), delay: 60 },

  // O&M (9)
  { name: 'Patna Bankipur Sewage Treatment Plant 60 MLD', division: 'Patna Bankipur', sector: 'Sewerage', schemes: ['Namami Gange'], aa: 245.3, target: om('Ongoing') },
  { name: 'Hajipur Water Supply Scheme Phase-I', division: 'Vaishali', sector: 'Water Supply', schemes: ['AMRUT 1.0'], aa: 62.1, target: om('Ongoing') },
  { name: 'Arrah Electric Crematorium', division: 'Bhojpur', city: 'Arrah', sector: 'Crematorium', schemes: ['SAAT NISHCHAY'], aa: 6.8, target: om('Ongoing') },
  { name: 'Munger Water Supply Scheme Phase-I', division: 'Munger', sector: 'Water Supply', schemes: ['AMRUT 1.0'], aa: 71.5, target: om('Expiring Soon') },
  { name: 'Sonepur Electric Crematorium', division: 'Saran', city: 'Sonepur', sector: 'Crematorium', schemes: ['Namami Gange'], aa: 7.9, target: om('Expiring Soon') },
  { name: 'Nawada Water Supply Scheme Phase-I', division: 'Nawada', sector: 'Water Supply', schemes: ['AMRUT 1.0'], aa: 33.6, target: om('Expired') },
  { name: 'Patna Nutan Rajdhani Water Supply Zone', division: 'Patna Nutan', sector: 'Water Supply', schemes: ['AMRUT 1.0'], aa: 58.2, target: om('Handed Over to ULB') },
  { name: 'Khagaria Electric Crematorium', division: 'Khagaria', sector: 'Crematorium', schemes: ['SAAT NISHCHAY'], aa: 5.9, target: om('Handed Over to ULB') },
  { name: 'Fatuha Sewerage Network & STP', division: 'Patna East', city: 'Fatuha', sector: 'Sewerage', schemes: ['Namami Gange'], aa: 98.7, target: om('Not Started') },
];

/* ------------------------------------------------------------------ */
/* Reference values                                                    */
/* ------------------------------------------------------------------ */

const TOWN_OF: Record<string, string> = {
  Bhojpur: 'Arrah',
  Kaimur: 'Bhabua',
  Rohtas: 'Sasaram',
  Nalanda: 'Bihar Sharif',
  Goplaganj: 'Gopalganj',
  Smastipur: 'Samastipur',
  Sitamarahi: 'Sitamarhi',
  Siwaan: 'Siwan',
  'West Champaran': 'Bettiah',
  'East Champaran': 'Motihari',
  Saran: 'Chhapra',
  Vaishali: 'Hajipur',
};
const townOf = (e: Entry): string => e.city ?? (e.division.startsWith('Patna ') ? 'Patna' : (TOWN_OF[e.division] ?? e.division));

const CONTRACTORS = [
  'Ganga Infra Projects Pvt. Ltd.',
  'Magadh Buildcon Pvt. Ltd.',
  'Mithila Waterworks LLP',
  'Kosi Hydro Engineers',
  'Vaishali Urban Infra Pvt. Ltd.',
  'Champaran Constructions',
  'Sone Valley Builders',
  'Bodhi Pipeline Works',
  'Patliputra Civil Engineers',
  'Anga Infratech Pvt. Ltd.',
].map((c) => `${c}${SUFFIX}`);
const PDS = ['Sh. Anil Kumar', 'Sh. Rajesh Ranjan', 'Smt. Nidhi Singh', 'Sh. Manoj Verma', 'Sh. Pankaj Kumar', 'Smt. Ritu Raj'];
const BANKS = ['State Bank of India', 'Punjab National Bank', 'Bank of Baroda', 'Canara Bank', 'Union Bank of India', 'Indian Bank', 'UCO Bank'];
const INSURERS = [
  'The New India Assurance Co. Ltd.',
  'United India Insurance Co. Ltd.',
  'National Insurance Co. Ltd.',
  'The Oriental Insurance Co. Ltd.',
];
const UDHD = 'Urban Development & Housing Department, Govt. of Bihar';
const NMCG = 'National Mission for Clean Ganga (NMCG)';
const MOHUA = 'Ministry of Housing & Urban Affairs, Govt. of India';

const deptOf = (e: Entry): string =>
  e.schemes.includes('Namami Gange') ? NMCG : e.schemes.some((s) => s.startsWith('AMRUT') || s === 'Patna Smart City') ? MOHUA : UDHD;

const SCOPE: Record<SectorName, { work: string; scope: string; milestones: string[] }> = {
  Sewerage: {
    work: 'Laying of trunk and lateral sewers, sewage pumping stations, STP and house service connections',
    scope: 'Sewer network, pumping stations, STP, house connections',
    milestones: ['Survey & design approval', 'Trunk & lateral sewer laying', 'Pumping station civil works', 'STP civil, mechanical & electrical works', 'House connections & trial run'],
  },
  'Water Supply': {
    work: 'Tube wells / intake, rising and distribution mains, elevated service reservoirs and metered house connections',
    scope: 'Production wells, rising main, distribution network, ESRs, house connections',
    milestones: ['Survey & design approval', 'Tube wells & intake works', 'Rising & distribution mains', 'Elevated service reservoirs', 'House connections & commissioning'],
  },
  SWD: {
    work: 'RCC storm water drains, culverts, outfall structures and a drainage pumping station',
    scope: 'Main and branch drains, culverts, outfalls, pumping station',
    milestones: ['Survey & design approval', 'Main drain construction', 'Branch drains & culverts', 'Outfall & pumping station', 'Desilting & handover'],
  },
  Crematorium: {
    work: 'Electric / gas crematorium building, furnaces, chimney, waiting hall and approach road',
    scope: 'Crematorium building, furnaces, utilities, landscaping',
    milestones: ['Design & statutory approvals', 'Civil structure', 'Furnace & electrical installation', 'Landscaping & utilities', 'Trial run & handover'],
  },
  Others: {
    work: 'Site development, civil and finishing works, utilities, landscaping and public amenities',
    scope: 'Site development, structures, utilities, landscaping',
    milestones: ['Design & approvals', 'Site development', 'Main structures', 'Finishing & services', 'Handover'],
  },
};
const MILESTONE_WEIGHTS = [10, 30, 25, 25, 10];
const MILESTONE_POINTS = [0.1, 0.45, 0.7, 0.9, 1];

/** Remarks by colour band (frontend lib/remarkTone.ts). */
const REMARKS = {
  critical: [
    'Work halted at the pumping station site due to a land dispute; matter sub judice.',
    'Encroachment on the drain alignment near Ward 14 is blocking the outfall work.',
    'Show cause notice issued to the contractor for no progress in the last two months.',
    'Contractor has not submitted the revised work programme despite reminders.',
  ],
  attention: [
    'Utility shifting of BSPHCL poles awaited; escalated to the Chief Engineer.',
    'Land acquisition for the STP site is with the District Collector.',
    'Awaiting Railways NOC for the pipeline crossing at km 3.2.',
    'Slow progress on house service connections; labour shortfall at site.',
    'Delayed supply of DI pipes by the manufacturer; reminder sent.',
  ],
  process: [
    'Bid evaluation by the Tender Evaluation Committee under way.',
    'Revised estimate under review at headquarters.',
    'Pre-bid meeting scheduled; bidder queries being compiled.',
    'Approval of the Tender Committee pending.',
    'Third RA bill submitted for verification.',
  ],
  clear: [
    'No outstanding issues; work on track as per the approved programme.',
    'All site hindrances resolved; quality audit satisfactory.',
  ],
  neutral: [
    'Contractor mobilised additional manpower and machinery this month.',
    'Site inspection by the Managing Director held on the 12th.',
    'Joint measurement with the ULB engineer carried out.',
  ],
} as const;
type Tone = keyof typeof REMARKS;

/**
 * PBG / insurance expiry, days from today. Most are comfortably valid; about
 * one in six falls inside the 30-day alert window and one in ten has lapsed,
 * so the alert lists hold a handful of rows, not half the register.
 */
const PBG_OFFSETS = [-40, 3, 150, 400, 240, 12, 600, 90, 365, -8, 800, 180, 28, 500, 270, 45, 700, 120, 330, 550];
const INS_OFFSETS = [5, 200, -15, 365, 120, 25, 500, 300, 60, 450, 9, 240, 700, -60, 180, 400, 330];

/* ------------------------------------------------------------------ */
/* Field values for one project                                        */
/* ------------------------------------------------------------------ */

type Fields = Record<string, unknown>;

interface Plan {
  entry: Entry;
  rng: Rng;
  /** Index among projects that hold a contract, for the expiry spread. */
  contractIndex: number | null;
  create: Fields;
  /** Basic Info + Contract & Security — written by an Admin. */
  fixed: Fields;
  /** Progress, dates, remarks, MPR, O&M — written by the division's PD where there is one. */
  variable: Fields;
  /** Construction start (appointed date) when there is a contract. */
  appointed: string | null;
  plannedEnd: string | null;
  physical: number;
  agreement: number | null;
  /** Payments to the contractor so far (₹ Cr) — the project's Total Payments; Funds & UC pays out the same. */
  financialCr: number | null;
  /** Cumulative fund received (₹ Cr) — the MPR figure; Funds & UC holds the same with BUIDCo. */
  fundReceivedCr: number | null;
  nitDate: string | null;
}

const tenderIndex = (e: Entry): number | null => (e.target.stage === 'Tender' ? e.target.sub : null);
const isExecuted = (e: Entry): boolean => e.target.stage === 'Construction' || e.target.stage === 'O&M';
/** Tender reached at least this sub-stage (0 = NIT Published … 7 = Work Order Issued), or the work is under way. */
const reached = (e: Entry, sub: number): boolean => isExecuted(e) || (e.target.stage === 'Tender' && e.target.sub >= sub);
/** Holds a performance guarantee: submitted before the agreement is signed. */
const hasContract = (e: Entry): boolean => reached(e, 6);

function toneFor(e: Entry, i: number): Tone | null {
  const t = e.target;
  if (t.stage === 'O&M') return i % 3 === 0 ? 'clear' : null;
  if (t.stage === 'Construction') {
    if (t.status === 'Completed') return 'clear';
    if (t.status === 'Delayed') return i % 2 === 0 ? 'critical' : 'attention';
    if (t.status === 'On Hold') return 'critical';
    if (t.status === 'Not Started') return 'attention';
    return (['clear', 'attention', 'process', 'neutral', 'critical'] as const)[i % 5]!;
  }
  if (t.stage === 'Tender') return i % 4 === 3 ? 'attention' : i % 4 === 1 ? null : 'process';
  return i % 2 === 0 ? 'process' : 'neutral';
}

function planFor(entry: Entry, index: number, contractIndex: number | null, ids: Lookups): Plan {
  const rng = rngFor(entry.name);
  const t = entry.target;
  const town = townOf(entry);
  const sub = tenderIndex(entry);
  // The contractor is known from the Letter of Acceptance onwards.
  const contractor = reached(entry, 5) ? rng.pick(CONTRACTORS) : null;

  // Timeline: the planned end comes from `delay`; executed works started
  // 12-36 months before it, tenders were published before that.
  const durationMonths = entry.aa < 10 ? 12 : entry.aa < 50 ? 18 : entry.aa < 120 ? 24 : 30;
  let plannedEnd: string | null = entry.delay === undefined ? null : ago(entry.delay);
  let appointed: string | null = null;
  let omStart: string | null = null;
  let omEnd: string | null = null;
  let omMonths = 60;
  if (t.stage === 'O&M') {
    omMonths = entry.sector === 'Crematorium' ? 36 : 60;
    const startFor: Record<OmTarget, () => string> = {
      Ongoing: () => ago(rng.int(180, 700)),
      'Expiring Soon': () => addDays(addMonths(TODAY, -omMonths), rng.int(10, 26)),
      Expired: () => addDays(addMonths(TODAY, -omMonths), -rng.int(15, 40)),
      'Handed Over to ULB': () => addDays(addMonths(TODAY, -omMonths), -rng.int(90, 150)),
      'Not Started': () => addDays(TODAY, rng.int(20, 35)),
    };
    omStart = startFor[t.om]();
    omEnd = addDays(addMonths(omStart, omMonths), -1);
    plannedEnd = addDays(omStart, -rng.int(20, 60));
  }
  if (isExecuted(entry) && plannedEnd) {
    appointed = addMonths(plannedEnd, -durationMonths);
    if (t.stage === 'Construction' && t.status === 'Not Started') appointed = ago(rng.int(10, 40));
    else if (t.stage === 'Construction' && daysFrom(appointed, TODAY) < 120) appointed = ago(rng.int(120, 200));
  }
  if (t.stage === 'Tender' && sub !== null && sub >= 6 && plannedEnd) {
    // Agreement being signed / work order just issued: work starts now.
    appointed = sub === 7 ? ago(rng.int(3, 20)) : null;
  }

  // NIT published before the tender reached its sub-stage (later stage → older NIT).
  let nitDate: string | null = null;
  if (sub !== null) nitDate = ago(8 + sub * 24 + rng.int(0, 12));
  if (isExecuted(entry) && appointed) nitDate = addDays(appointed, -rng.int(150, 210));
  if (t.stage === 'Tender' && t.noNit) nitDate = null;
  const yr = nitDate ? parts(nitDate)[0] : parts(TODAY)[0];
  const nitNumber = nitDate ? `BUIDCo/NIT-${String(rng.int(11, 98))}/${yr}-${String((yr + 1) % 100).padStart(2, '0')}` : null;

  // Money and progress.
  const aa = entry.aa;
  const agreement = reached(entry, 5) ? r2(aa * rng.between(0.86, 1.03)) : null;
  let scheduled = 0;
  if (appointed && plannedEnd) scheduled = clamp((daysFrom(appointed, TODAY) / Math.max(1, daysFrom(appointed, plannedEnd))) * 100, 0, 100);
  let physical = 0;
  if (t.stage === 'Construction') {
    physical = {
      'Not Started': 0,
      'In Progress': clamp(scheduled * rng.between(0.82, 1.04), 6, 96),
      Delayed: rng.between(52, 84),
      'On Hold': rng.between(18, 46),
      Completed: 100,
    }[t.status];
  } else if (t.stage === 'O&M') physical = 100;
  physical = r1(physical);
  const financialPct = t.stage === 'O&M' || (t.stage === 'Construction' && t.status === 'Completed') ? r1(rng.between(96, 100)) : r1(physical * rng.between(0.78, 0.95));
  const financialCr = agreement ? r2((agreement * financialPct) / 100) : null;

  const brief = `DEMO RECORD — fictitious data for demonstrating the BUIDCo dashboard. ${SCOPE[entry.sector].work} at ${town}; AA Rs. ${aa} Cr.`;
  const sanctionDate = nitDate ? addDays(nitDate, -rng.int(60, 150)) : t.stage === 'Conceptualisation' ? null : ago(rng.int(60, 300));

  const create: Fields = {
    projectName: `${entry.name}${SUFFIX}`,
    sectorId: ids.sectorId(entry.sector),
    divisionId: ids.divisionId(entry.division),
    schemes: entry.schemes.map((s) => ids.schemeId(s)),
    city: town,
    pd: rng.pick(PDS),
    mainWork: SCOPE[entry.sector].work,
    contractType: entry.name.startsWith('Third-party') || entry.name.startsWith('GIS ') ? 'Service Contract' : t.stage === 'O&M' ? 'O&M Contract' : entry.sector === 'Others' && t.stage === 'Conceptualisation' ? 'Others' : 'Work Contract',
    sponsoringDept: deptOf(entry),
    implementingAgency: 'BUIDCo',
    sanctionDate,
    projectBrief: brief,
    priority: aa >= 100 ? 'High' : aa >= 30 ? 'Medium' : t.stage === 'Conceptualisation' ? 'N/A' : 'Low',
    status: t.stage === 'Conceptualisation' || t.stage === 'Design' || t.stage === 'Other' ? t.status : 'Not Started',
    projectStageV2: t.stage === 'Conceptualisation' || t.stage === 'Design' || t.stage === 'Other' ? t.stage : 'Tender',
    aaAmountCr: t.stage === 'Conceptualisation' ? null : aa,
    sanctionedCostCr: t.stage === 'Conceptualisation' ? null : aa,
    plannedEndDate: plannedEnd,
    geoTaggingUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${town}, Bihar`)}`,
    ...(nitDate ? { nitNumber, nitDate } : {}),
  };

  const fixed: Fields = {};
  if (physical > 0) {
    fixed.physicalWorkProgressNote =
      physical >= 100 ? 'All components completed and commissioned.' : `${SCOPE[entry.sector].milestones[physical < 35 ? 1 : physical < 65 ? 2 : 3]} in progress.`;
  }
  if (contractor) {
    fixed.contractor = contractor;
    // The successful bidder's EMD, kept on record from the LoA.
    Object.assign(fixed, {
      emdAmountCr: r2(Math.min(aa * 0.02, 2.5)),
      emdRefNumber: `EMD/${rng.int(100000, 999999)}`,
      emdDate: nitDate ? addDays(nitDate, rng.int(18, 30)) : null,
    });
  }
  if (contractor && hasContract(entry)) {
    const pbgOffset = PBG_OFFSETS[(contractIndex ?? 0) % PBG_OFFSETS.length]!;
    const insOffset = INS_OFFSETS[((contractIndex ?? 0) * 5 + 3) % INS_OFFSETS.length]!;
    const agreementDate = appointed ? addDays(appointed, -rng.int(7, 21)) : ago(rng.int(2, 10));
    const signed = reached(entry, 7);
    const bank = rng.pick(BANKS);
    Object.assign(fixed, {
      // At Agreement Signing the agreement is not signed yet.
      agreementNumber: signed ? `BUIDCo/AGR/${parts(agreementDate)[0]}/${rng.int(101, 989)}` : null,
      agreementDate: signed ? agreementDate : null,
      appointedDate: appointed,
      contractValueCr: agreement,
      pbgNumber: `PBG/${bank.split(' ').map((w) => w[0]).join('')}/${rng.int(10000, 99999)}`,
      pbgAmountCr: agreement ? r2(agreement * 0.05) : null,
      pbgExpiryDate: addDays(TODAY, pbgOffset),
      pbgIssuingBank: bank,
    });
    if (signed) {
      const insStart = appointed ?? agreementDate;
      // A policy cannot end before it starts (CHECK project_insurance_dates_check):
      // a recently started work is covered for its construction period instead.
      let insExpiry = addDays(TODAY, insOffset);
      if (daysFrom(insStart, insExpiry) < 90) insExpiry = addMonths(insStart, durationMonths + 12);
      Object.assign(fixed, {
        insurancePolicyNo: `CAR/${rng.int(1000000, 9999999)}`,
        insurer: rng.pick(INSURERS),
        insuredAmountCr: agreement,
        insuranceStartDate: insStart,
        insuranceExpiryDate: insExpiry,
      });
    }
    if (isExecuted(entry) && agreement && physical > 0) {
      const mob = r2(agreement * 0.05);
      const recovered = r2(Math.min(mob, mob * (physical / 80)));
      const payments = financialCr ?? 0;
      Object.assign(fixed, {
        mobAdvanceIssuedCr: mob,
        mobAdvanceRecoveredCr: recovered,
        advanceOutstandingCr: r2(mob - recovered),
        retentionMoneyHeldCr: r2(payments * 0.05),
        totalPaymentsCr: payments,
        lastPaymentDate: ago(t.stage === 'O&M' ? rng.int(20, 90) : rng.int(5, 40)),
        lastRaBillNo: `RA-${String(Math.max(1, Math.round(physical / 8))).padStart(2, '0')}${physical >= 100 ? ' (Final)' : ''}`,
      });
    }
  }

  const tone = toneFor(entry, index);
  const variable: Fields = {
    remark: tone ? rng.pick(REMARKS[tone]) : null,
  };
  if (agreement) variable.agreementAmountCr = agreement;
  // Revised AA on some long-running works (cost escalation / added scope).
  if ((t.stage === 'Construction' && t.status === 'Delayed' && index % 2 === 0) || (t.stage === 'O&M' && index % 4 === 0)) {
    variable.revisedAaAmountCr = r2(aa * rng.between(1.06, 1.15));
  }
  if (t.stage === 'Construction' || t.stage === 'O&M') {
    Object.assign(variable, {
      physicalProgressPct: physical,
      financialProgressPct: agreement ? financialPct : null,
      financialProgressCr: financialCr,
      scheduledProgressPct: r1(scheduled),
    });
  }
  if (t.stage === 'Construction' && (t.status === 'Delayed' || t.status === 'On Hold' || (t.status === 'In Progress' && (entry.delay ?? 0) > 0))) {
    const stuck = rng.pick(['District Administration', 'BSPHCL (power utility)', 'East Central Railway', 'Forest Department', 'Urban Local Body', 'Road Construction Department']);
    const expected = addDays(TODAY, rng.int(90, 300));
    Object.assign(variable, {
      delayReason: t.status === 'On Hold' ? `Work suspended pending clearance from ${stuck}.` : `Hindrance-free land and utility clearances received late from ${stuck}.`,
      deptStuckAt: stuck,
      expectedCompletionDate: expected,
      expectedCompletionRaw: `${monthLabel(expected)} (revised)`,
    });
  }
  if (t.stage === 'Construction' && t.status === 'Completed' && plannedEnd) {
    variable.expectedCompletionDate = addDays(plannedEnd, rng.int(-20, 40));
  }
  if (t.stage === 'O&M' || (t.stage === 'Construction' && t.status === 'Completed' && entry.sector === 'Water Supply')) {
    const start = omStart ?? addDays(TODAY, rng.int(30, 50));
    Object.assign(variable, {
      omApplicable: true,
      omStartDate: start,
      omPeriodMonths: omMonths,
      omEndDate: omEnd ?? addDays(addMonths(start, omMonths), -1),
      omAgency: contractor,
      omStatusOverride: t.stage === 'O&M' && t.om === 'Handed Over to ULB' ? 'Handed Over to ULB' : null,
      omRemarks:
        t.stage === 'O&M' && t.om === 'Handed Over to ULB'
          ? `O&M period over; assets handed over to the ${town} urban local body.`
          : 'Operation & maintenance by the contractor, with monthly performance reports.',
    });
  }
  if (isExecuted(entry) && physical > 0) {
    const prev = r1(Math.max(0, physical - (t.stage === 'Construction' && t.status === 'In Progress' ? rng.between(1.5, 4.5) : 0)));
    const central = financialCr ? r2(financialCr * (entry.schemes.includes('Namami Gange') ? 0.7 : entry.schemes.some((s) => s.startsWith('AMRUT')) ? 0.5 : 0)) : 0;
    Object.assign(variable, {
      mprMonth: monthLabel(monthStart(TODAY, 1)),
      fundReceivedCr: financialCr ? r2(financialCr * rng.between(1.02, 1.15)) : null,
      expenditureCentralRaw: String(central),
      expenditureStateRaw: String(r2((financialCr ?? 0) - central)),
      manpowerEngagedRaw: physical >= 100 ? '12 (O&M staff)' : `${rng.int(40, 260)} (skilled ${rng.int(10, 40)})`,
      mainComponentScope: SCOPE[entry.sector].scope,
      progressPrevMonthRaw: String(prev),
      progressThisMonthRaw: String(physical),
      mprRemark: physical >= 100 ? 'Completed; under O&M.' : t.stage === 'Construction' && t.status === 'On Hold' ? 'No work this month.' : 'Progress as per monthly programme.',
    });
  }

  const fundReceivedCr = typeof variable.fundReceivedCr === 'number' ? variable.fundReceivedCr : null;
  return { entry, rng, contractIndex, create, fixed, variable, appointed, plannedEnd, physical, agreement, financialCr, fundReceivedCr, nitDate };
}

/* ------------------------------------------------------------------ */
/* Lookups                                                             */
/* ------------------------------------------------------------------ */

interface Lookups {
  divisionId(name: string): number;
  sectorId(name: string): number;
  schemeId(name: string): number;
}

async function loadLookups(): Promise<Lookups> {
  const [divs, secs, schs] = await Promise.all([
    db.select().from(division),
    db.select().from(sector),
    db.select().from(scheme),
  ]);
  const finder = <T>(rows: T[], key: keyof T, id: keyof T, kind: string) => (name: string): number => {
    const hit = rows.find((r) => r[key] === name);
    if (!hit) throw new Error(`${SCRIPT}: ${kind} "${name}" not found — run the migrations on this database first.`);
    return hit[id] as number;
  };
  return {
    divisionId: finder(divs, 'divisionName', 'divisionId', 'division'),
    sectorId: finder(secs, 'sectorName', 'sectorId', 'sector'),
    schemeId: finder(schs, 'schemeName', 'schemeId', 'scheme'),
  };
}

/* ------------------------------------------------------------------ */
/* Projects: create, walk the lifecycle, fill fields                   */
/* ------------------------------------------------------------------ */

/** Position in the lifecycle, to move forward only. */
function rankOf(p: Pick<Project, 'projectStageV2' | 'tenderSubStage' | 'tenderArchivedAt' | 'status'>): number {
  switch (p.projectStageV2) {
    case 'Tender': {
      const i = tenderSubStages.indexOf((p.tenderSubStage ?? '') as (typeof tenderSubStages)[number]);
      return p.tenderArchivedAt ? 20 : 10 + Math.max(0, i);
    }
    case 'Construction':
      return p.status === 'Completed' ? 31 : 30;
    case 'O&M':
      return 40;
    default:
      return 0;
  }
}
function targetRank(t: Target): number {
  switch (t.stage) {
    case 'Tender':
      return t.archive ? 20 : 10 + t.sub;
    case 'Construction':
      return t.status === 'Completed' ? 31 : 30;
    case 'O&M':
      return 40;
    default:
      return 0;
  }
}

/** Only the keys whose current value is empty; nothing set is ever overwritten. */
function onlyEmpty(row: Project, fields: Fields): Fields {
  const out: Fields = {};
  for (const [k, v] of Object.entries(fields)) {
    if (v === null || v === undefined) continue;
    const current = (row as unknown as Record<string, unknown>)[k];
    if (k === 'omApplicable') {
      if (row.omStartDate === null) out[k] = v;
      continue;
    }
    if (current === null || current === undefined) out[k] = v;
  }
  return out;
}

async function loadProject(projectId: string): Promise<Project> {
  const [row] = await db.select().from(project).where(eq(project.projectId, projectId)).limit(1);
  if (!row) throw new Error(`${SCRIPT}: project ${projectId} disappeared`);
  return row;
}

interface Seeded {
  plan: Plan;
  projectId: string;
}

async function seedProjects(ids: Lookups, actors: Actors): Promise<Seeded[]> {
  let contractCounter = 0;
  const plans = CATALOGUE.map((e, i) => planFor(e, i, hasContract(e) ? contractCounter++ : null, ids));

  const names = plans.map((p) => p.create.projectName as string);
  const existing = await db
    .select({ projectId: project.projectId, projectName: project.projectName, lifecycleModule: project.lifecycleModule })
    .from(project)
    .where(inArray(project.projectName, names));
  const byName = new Map<string, string>();
  for (const row of existing) {
    if (byName.has(row.projectName)) throw new Error(`${SCRIPT}: more than one project is named "${row.projectName}"; resolve that before re-running.`);
    if (row.lifecycleModule !== 'LEGACY') throw new Error(`${SCRIPT}: "${row.projectName}" exists but is not a project this seeder created (lifecycle ${row.lifecycleModule}).`);
    byName.set(row.projectName, row.projectId);
  }

  // 1. Create what is missing — as demo_md, through the API's own schema.
  const seeded: Seeded[] = [];
  let created = 0;
  for (const plan of plans) {
    const name = plan.create.projectName as string;
    let projectId = byName.get(name);
    if (!projectId) {
      const out = await createProject(createProjectSchema.parse(plan.create), actors.md);
      projectId = out.projectId;
      created++;
    }
    seeded.push({ plan, projectId });
  }
  log(`projects: ${created} created, ${plans.length - created} already present`);

  // 2. Tender: move each project one sub-stage at a time until it reaches its target.
  const tenderTargets = seeded.filter((s) => s.plan.entry.target.stage !== 'Conceptualisation' && s.plan.entry.target.stage !== 'Design' && s.plan.entry.target.stage !== 'Other');
  const goal = (s: Seeded): number => {
    const t = s.plan.entry.target;
    return t.stage === 'Tender' ? t.sub : tenderSubStages.length - 1;
  };
  let moves = 0;
  for (let round = 0; round < tenderSubStages.length; round++) {
    const rows = await db
      .select({ projectId: project.projectId, projectStageV2: project.projectStageV2, tenderSubStage: project.tenderSubStage, tenderArchivedAt: project.tenderArchivedAt })
      .from(project)
      .where(inArray(project.projectId, tenderTargets.map((s) => s.projectId)));
    const ready = rows
      .filter((r) => r.projectStageV2 === 'Tender' && r.tenderArchivedAt === null)
      .filter((r) => {
        const s = tenderTargets.find((x) => x.projectId === r.projectId)!;
        return tenderSubStages.indexOf(r.tenderSubStage as (typeof tenderSubStages)[number]) < goal(s);
      })
      .map((r) => r.projectId);
    if (ready.length === 0) break;
    const result = await transferTenderSubStage(tenderTransferSchema.parse({ projectIds: ready, direction: 'next' }), actors.md);
    moves += result.moved.length;
    if (result.skipped.length > 0) throw new Error(`${SCRIPT}: tender transfer skipped ${JSON.stringify(result.skipped)}`);
  }
  log(`tender workflow: ${moves} sub-stage move(s)`);

  // 3. Archive completed tenders and re-tender abandoned ones.
  for (const action of ['archive', 'retender'] as const) {
    const want = seeded.filter((s) => s.plan.entry.target.stage === 'Tender' && (s.plan.entry.target as { archive?: string }).archive === action);
    const rows = want.length ? await db.select({ projectId: project.projectId, archivedAt: project.tenderArchivedAt }).from(project).where(inArray(project.projectId, want.map((s) => s.projectId))) : [];
    const todo = rows.filter((r) => r.archivedAt === null).map((r) => r.projectId);
    if (todo.length === 0) continue;
    const remarks =
      action === 'archive'
        ? 'Tender completed; work order issued to the L1 bidder. Record archived.'
        : 'Single responsive bid / L1 rate well above estimate; Tender Committee approved re-tendering with a revised BOQ.';
    const result = await archiveTenderProjects(tenderArchiveSchema.parse({ projectIds: todo, action, remarks }), actors.md);
    if (result.skipped.length > 0) throw new Error(`${SCRIPT}: archive skipped ${JSON.stringify(result.skipped)}`);
    log(`tender ${action}: ${result.archived.length}`);
  }

  // 4. Construction and O&M — through the same stage gates as the Input Sheet.
  let stageMoves = 0;
  for (const s of seeded) {
    const t = s.plan.entry.target;
    if (t.stage !== 'Construction' && t.stage !== 'O&M') continue;
    let row = await loadProject(s.projectId);
    if (rankOf(row) >= targetRank(t)) continue;
    if (row.projectStageV2 === 'Tender') {
      const status = t.stage === 'O&M' ? 'Completed' : t.status;
      await updateProject(s.projectId, updateProjectSchema.parse({ projectStageV2: 'Construction', status }), actors.md);
      stageMoves++;
      row = await loadProject(s.projectId);
    }
    if (t.stage === 'Construction' && t.status === 'Completed' && row.status !== 'Completed') {
      await updateProject(s.projectId, updateProjectSchema.parse({ status: 'Completed' }), actors.md);
      row = await loadProject(s.projectId);
    }
    if (t.stage === 'O&M' && row.projectStageV2 === 'Construction') {
      if (row.status !== 'Completed') await updateProject(s.projectId, updateProjectSchema.parse({ status: 'Completed' }), actors.md);
      await updateProject(s.projectId, updateProjectSchema.parse({ projectStageV2: 'O&M' }), actors.md);
      stageMoves++;
    }
  }
  log(`construction / O&M: ${stageMoves} stage move(s)`);

  // 5. Fill empty fields: Contract & Security as demo_admin, progress as the division's PD.
  let patched = 0;
  for (const s of seeded) {
    const row = await loadProject(s.projectId);
    const fixed = onlyEmpty(row, s.plan.fixed);
    if (Object.keys(fixed).length > 0) {
      await updateProject(s.projectId, updateProjectSchema.parse(fixed), actors.admin);
      patched++;
    }
    const after = await loadProject(s.projectId);
    const variable = onlyEmpty(after, s.plan.variable);
    if (Object.keys(variable).length > 0) {
      const pd = actors.pdFor.get(s.plan.entry.division);
      if (pd) await updateProject(s.projectId, updateProjectSchema.parse(variable), pd.actor, pd.divisionId);
      else await updateProject(s.projectId, updateProjectSchema.parse(variable), actors.admin);
      patched++;
    }
  }
  log(`project fields: ${patched} update(s)`);
  return seeded;
}

/**
 * "Last updated" spread over the past weeks for the demo projects this run
 * wrote to (created, moved or filled in), and for any a previous,
 * interrupted run left at its seeding time or never dated — so the column and its sort look
 * like a working register. A spread date lies before the project's
 * created_at; a date someone set later by editing is left alone, and a
 * re-run that changes nothing changes no date. The project
 * table's touch trigger stamps now() on every update, so it is switched off
 * for these statements, inside a transaction (DDL in PostgreSQL is
 * transactional: a failure leaves the trigger on). Needs the table owner;
 * otherwise the timestamps simply stay at the seeding time.
 */
async function spreadLastUpdated(seeded: Seeded[], since: string): Promise<void> {
  const touched = new Set(
    (
      await db
        .select({ projectId: project.projectId })
        .from(project)
        .where(
          and(
            inArray(project.projectId, seeded.map((s) => s.projectId)),
            sql`(${project.lastUpdated} IS NULL OR ${project.lastUpdated} >= ${since}::timestamptz
                  OR (${project.lastUpdated} >= ${project.createdAt} AND ${project.lastUpdated} < ${project.createdAt} + interval '1 day'))`,
          ),
        )
    ).map((r) => r.projectId),
  );
  const fresh = seeded.filter((s) => touched.has(s.projectId));
  if (fresh.length === 0) return;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('ALTER TABLE project DISABLE TRIGGER trg_project_touch');
    for (const s of fresh) {
      const t = s.plan.entry.target;
      const quiet = t.stage === 'Construction' && t.status === 'On Hold' ? s.plan.rng.int(35, 70) : s.plan.rng.int(0, 21);
      await client.query(
        "UPDATE project SET last_updated = now() - make_interval(days => $2::int, hours => $3::int) WHERE project_id = $1",
        [s.projectId, quiet, s.plan.rng.int(1, 9)],
      );
    }
    await client.query('ALTER TABLE project ENABLE TRIGGER trg_project_touch');
    await client.query('COMMIT');
    log(`last-updated dates spread over ${fresh.length} project(s)`);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    log(`note: last-updated dates left at the seeding time (${(err as Error).message})`);
  } finally {
    client.release();
  }
}

/* ------------------------------------------------------------------ */
/* Child records                                                       */
/* ------------------------------------------------------------------ */

async function countBy(table: typeof cosEotItem | typeof managementActionItem | typeof geoPhoto | typeof projectMilestone | typeof projectFundsUc, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await db.select({ projectId: table.projectId }).from(table).where(inArray(table.projectId, ids));
  return new Set(rows.map((r) => r.projectId));
}

function agencyFor(e: Entry, i: number): FundSanctionAgency {
  if (e.schemes.includes('Namami Gange')) return 'NMCG – Govt. of India';
  if (e.schemes.some((s) => s.startsWith('AMRUT') || s === 'Patna Smart City')) return i % 7 === 3 ? 'Other Central Ministry' : 'MoHUA – Govt. of India';
  return i % 5 === 4 ? 'Other State Dept.' : 'UDHD – Govt. of Bihar';
}
function sourceFor(e: Entry, i: number): FundingSource {
  if (e.schemes.includes('Namami Gange')) return i % 3 === 0 ? 'Central - EAP' : 'Central - Non-EAP';
  if (e.schemes.some((s) => s.startsWith('AMRUT') || s === 'Patna Smart City')) return 'Central - State Share';
  return 'State Funded';
}
function sentToFor(agency: FundSanctionAgency, i: number): UcSentTo {
  if (agency === 'NMCG – Govt. of India') return 'NMCG';
  if (agency === 'MoHUA – Govt. of India') return i % 2 === 0 ? 'MoHUA / SPMG' : 'UDHD, Govt. of Bihar';
  if (agency === 'Other Central Ministry' || agency === 'Other State Dept.') return 'Other';
  return 'UDHD, Govt. of Bihar';
}

async function seedFunds(seeded: Seeded[], actors: Actors): Promise<number> {
  const candidates = seeded.filter((s) => {
    const t = s.plan.entry.target;
    if (s.plan.entry.schemes.includes(MMSVY)) return false;
    return isExecuted(s.plan.entry) || (t.stage === 'Tender' && t.sub >= 5);
  });
  const have = await countBy(projectFundsUc, candidates.map((s) => s.projectId));
  let created = 0;
  // UC situations, cycled so every status appears: [UC days ago | null, override, money moved].
  const UC_CASES: Array<{ ucDaysAgo: number | null; override: 'Acknowledged' | null; moved: boolean }> = [
    { ucDaysAgo: 35, override: null, moved: true }, // Submitted
    { ucDaysAgo: 160, override: null, moved: true }, // Overdue
    { ucDaysAgo: null, override: null, moved: true }, // Pending
    { ucDaysAgo: 220, override: 'Acknowledged', moved: true }, // Acknowledged
    { ucDaysAgo: 70, override: null, moved: true }, // Submitted
    { ucDaysAgo: 130, override: null, moved: true }, // Overdue
  ];
  for (const [i, s] of candidates.entries()) {
    if (have.has(s.projectId)) continue;
    const e = s.plan.entry;
    const rng = rngFor(`${e.name}/funds`);
    const agency = agencyFor(e, i);
    const source = sourceFor(e, i);
    const notStarted = (e.target.stage === 'Tender') || (e.target.stage === 'Construction' && e.target.status === 'Not Started');
    const ucCase = notStarted ? { ucDaysAgo: null, override: null, moved: false } : UC_CASES[i % UC_CASES.length]!;
    // The tracker agrees with the project's own figures: BUIDCo has paid out the
    // project's Total Payments and holds the MPR's cumulative Fund Received
    // (opening balance + received), so the balance with BUIDCo is the 2-15 %
    // working margin between them. Releases run ahead of receipts and stay
    // within the sanction, which is the AA unless the work has outgrown it.
    const paid = ucCase.moved ? (s.plan.financialCr ?? 0) : 0;
    const held = ucCase.moved ? (s.plan.fundReceivedCr ?? paid) : 0;
    const sanctioned = r2(Math.max(e.aa, held * rng.between(1.04, 1.12)));
    const opening = ucCase.moved && i % 4 === 1 ? r2(held * 0.1) : 0;
    const received = r2(held - opening);
    const released = ucCase.moved ? r2(Math.min(sanctioned, Math.max(received / rng.between(0.88, 1), sanctioned * rng.between(0.3, 0.45)))) : 0;
    const spent = r2(paid);
    const ucDate = ucCase.ucDaysAgo === null ? null : ago(ucCase.ucDaysAgo + rng.int(0, 6));
    const input = fundsUcCreateSchema.parse({
      projectId: s.projectId,
      fundingSource: source,
      fundSanctionAgency: agency,
      fundSanctionedAmountCr: i % 6 === 5 && sanctioned === e.aa ? null : sanctioned, // null → falls back to the project's AA
      sanctionNo: `${agency.startsWith('NMCG') ? 'NMCG' : agency.startsWith('MoHUA') ? 'MoHUA/AMRUT' : 'UDHD'}/SAN/${rng.int(100, 999)}/${parts(TODAY)[0] - rng.int(1, 3)}`,
      sanctionDate: s.plan.nitDate ? addDays(s.plan.nitDate, -rng.int(80, 200)) : ago(rng.int(200, 500)),
      centralSharePct: source === 'Central - State Share' ? (e.schemes.includes('Patna Smart City') ? 50 : 60) : null,
      stateSharePct: source === 'Central - State Share' ? (e.schemes.includes('Patna Smart City') ? 50 : 40) : null,
      fundReleasedToUdhdCr: i % 8 === 7 ? null : released,
      openingBalanceCr: opening,
      grantReceivedCr: received,
      expenditureIncurredCr: spent,
      ucSubmittedDate: ucDate,
      ucSentTo: ucDate ? sentToFor(agency, i) : null,
      ucAmountCertifiedCr: ucDate ? r2(spent * rng.between(0.8, 1)) : null,
      ucStatusOverride: ucCase.override,
      remarks: ucCase.override
        ? 'UC acknowledged by the department; next instalment requested.'
        : ucDate && (ucCase.ucDaysAgo ?? 0) > 100
          ? 'Next UC due; expenditure statement being compiled.'
          : !ucCase.moved
            ? 'First instalment awaited.'
            : null,
    });
    await createFundsUc(input, actors.admin);
    created++;
  }
  return created;
}

async function seedCosEot(seeded: Seeded[], actors: Actors): Promise<number> {
  // Overdue and long-running works carry variations and extensions.
  const candidates = seeded.filter((s) => {
    const t = s.plan.entry.target;
    if (t.stage === 'O&M') return CATALOGUE.indexOf(s.plan.entry) % 3 === 0;
    if (t.stage !== 'Construction') return false;
    return t.status === 'Delayed' || t.status === 'On Hold' || t.status === 'Completed' || (t.status === 'In Progress' && ((s.plan.entry.delay ?? 0) > -100));
  });
  const have = await countBy(cosEotItem, candidates.map((s) => s.projectId));
  let created = 0;
  let k = 0;
  for (const s of candidates) {
    if (have.has(s.projectId)) continue;
    const rng = rngFor(`${s.plan.entry.name}/cos`);
    const items = s.plan.entry.target.stage === 'Construction' && ((s.plan.entry.target.status === 'Delayed') || (s.plan.entry.delay ?? 0) > 0) ? 2 : 1;
    const base = s.plan.plannedEnd ?? TODAY;
    // Approvals are dated before the original end date, and never in the future.
    const decided = (daysBefore: number): string => {
      const d = addDays(base < TODAY ? base : TODAY, -daysBefore);
      return d < TODAY ? d : TODAY;
    };
    let end = base;
    let latestEnd: string | null = null;
    for (let n = 1; n <= items; n++) {
      const category = cosCategories[k % cosCategories.length]!;
      k++;
      const amount = r2((s.plan.agreement ?? s.plan.entry.aa) * rng.between(0.02, 0.09) * (category === 'SCOPE DELETION' ? -1 : 1));
      const timeLinked = category !== 'SCOPE DELETION';
      const days = timeLinked ? rng.pick([60, 90, 120, 150, 180]) : 0;
      const newEnd = timeLinked ? addDays(end, days) : null;
      const input = cosEotCreateSchema.parse({
        cosNumber: `CoS-${String(n).padStart(2, '0')}`,
        cosDate: decided(rng.int(60, 140) - (n - 1) * 40),
        category,
        cosAmountCr: amount,
        variationPct: r2((amount / (s.plan.agreement ?? s.plan.entry.aa)) * 100),
        eotNumber: timeLinked ? `EoT-${String(n).padStart(2, '0')}` : null,
        eotDaysGranted: days,
        timeLinked,
        originalEndDate: end,
        newEndDate: newEnd,
        revisedDate: timeLinked ? decided(rng.int(5, 50) - (n - 1) * 40) : null,
      });
      await createCosEot(s.projectId, input, actors.admin);
      created++;
      if (newEnd) {
        end = newEnd;
        latestEnd = newEnd;
      }
    }
    // The approved extension becomes the project's revised end date (delay "covered by EoT").
    if (latestEnd) {
      const row = await loadProject(s.projectId);
      if (row.revisedEndDate === null) await updateProject(s.projectId, updateProjectSchema.parse({ revisedEndDate: latestEnd }), actors.admin);
    }
  }
  return created;
}

const ACTION_TOPICS = [
  'Expedite handover of encumbrance-free land from the Nagar Nigam',
  'Obtain NOC from East Central Railway for the pipeline crossing',
  'Release of the pending RA bill after third-party verification',
  'Resolve utility shifting of BSPHCL poles along the alignment',
  'Issue notice to the contractor to deploy additional resources',
  'Complete joint measurement of executed quantities with the ULB',
  'Submit revised work programme with milestone dates',
  'Arrange traffic diversion plan with the district traffic police',
  'Finalise O&M manual and training for ULB staff',
  'Fix accountability for the delay in submission of drawings',
  'Obtain consent to operate from the State Pollution Control Board',
  'Conduct pre-bid meeting and publish replies to bidder queries',
];

async function seedMgmtActions(seeded: Seeded[], actors: Actors): Promise<number> {
  const candidates = seeded.filter((s) => s.plan.entry.target.stage !== 'O&M' || CATALOGUE.indexOf(s.plan.entry) % 2 === 0);
  const have = await countBy(managementActionItem, candidates.map((s) => s.projectId));
  let created = 0;
  for (const [i, s] of candidates.entries()) {
    if (have.has(s.projectId)) continue;
    const t = s.plan.entry.target;
    const rng = rngFor(`${s.plan.entry.name}/actions`);
    const count = t.stage === 'Construction' ? 2 : i % 3 === 0 ? 1 : 0;
    for (let n = 0; n < count; n++) {
      const closed = n === 1 && i % 2 === 0;
      const overdue = !closed && (i + n) % 3 === 0;
      const input = mgmtActionCreateSchema.parse({
        topic: ACTION_TOPICS[(i * 2 + n) % ACTION_TOPICS.length],
        status: closed ? 'Closed' : 'Open',
        deadlineDate: closed ? ago(rng.int(10, 60)) : overdue ? ago(rng.int(3, 30)) : addDays(TODAY, rng.int(5, 45)),
      });
      await createMgmtAction(s.projectId, input, actors.md);
      created++;
    }
  }
  return created;
}

async function seedPhotos(seeded: Seeded[], actors: Actors): Promise<number> {
  const candidates = seeded.filter((s) => isExecuted(s.plan.entry));
  const have = await countBy(geoPhoto, candidates.map((s) => s.projectId));
  let created = 0;
  for (const s of candidates) {
    if (have.has(s.projectId)) continue;
    const rng = rngFor(`${s.plan.entry.name}/photos`);
    const slug = s.plan.entry.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const steps = SCOPE[s.plan.entry.sector].milestones;
    const pd = actors.pdFor.get(s.plan.entry.division);
    for (let n = 1; n <= 2; n++) {
      const input = geoPhotoUrlCreateSchema.parse({
        url: `https://picsum.photos/seed/buidco-demo-${slug}-${n}/800/600`,
        caption: `${steps[Math.min(steps.length - 1, n + (s.plan.physical > 60 ? 2 : 0))]} — ${townOf(s.plan.entry)}`,
        photoDate: ago(rng.int(5, 40) + (2 - n) * 30),
      });
      // Geo photos are added from site, by the division's PD where there is one.
      await createGeoPhotoUrl(s.projectId, input, pd?.actor ?? actors.admin);
      created++;
    }
  }
  return created;
}

/** Sequential weighted progress: milestone k fills before k+1 starts. */
function milestoneProgressFor(physical: number): number[] {
  let left = physical;
  return MILESTONE_WEIGHTS.map((w) => {
    const take = Math.min(w, Math.max(0, left));
    left -= take;
    return r2((take / w) * 100);
  });
}

async function seedMilestones(seeded: Seeded[], actors: Actors): Promise<{ sets: number; months: number }> {
  const candidates = seeded.filter((s) => isExecuted(s.plan.entry) && s.plan.appointed && s.plan.plannedEnd);
  const have = await countBy(projectMilestone, candidates.map((s) => s.projectId));
  let sets = 0;
  let months = 0;
  for (const s of candidates) {
    if (have.has(s.projectId)) continue;
    const span = Math.max(30, daysFrom(s.plan.appointed!, s.plan.plannedEnd!));
    const names = SCOPE[s.plan.entry.sector].milestones;
    const out = await replaceMilestones(
      s.projectId,
      replaceMilestonesSchema.parse({
        milestones: names.map((milestoneName, k) => ({
          milestoneName,
          weightPct: MILESTONE_WEIGHTS[k],
          plannedDate: addDays(s.plan.appointed!, Math.round(span * MILESTONE_POINTS[k]!)),
          sortOrder: k + 1,
        })),
      }),
      actors.admin,
    );
    sets++;
    if (s.plan.physical <= 0) continue;
    const ids = [...out].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)).map((m) => m.milestoneId);
    const t = s.plan.entry.target;
    // Six monthly snapshots; the last equals the project's physical progress,
    // which is what the dashboards show for it. They end this month for
    // running works and at completion for completed ones; O&M works keep
    // only the completion snapshot.
    const finished = t.stage === 'O&M';
    const completed = t.stage === 'Construction' && t.status === 'Completed';
    const history = finished ? [0] : [5, 4, 3, 2, 1, 0];
    const lastMonth = finished || completed ? s.plan.plannedEnd! : TODAY;
    const pd = actors.pdFor.get(s.plan.entry.division);
    for (const back of history) {
      const snapMonth = monthStart(lastMonth, back);
      const monthly = t.stage === 'Construction' && t.status === 'On Hold' ? Math.max(0, back - 3) * 2.5 : t.stage === 'Construction' && t.status === 'Delayed' ? back * 1.6 : back * 4.2;
      const pct = clamp(r1(s.plan.physical - monthly), 0, 100);
      const progress = milestoneProgressFor(pct);
      await upsertMonthlyProgress(
        s.projectId,
        upsertMonthlyProgressSchema.parse({
          snapMonth,
          entries: ids.map((milestoneId, k) => ({ milestoneId, progressPct: progress[k], note: back === 0 && progress[k]! > 0 && progress[k]! < 100 ? 'Work in progress at site.' : null })),
        }),
        pd?.actor ?? actors.admin,
      );
      months++;
    }
  }
  return { sets, months };
}

interface DemoMeeting {
  title: string;
  daysAgo: number;
  chair: string;
  venue: string;
  status: 'Action Pending' | 'In Progress' | 'Resolved' | 'Deferred';
  project?: string;
  agenda: string;
  decisions: string;
  actions: Array<{ description: string; owner: string; dueIn: number; closed?: boolean }>;
}

const MEETINGS: DemoMeeting[] = [
  {
    title: 'Monthly Review — Namami Gange Works',
    daysAgo: 6, chair: 'Managing Director, BUIDCo', venue: 'BUIDCo HQ, Patna', status: 'Action Pending',
    agenda: 'Physical and financial progress of Namami Gange sewerage and crematorium works.',
    decisions: 'Contractors to submit catch-up plans; utility shifting to be escalated to BSPHCL.',
    actions: [
      { description: 'Submit catch-up programme for the Munger sewerage package', owner: 'PD, Munger', dueIn: 7 },
      { description: 'Escalate pending pole shifting to BSPHCL headquarters', owner: 'GM (Technical)', dueIn: -3 },
      { description: 'Share the third-party inspection report on STP works', owner: 'TPQM Consultant', dueIn: 10, closed: true },
    ],
  },
  {
    title: 'AMRUT 2.0 Progress Review with UDHD',
    daysAgo: 13, chair: 'Principal Secretary, UDHD', venue: 'UDHD, Vikas Bhawan, Patna', status: 'In Progress',
    agenda: 'Tender status and fund utilisation under AMRUT 2.0.',
    decisions: 'Tenders stuck in evaluation to be finalised within 30 days; UCs for released funds to be sent this month.',
    actions: [
      { description: 'Finalise evaluation of the Katihar water supply tender', owner: 'Tender Cell', dueIn: 12 },
      { description: 'Submit pending UCs for the first instalment', owner: 'Finance Controller', dueIn: -5 },
    ],
  },
  {
    title: 'Pre-Monsoon Preparedness Meeting',
    daysAgo: 25, chair: 'Managing Director, BUIDCo', venue: 'BUIDCo HQ, Patna', status: 'In Progress',
    agenda: 'Desilting, pumping station readiness and emergency arrangements before the monsoon.',
    decisions: 'All drainage pumping stations to complete trial runs; desilting to finish two weeks before the monsoon.',
    actions: [
      { description: 'Complete trial run of all drainage pumping stations', owner: 'All PDs', dueIn: 20 },
      { description: 'Position emergency pumps at the Bakarganj and Saidpur outfalls', owner: 'PD, Patna Bankipur', dueIn: 15 },
      { description: 'Publish the control-room roster', owner: 'Admin Officer', dueIn: -2, closed: true },
    ],
  },
  {
    title: 'Site Review — Patna Bankipur Sewerage Zone-B',
    daysAgo: 9, chair: 'GM (Technical)', venue: 'Site office, Patna', status: 'Action Pending', project: 'Patna Bankipur Sewerage Network Zone-B',
    agenda: 'Trunk sewer progress and road restoration.',
    decisions: 'Road restoration to follow within 7 days of pipe laying in each stretch.',
    actions: [
      { description: 'Restore road surface on the completed stretches', owner: 'Contractor', dueIn: 7 },
      { description: 'Submit the road-restoration schedule to the Nagar Nigam', owner: 'PD, Patna Bankipur', dueIn: 3 },
    ],
  },
  {
    title: 'Contractor Performance Review — Motihari Sewerage',
    daysAgo: 18, chair: 'Managing Director, BUIDCo', venue: 'BUIDCo HQ, Patna', status: 'Action Pending', project: 'Motihari Sewerage Network Phase-I',
    agenda: 'Slow progress and the show cause notice.',
    decisions: 'Contractor given 30 days to show improvement, failing which the contract may be terminated.',
    actions: [
      { description: 'Reply to the show cause notice with a recovery plan', owner: 'Contractor', dueIn: -4 },
      { description: 'Weekly progress report to headquarters', owner: 'PD, East Champaran', dueIn: 5 },
    ],
  },
  {
    title: 'Land Issues — Begusarai and Barauni Works',
    daysAgo: 32, chair: 'District Magistrate, Begusarai', venue: 'Collectorate, Begusarai', status: 'Deferred', project: 'Barauni Water Supply Scheme',
    agenda: 'Land for the elevated reservoir and the rising-main corridor.',
    decisions: 'Deferred until the revenue survey of the reservoir plot is complete.',
    actions: [{ description: 'Complete the revenue survey of the reservoir plot', owner: 'Circle Officer', dueIn: 25 }],
  },
  {
    title: 'Tender Committee — Q3 Packages',
    daysAgo: 40, chair: 'Managing Director, BUIDCo', venue: 'BUIDCo HQ, Patna', status: 'Resolved',
    agenda: 'Financial bids of packages in Financial Evaluation and Approval Process.',
    decisions: 'Two packages recommended for award; one re-tendered with a revised BOQ.',
    actions: [
      { description: 'Issue LoA to the L1 bidders', owner: 'Tender Cell', dueIn: -30, closed: true },
      { description: 'Publish the re-tender NIT', owner: 'Tender Cell', dueIn: -25, closed: true },
    ],
  },
  {
    title: 'Funds & UC Reconciliation with UDHD',
    daysAgo: 47, chair: 'Finance Controller, BUIDCo', venue: 'UDHD, Patna', status: 'Resolved',
    agenda: 'Reconciliation of releases, expenditure and UCs for FY to date.',
    decisions: 'Figures reconciled; overdue UCs to be filed by the divisions.',
    actions: [
      { description: 'File overdue UCs for the North Bihar works', owner: 'PD, North Bihar', dueIn: -20, closed: true },
      { description: 'Share the reconciled statement with NMCG', owner: 'Finance Controller', dueIn: -15, closed: true },
    ],
  },
  {
    title: 'O&M Handover Review — Water Supply Schemes',
    daysAgo: 55, chair: 'GM (O&M)', venue: 'BUIDCo HQ, Patna', status: 'In Progress',
    agenda: 'Handover of completed water supply schemes to the ULBs.',
    decisions: 'Joint inspection before handover; ULB staff training to be arranged.',
    actions: [
      { description: 'Joint inspection of the Munger scheme before O&M expiry', owner: 'PD, Munger', dueIn: 10 },
      { description: 'Training for ULB operators', owner: 'O&M Contractor', dueIn: 18 },
    ],
  },
  {
    title: 'Division Review — North Bihar',
    daysAgo: 62, chair: 'Managing Director, BUIDCo', venue: 'Muzaffarpur', status: 'Resolved',
    agenda: 'Progress of works in Muzaffarpur, Darbhanga and Vaishali divisions.',
    decisions: 'Darbhanga water supply to be put on a weekly monitoring list.',
    actions: [{ description: 'Weekly monitoring report for Darbhanga water supply', owner: 'PD, North Bihar', dueIn: -40, closed: true }],
  },
  {
    title: 'Smart City Works Coordination',
    daysAgo: 70, chair: 'CEO, Patna Smart City Ltd.', venue: 'PSCL Office, Patna', status: 'Deferred',
    agenda: 'Coordination of Smart City and BUIDCo works in Patna.',
    decisions: 'Deferred to the next quarterly meeting pending the utility duct design.',
    actions: [{ description: 'Share the utility duct design for review', owner: 'Design Consultant', dueIn: 14 }],
  },
  {
    title: 'Quality Audit Findings — South Bihar',
    daysAgo: 85, chair: 'GM (Quality)', venue: 'BUIDCo HQ, Patna', status: 'Resolved',
    agenda: 'Third-party quality audit observations for South Bihar works.',
    decisions: 'All observations closed after rectification.',
    actions: [
      { description: 'Rectify the concrete cube test failures at Gaya', owner: 'Contractor', dueIn: -60, closed: true },
      { description: 'Submit the compliance report', owner: 'PD, South Bihar', dueIn: -55, closed: true },
    ],
  },
];

async function seedMeetings(seeded: Seeded[], actors: Actors): Promise<{ meetings: number; actions: number }> {
  const idOfName = new Map(seeded.map((s) => [s.plan.entry.name, s.projectId]));
  const titles = MEETINGS.map((m) => `${m.title}${SUFFIX}`);
  const existing = new Set((await db.select({ t: minutesOfMeeting.meetingTitle }).from(minutesOfMeeting).where(inArray(minutesOfMeeting.meetingTitle, titles))).map((r) => r.t));
  let meetings = 0;
  let actions = 0;
  for (const m of MEETINGS) {
    const title = `${m.title}${SUFFIX}`;
    if (existing.has(title)) continue;
    const date = ago(m.daysAgo);
    const mom = await createMom(
      momCreateSchema.parse({
        meetingDate: date,
        meetingTitle: title,
        venue: m.venue,
        chairperson: m.chair,
        attendees: 'GM (Technical); Finance Controller; concerned Project Directors; consultants (demo attendees)',
        projectId: m.project ? (idOfName.get(m.project) ?? null) : null,
        agenda: m.agenda,
        decisions: m.decisions,
        momStatus: m.status,
        remarks: m.status === 'Deferred' ? 'To be taken up in the next meeting.' : null,
      }),
      actors.md,
    );
    meetings++;
    for (const a of m.actions) {
      const due = addDays(date, Math.max(1, m.daysAgo + a.dueIn));
      await createActionPoint(
        mom.momId,
        actionPointCreateSchema.parse({
          description: a.description,
          owner: a.owner,
          dueDate: due,
          status: a.closed ? 'Closed' : 'Open',
          resolutionDate: a.closed ? (due < TODAY ? due : TODAY) : null,
        }),
        actors.admin,
      );
      actions++;
    }
  }
  return { meetings, actions };
}

const PRE_MONSOON: Array<{ topic: string; priority: 'High' | 'Medium' | 'Low' | 'N/A'; dueIn: number }> = [
  { topic: 'Desilting of the Bakarganj and Saidpur nalas, Patna', priority: 'High', dueIn: -5 },
  { topic: 'Trial run of all drainage pumping stations in Patna', priority: 'High', dueIn: 10 },
  { topic: 'Repair of outfall gates on the Ganga embankment', priority: 'High', dueIn: 20 },
  { topic: 'Stock of emergency diesel pumps and spares at divisions', priority: 'Medium', dueIn: 15 },
  { topic: 'Clearing of road-side drains along sewer work stretches', priority: 'Medium', dueIn: 25 },
  { topic: 'Barricading and signage at open excavations', priority: 'High', dueIn: 7 },
  { topic: 'Dewatering arrangements at STP and pumping station sites', priority: 'Medium', dueIn: 30 },
  { topic: 'Restoration of roads dug for pipe laying before the rains', priority: 'High', dueIn: 35 },
  { topic: 'Inspection of crematorium drainage and roof waterproofing', priority: 'Low', dueIn: 40 },
  { topic: 'Flood control room roster and contact list', priority: 'Medium', dueIn: -12 },
  { topic: 'Desilting of storm drains in Muzaffarpur and Darbhanga', priority: 'High', dueIn: 18 },
  { topic: 'Generator back-up check at water treatment plants', priority: 'Low', dueIn: 45 },
  { topic: 'Mosquito-control coordination with the ULBs at work sites', priority: 'N/A', dueIn: 50 },
  { topic: 'Post-monsoon damage survey format circulated to divisions', priority: 'Low', dueIn: 60 },
];

async function seedPreMonsoon(actors: Actors): Promise<number> {
  const topics = PRE_MONSOON.map((p) => `${p.topic}${SUFFIX}`);
  const existing = new Set((await db.select({ t: preMonsoonItem.topic }).from(preMonsoonItem).where(inArray(preMonsoonItem.topic, topics))).map((r) => r.t));
  let created = 0;
  for (const p of PRE_MONSOON) {
    const topic = `${p.topic}${SUFFIX}`;
    if (existing.has(topic)) continue;
    await createPreMonsoon(preMonsoonCreateSchema.parse({ topic, priority: p.priority, deadlineDate: addDays(TODAY, p.dueIn) }), actors.admin);
    created++;
  }
  return created;
}

/* ------------------------------------------------------------------ */
/* Pre-Tender Dashboard set                                            */
/* ------------------------------------------------------------------ */

function seedPreTender(): void {
  // seedPreTenderDemo.ts runs main() on load and closes the pool, so it runs
  // as its own process (same loader flags, environment and database). It
  // skips itself when its demo projects already exist.
  const script = resolve(process.cwd(), 'src', 'db', 'seedPreTenderDemo.ts');
  const run = spawnSync(process.execPath, [...process.execArgv, script], { stdio: 'inherit', env: process.env });
  if (run.status !== 0) throw new Error(`${SCRIPT}: the Pre-Tender demo seeder failed (exit ${run.status ?? run.signal}).`);
}

/* ------------------------------------------------------------------ */
/* --restore-files                                                     */
/* ------------------------------------------------------------------ */

/**
 * Rewrites missing BOQ PDFs. Document rows are immutable and the files live
 * on the server's disk, so a demo server with a temporary disk (or a seed
 * run on another machine) has rows without files. Each file is rebuilt from
 * the database and written only when its SHA-256 equals the one recorded at
 * upload — i.e. only the seeded demo PDFs. Writes no rows.
 */
async function restoreFiles(): Promise<void> {
  const dir = documentStorageDir();
  if (!dir) throw new Error(`${SCRIPT}: DOCUMENT_STORAGE_DIR is not set; nothing to restore into.`);
  const rows = (
    await db.execute<{
      version: number;
      storage_ref: string;
      sha256: string;
      project_name: string;
      division_name: string | null;
      boq_amount_cr: string | null;
      ts_number: string | null;
    }>(sql`
      SELECT d.version, d.storage_ref, d.sha256, p.project_name, dv.division_name, w.boq_amount_cr, w.ts_number
        FROM pre_tender_document d
        JOIN project p ON p.project_id = d.project_id
        LEFT JOIN division dv ON dv.division_id = p.division_id
        LEFT JOIN pre_tender_workflow w ON w.project_id = d.project_id
       WHERE d.doc_type = 'BOQ'
       ORDER BY d.document_id`)
  ).rows;
  let present = 0;
  let restored = 0;
  let unmatched = 0;
  await mkdir(dir, { recursive: true });
  for (const r of rows) {
    const key = storageKeyOf(r.storage_ref);
    if (!key) continue;
    const path = documentPath(key);
    const exists = await access(path).then(() => true, () => false);
    if (exists) {
      present++;
      continue;
    }
    const pdf = demoBoqPdf({
      version: r.version,
      projectName: r.project_name,
      divisionName: r.division_name ?? '',
      boqAmountCr: r.boq_amount_cr === null ? '' : String(Number(r.boq_amount_cr)),
      tsNumber: r.ts_number,
    });
    if (sha256Hex(pdf) !== r.sha256) {
      unmatched++;
      continue;
    }
    await writeFile(path, pdf, { flag: 'wx', mode: 0o640 });
    restored++;
  }
  log(`BOQ files in ${dir}: ${present} present, ${restored} restored, ${unmatched} not rebuildable (uploaded through the app, or edited since).`);
}

/* ------------------------------------------------------------------ */
/* --report                                                            */
/* ------------------------------------------------------------------ */

async function report(): Promise<void> {
  const q = async (label: string, query: ReturnType<typeof sql>): Promise<void> => {
    const rows = (await db.execute<Record<string, unknown>>(query)).rows;
    log(`\n${label}`);
    for (const r of rows) log(`  ${Object.values(r).map((v) => (v === null ? '—' : String(v))).join('  |  ')}`);
  };
  log(`Demo data coverage on ${TODAY} (IST)`);
  await q('Projects by lifecycle / stage / status', sql`
    SELECT lifecycle_module, COALESCE(project_stage_v2, '—') AS stage, status, count(*)::int AS n
      FROM project GROUP BY 1, 2, 3 ORDER BY 1, 2, 3`);
  await q('Tender sub-stages (active / archived)', sql`
    SELECT tender_sub_stage, count(*) FILTER (WHERE tender_archived_at IS NULL)::int AS active,
           count(*) FILTER (WHERE tender_archive_type = 'Work Order Issued')::int AS archived,
           count(*) FILTER (WHERE tender_archive_type = 'Re-tendered')::int AS retendered
      FROM project WHERE project_stage_v2 = 'Tender' GROUP BY 1
      ORDER BY array_position(ARRAY['NIT Published','Bid Submission (Open)','Technical Evaluation','Financial Evaluation','Approval Process','LoA Issued','Agreement Signing','Work Order Issued']::text[], tender_sub_stage::text)`);
  await q('Pre-Tender workflow stages', sql`
    SELECT current_stage, count(*) FILTER (WHERE transferred_at IS NULL)::int AS in_workflow, count(*) FILTER (WHERE transferred_at IS NOT NULL)::int AS transferred
      FROM pre_tender_workflow GROUP BY 1 ORDER BY 1`);
  await q('Coverage', sql`
    SELECT (SELECT count(DISTINCT division_id) FROM project)::int || ' of ' || (SELECT count(*) FROM division)::int AS divisions_with_projects,
           (SELECT count(DISTINCT sector_id) FROM project)::int || ' of ' || (SELECT count(*) FROM sector)::int AS sectors,
           (SELECT count(DISTINCT scheme_id) FROM project_scheme)::int || ' of ' || (SELECT count(*) FROM scheme)::int AS schemes,
           (SELECT count(*) FROM project WHERE NOT is_portfolio_project(project_id))::int AS tender_dashboard_only`);
  await q('Alerts today: PBG / insurance expiring within 30 days, expired PBGs, O&M status', sql`
    SELECT (SELECT count(*) FROM v_pbg_expiry_alerts)::int AS pbg_30d,
           (SELECT count(*) FROM v_insurance_expiry_alerts)::int AS insurance_30d,
           (SELECT pbg_expired_count FROM v_financial_securities)::int AS pbg_expired,
           (SELECT string_agg(status || ' ' || n, ', ') FROM (SELECT status, count(*) AS n FROM v_om_status GROUP BY 1 ORDER BY 1) s) AS om_status`);
  await q('Delay (portfolio, not completed): uncovered delay buckets', sql`
    SELECT count(*) FILTER (WHERE uncovered_delay_days = 0)::int AS on_time,
           count(*) FILTER (WHERE uncovered_delay_days BETWEEN 1 AND 30)::int AS d1_30,
           count(*) FILTER (WHERE uncovered_delay_days BETWEEN 31 AND 90)::int AS d31_90,
           count(*) FILTER (WHERE uncovered_delay_days BETWEEN 91 AND 180)::int AS d91_180,
           count(*) FILTER (WHERE uncovered_delay_days BETWEEN 181 AND 365)::int AS d181_365,
           count(*) FILTER (WHERE uncovered_delay_days > 365)::int AS over_1y,
           count(*) FILTER (WHERE covered_by_eot_days > 0)::int AS covered_by_eot
      FROM v_project_delay_status WHERE status <> 'Completed' AND planned_end_date IS NOT NULL`);
  await q('Funds & UC: funding source / agency / UC sent to', sql`
    SELECT funding_source, COALESCE(fund_sanction_agency, '—') AS agency, COALESCE(uc_sent_to, '—') AS sent_to, count(*)::int AS n
      FROM project_funds_uc GROUP BY 1, 2, 3 ORDER BY 1, 2, 3`);
  await q('Funds & UC: effective UC status', sql`
    SELECT CASE WHEN uc_status_override IS NOT NULL THEN uc_status_override
                WHEN uc_submitted_date IS NULL THEN CASE WHEN grant_received_cr > 0 OR expenditure_incurred_cr > 0 THEN 'Pending' ELSE 'Not Due' END
                WHEN (timezone('Asia/Kolkata', now())::date - uc_submitted_date) > 100 THEN 'Overdue' ELSE 'Submitted' END AS uc_status,
           count(*)::int
      FROM project_funds_uc GROUP BY 1 ORDER BY 1`);
  // Rule breaks must all be 0; agreement with the project's own figures is the rest.
  await q('Funds & UC: consistency (overspent / received > released / released > sanctioned | positive balance / paid = Total Payments / held = MPR Fund Received / entries)', sql`
    SELECT count(*) FILTER (WHERE f.opening_balance_cr + f.grant_received_cr < f.expenditure_incurred_cr)::int AS overspent,
           count(*) FILTER (WHERE f.grant_received_cr > f.fund_released_to_udhd_cr)::int AS received_gt_released,
           count(*) FILTER (WHERE f.fund_released_to_udhd_cr > COALESCE(f.fund_sanctioned_amount_cr, p.revised_aa_amount_cr, p.aa_amount_cr))::int AS released_gt_sanctioned,
           count(*) FILTER (WHERE f.opening_balance_cr + f.grant_received_cr > f.expenditure_incurred_cr)::int AS positive_balance,
           count(*) FILTER (WHERE f.expenditure_incurred_cr > 0 AND f.expenditure_incurred_cr = p.total_payments_cr)::int AS paid_matches,
           count(*) FILTER (WHERE f.grant_received_cr > 0 AND f.opening_balance_cr + f.grant_received_cr = p.fund_received_cr)::int AS held_matches,
           count(*)::int AS entries
      FROM project_funds_uc f JOIN project p USING (project_id)`);
  await q('Child records', sql`
    SELECT (SELECT count(*) FROM cos_eot_item)::int AS cos_eot,
           (SELECT count(DISTINCT category) FROM cos_eot_item)::int AS cos_categories,
           (SELECT count(*) FROM management_action_item)::int AS mgmt_actions,
           (SELECT count(*) FROM geo_photo)::int AS geo_photos,
           (SELECT count(*) FROM project_milestone)::int AS milestones,
           (SELECT count(*) FROM milestone_progress)::int AS milestone_progress,
           (SELECT count(*) FROM minutes_of_meeting)::int AS moms,
           (SELECT count(*) FROM mom_action_point)::int AS mom_actions,
           (SELECT count(*) FROM pre_monsoon_item)::int AS pre_monsoon,
           (SELECT count(*) FROM pre_tender_document)::int AS boq_documents,
           (SELECT count(*) FROM audit_log)::int AS audit_entries`);
  await q('MoM statuses', sql`SELECT mom_status, count(*)::int FROM minutes_of_meeting GROUP BY 1 ORDER BY 1`);
  await q('Accounts', sql`
    SELECT u.username, u.role, CASE WHEN u.is_active THEN 'active' ELSE 'deactivated' END,
           COALESCE((SELECT string_agg(d.division_name, ', ' ORDER BY d.division_name) FROM user_division ud JOIN division d USING (division_id) WHERE ud.user_id = u.user_id), '')
      FROM app_user u ORDER BY u.role, u.username`);
}

/* ------------------------------------------------------------------ */
/* main                                                                */
/* ------------------------------------------------------------------ */

async function main(): Promise<void> {
  const args = new Set(process.argv.slice(2));
  const known = new Set(['--report', '--restore-files', '--rotate-passwords']);
  for (const a of args) if (!known.has(a)) throw new Error(`${SCRIPT}: unknown option ${a}`);

  if (args.has('--report')) {
    await assertDemoEnvironmentDatabase(SCRIPT, { writesData: false });
    await report();
    return;
  }
  if (args.has('--restore-files')) {
    await assertDemoEnvironmentDatabase(SCRIPT, { writesData: false });
    await restoreFiles();
    return;
  }

  await assertDemoEnvironmentDatabase(SCRIPT, { writesData: true });
  demoAccountPassword(); // fail before writing anything if it is not set

  const started = Date.now();
  // The database's clock, which stamps last_updated (see spreadLastUpdated).
  const since = (await pool.query<{ t: string }>('SELECT now()::text AS t')).rows[0]!.t;
  const ids = await loadLookups();
  const actors = await seedUsers(ids.divisionId, args.has('--rotate-passwords'));
  const seeded = await seedProjects(ids, actors);
  log(`funds & UC: ${await seedFunds(seeded, actors)} created`);
  log(`CoS / EoT: ${await seedCosEot(seeded, actors)} created`);
  log(`management actions: ${await seedMgmtActions(seeded, actors)} created`);
  log(`geo photos: ${await seedPhotos(seeded, actors)} created`);
  const ms = await seedMilestones(seeded, actors);
  log(`milestones: ${ms.sets} set(s), ${ms.months} monthly update(s)`);
  const mm = await seedMeetings(seeded, actors);
  log(`MoMs: ${mm.meetings} created, ${mm.actions} action point(s)`);
  log(`pre-monsoon items: ${await seedPreMonsoon(actors)} created`);
  // Last: any later project update would stamp "now" again.
  await spreadLastUpdated(seeded, since);
  log('pre-tender dashboard set:');
  seedPreTender();
  log(`\nDone in ${Math.round((Date.now() - started) / 1000)}s. Sign in as demo_md, demo_admin, demo_pd, demo_pd_north, demo_pd_south or demo_viewer with DEMO_ACCOUNT_PASSWORD.`);
  log('Coverage: npm run db:seed-demo-environment -- --report');
}

main()
  .then(() => pool.end())
  .catch((err: unknown) => {
    process.stderr.write(`${err instanceof Error ? (err.stack ?? err.message) : String(err)}\n`);
    return pool.end().finally(() => process.exit(1));
  });
