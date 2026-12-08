/**
 * Demo data for the dashboard sort / filter work (bhaveshTask.md §14).
 *
 * The existing seeders already give every module plenty of rows. This one
 * fills the gaps that made some of the new sorts and filters hard to show:
 *
 *   - 8 projects with alerts and dates the portfolio was missing — a PBG
 *     and an insurance policy expiring within 30 days, an O&M contract
 *     handed over to the ULB, overdue and future completions, three tender
 *     projects at different sub-stages with Department / Agreement Number
 *     and spread-out NIT dates, and "Last Updated" spread over four months
 *     (the existing rows cluster on six days). Five carry a Funds & UC
 *     entry covering every UC state, and two carry a CoS/EoT record;
 *   - 10 Pre-Monsoon topics with deadlines either side of today (every
 *     existing deadline has passed) and every priority;
 *   - 6 user accounts with a mix of roles, active / inactive status,
 *     "Created by" and "Last login" values (no user was inactive and only
 *     two had a "Created by").
 *
 * Kept apart from real records:
 *   - every project name and Pre-Monsoon topic ends in "(Demo)", and every
 *     username starts with "demo_sample_";
 *   - it only ever creates records: no existing row is changed;
 *   - --remove deletes exactly the records listed here (matched by name),
 *     through the same delete services the API uses;
 *   - the demo accounts get a random password nobody knows (never printed),
 *     so they can't be signed in to; three are inactive as well;
 *   - assertDemoSeedingAllowed() refuses to run against production.
 *
 * Everything is written through the services the API routes use
 * (createProject, createFundsUc, createCosEot, createPreMonsoon,
 * createUser), so each record gets the normal validation and audit trail.
 * Re-running skips anything that already exists.
 *
 * Usage:
 *   npm run db:seed-dashboard-demo              add the records
 *   npm run db:seed-dashboard-demo -- --remove  delete them again
 */
import { randomBytes } from 'node:crypto';
import { and, eq, inArray, like, sql } from 'drizzle-orm';
import { db, pool } from './client.js';
import { assertDemoSeedingAllowed } from './seedGuard.js';
import { appUser, division, preMonsoonItem, project, scheme, sector } from './schema.js';
import { FINAL_TENDER_SUB_STAGE, type FundingSource, type FundSanctionAgency, type Priority, type ProjectStatus, type TenderSubStage, type UcSentTo } from './enums.js';
import type { AuditActor } from '../lib/audit.js';
import { createProjectSchema } from '../lib/projectFields.js';
import { cosEotCreateSchema, createCosEot } from '../services/cosEotService.js';
import { createFundsUc, fundsUcCreateSchema } from '../services/fundsUcService.js';
import { createPreMonsoon, deletePreMonsoon } from '../services/preMonsoonService.js';
import { createProject, deleteProject, updateProject } from '../services/projectsService.js';
import { createUser, deleteUser, updateUser } from '../services/usersService.js';

const SEED_ACTOR: AuditActor = { userId: null, username: 'system:seed-dashboard-demo', role: 'MD' };
const USER_PREFIX = 'demo_sample_';

/* ───────────────────────────── dates ───────────────────────────── */

const DAY_MS = 86_400_000;
const today = new Date();
today.setHours(0, 0, 0, 0);

/** YYYY-MM-DD for today ± `days`, in local time. */
function dayOffset(days: number): string {
  const d = new Date(today.getTime() + days * DAY_MS);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/* ──────────────────────────── projects ──────────────────────────── */

interface FundsSpec {
  fundingSource: FundingSource;
  agency: FundSanctionAgency;
  sanctioned: number;
  releasedToUdhd: number | null;
  opening: number;
  received: number;
  paid: number;
  /** Days before today the UC went in; null = not sent. */
  ucAgoDays: number | null;
  ucSentTo?: UcSentTo;
  ucCertified?: number;
}

interface ProjectSpec {
  name: string;
  city: string;
  status: ProjectStatus;
  priority: Priority;
  stage: 'Construction' | 'O&M' | 'Tender';
  tenderSubStage?: TenderSubStage;
  aaCr: number;
  agreementCr: number | null;
  physicalPct: number;
  financialPct: number;
  expectedCompletionDays: number;
  /** PBG / insurance expiry, in days from today (negative = expired). */
  pbgDays: number | null;
  insuranceDays: number | null;
  om?: { startDays: number; months: number; override?: 'Handed Over to ULB' };
  nitDays: number | null;
  sponsoringDept: string;
  agreementNumber: string | null;
  /** "Last Updated", in days before today. */
  updatedAgoDays: number;
  funds?: FundsSpec;
  cos?: { daysAgo: number; amountCr: number; variationPct: number; eotDays: number | null };
}

const SPECS: ProjectSpec[] = [
  {
    name: 'Hajipur Storm Water Drain Phase II (Demo)',
    city: 'Hajipur', status: 'In Progress', priority: 'High', stage: 'Construction',
    aaCr: 118.4, agreementCr: 109.75, physicalPct: 46, financialPct: 41, expectedCompletionDays: 210,
    pbgDays: 12, insuranceDays: 240, nitDays: -540,
    sponsoringDept: 'Urban Development & Housing Department', agreementNumber: 'BUIDCO/AGR/2025/HJP-SWD-02',
    updatedAgoDays: 1,
    funds: { fundingSource: 'Central - State Share', agency: 'MoHUA – Govt. of India', sanctioned: 118.4, releasedToUdhd: 70, opening: 4, received: 58, paid: 49.5, ucAgoDays: 35, ucSentTo: 'MoHUA / SPMG', ucCertified: 40 },
    cos: { daysAgo: 64, amountCr: 6.2, variationPct: 5.6, eotDays: null },
  },
  {
    name: 'Bettiah Water Supply Augmentation (Demo)',
    city: 'Bettiah', status: 'Delayed', priority: 'High', stage: 'Construction',
    aaCr: 86.9, agreementCr: 81.2, physicalPct: 63, financialPct: 58, expectedCompletionDays: -45,
    pbgDays: -20, insuranceDays: 9, nitDays: -720,
    sponsoringDept: 'Urban Development & Housing Department', agreementNumber: 'BUIDCO/AGR/2024/BTH-WS-11',
    updatedAgoDays: 9,
    funds: { fundingSource: 'State Funded', agency: 'UDHD – Govt. of Bihar', sanctioned: 86.9, releasedToUdhd: 86.9, opening: 0, received: 61, paid: 57.3, ucAgoDays: 150, ucSentTo: 'UDHD, Govt. of Bihar', ucCertified: 38 },
    cos: { daysAgo: 12, amountCr: 3.4, variationPct: 4.2, eotDays: 120 },
  },
  {
    name: 'Motihari Sewerage Network Zone C (Demo)',
    city: 'Motihari', status: 'On Hold', priority: 'Medium', stage: 'Construction',
    aaCr: 152.6, agreementCr: 140.1, physicalPct: 22, financialPct: 18, expectedCompletionDays: 95,
    pbgDays: 310, insuranceDays: -60, nitDays: -400,
    sponsoringDept: 'Namami Gange Programme, NMCG', agreementNumber: 'BUIDCO/AGR/2025/MTH-SEW-C',
    updatedAgoDays: 33,
    funds: { fundingSource: 'Central - Non-EAP', agency: 'NMCG – Govt. of India', sanctioned: 152.6, releasedToUdhd: 60, opening: 0, received: 31, paid: 26.8, ucAgoDays: null },
  },
  {
    name: 'Siwan Riverfront Crematorium (Demo)',
    city: 'Siwan', status: 'Completed', priority: 'Low', stage: 'O&M',
    aaCr: 21.3, agreementCr: 19.8, physicalPct: 100, financialPct: 96, expectedCompletionDays: -260,
    pbgDays: 420, insuranceDays: 150, om: { startDays: -250, months: 60 }, nitDays: -1100,
    sponsoringDept: 'Namami Gange Programme, NMCG', agreementNumber: 'BUIDCO/AGR/2023/SWN-CRM-01',
    updatedAgoDays: 52,
    funds: { fundingSource: 'Central - Non-EAP', agency: 'NMCG – Govt. of India', sanctioned: 21.3, releasedToUdhd: 21.3, opening: 0, received: 20.4, paid: 19.9, ucAgoDays: 20, ucSentTo: 'NMCG', ucCertified: 19.9 },
  },
  {
    name: 'Chhapra STP and Pumping Station (Demo)',
    city: 'Chhapra', status: 'Completed', priority: 'N/A', stage: 'O&M',
    aaCr: 64.75, agreementCr: 60.4, physicalPct: 100, financialPct: 100, expectedCompletionDays: -900,
    pbgDays: -400, insuranceDays: -300, om: { startDays: -880, months: 24, override: 'Handed Over to ULB' }, nitDays: -1500,
    sponsoringDept: 'Urban Development & Housing Department', agreementNumber: 'BUIDCO/AGR/2022/CPR-STP-04',
    updatedAgoDays: 120,
    funds: { fundingSource: 'Central - EAP', agency: 'Other Central Ministry', sanctioned: 64.75, releasedToUdhd: null, opening: 2.5, received: 60.4, paid: 60.4, ucAgoDays: null },
  },
  {
    name: 'Sasaram Solid Waste Transfer Station (Demo)',
    city: 'Sasaram', status: 'Not Started', priority: 'Medium', stage: 'Tender', tenderSubStage: 'NIT Published',
    aaCr: 38.2, agreementCr: null, physicalPct: 0, financialPct: 0, expectedCompletionDays: 640,
    pbgDays: null, insuranceDays: null, nitDays: -10,
    sponsoringDept: 'Urban Development & Housing Department', agreementNumber: null,
    updatedAgoDays: 4,
  },
  {
    name: 'Aurangabad Drainage Master Plan Works (Demo)',
    city: 'Aurangabad', status: 'Not Started', priority: 'High', stage: 'Tender', tenderSubStage: 'Technical Evaluation',
    aaCr: 97.5, agreementCr: null, physicalPct: 0, financialPct: 0, expectedCompletionDays: 820,
    pbgDays: null, insuranceDays: null, nitDays: -75,
    sponsoringDept: 'Public Health Engineering Department', agreementNumber: null,
    updatedAgoDays: 17,
  },
  {
    name: 'Jehanabad Water Treatment Plant (Demo)',
    city: 'Jehanabad', status: 'Delayed', priority: 'Low', stage: 'Tender', tenderSubStage: 'LoA Issued',
    aaCr: 55.6, agreementCr: 52.9, physicalPct: 0, financialPct: 0, expectedCompletionDays: 500,
    pbgDays: null, insuranceDays: null, nitDays: -150,
    sponsoringDept: 'Bihar Urban Infrastructure Development Corporation', agreementNumber: 'BUIDCO/AGR/2026/JHB-WTP-07',
    updatedAgoDays: 80,
  },
];

/* ─────────────────────────── pre-monsoon ─────────────────────────── */

const PRE_MONSOON: Array<{ topic: string; priority: Priority; deadlineDays: number | null }> = [
  { topic: 'Desilting audit of trunk drains — Hajipur and Chhapra (Demo)', priority: 'High', deadlineDays: -40 },
  { topic: 'Repair of breached drain walls at low-lying wards (Demo)', priority: 'High', deadlineDays: -6 },
  { topic: 'Load test of sewage pumping station DG sets (Demo)', priority: 'High', deadlineDays: 5 },
  { topic: 'Mock drill with ULB quick-response teams (Demo)', priority: 'Medium', deadlineDays: 14 },
  { topic: 'Procurement of spare submersible pump sets (Demo)', priority: 'Medium', deadlineDays: 30 },
  { topic: 'Update of waterlogging hotspot register (Demo)', priority: 'Medium', deadlineDays: 60 },
  { topic: 'Cleaning of road-side catch pits — Motihari (Demo)', priority: 'Low', deadlineDays: 90 },
  { topic: 'Signage at underpasses prone to flooding (Demo)', priority: 'Low', deadlineDays: 150 },
  { topic: 'Review of rain-gauge data sharing with IMD (Demo)', priority: 'N/A', deadlineDays: null },
  { topic: 'Inventory of sandbags and dewatering hoses (Demo)', priority: 'Medium', deadlineDays: null },
];

/* ───────────────────────────── users ───────────────────────────── */

interface UserSpec {
  username: string;
  fullName: string;
  role: 'Admin' | 'PD' | 'Viewer';
  active: boolean;
  /** Who creates it: an existing demo account (falls back to the seed). */
  createdBy: 'demo_md' | 'demo_admin' | null;
  /** Hours before now of the last sign-in; null = never signed in. */
  lastLoginAgoHours: number | null;
}

const USERS: UserSpec[] = [
  { username: `${USER_PREFIX}viewer_1`, fullName: 'Sample Viewer One (Demo)', role: 'Viewer', active: true, createdBy: 'demo_admin', lastLoginAgoHours: 2 },
  { username: `${USER_PREFIX}viewer_2`, fullName: 'Sample Viewer Two (Demo)', role: 'Viewer', active: false, createdBy: 'demo_admin', lastLoginAgoHours: 95 * 24 },
  { username: `${USER_PREFIX}pd_1`, fullName: 'Sample PD One (Demo)', role: 'PD', active: true, createdBy: 'demo_admin', lastLoginAgoHours: 6 * 24 },
  { username: `${USER_PREFIX}pd_2`, fullName: 'Sample PD Two (Demo)', role: 'PD', active: false, createdBy: 'demo_md', lastLoginAgoHours: null },
  { username: `${USER_PREFIX}admin_1`, fullName: 'Sample Admin One (Demo)', role: 'Admin', active: false, createdBy: 'demo_md', lastLoginAgoHours: 40 * 24 },
  { username: `${USER_PREFIX}viewer_3`, fullName: 'Sample Viewer Three (Demo)', role: 'Viewer', active: true, createdBy: null, lastLoginAgoHours: null },
];

/* ───────────────────────────── seed ───────────────────────────── */

async function seedProjects(): Promise<void> {
  const [divs, schemes, sectors] = await Promise.all([
    db.select().from(division),
    db.select().from(scheme),
    db.select().from(sector),
  ]);
  // Portfolio schemes only: a tender-dashboard-only scheme (MMSVY) would
  // hide the project from every screen but the Tender dashboard.
  const portfolioSchemes = schemes.filter((s) => !s.tenderDashboardOnly);
  if (divs.length === 0 || portfolioSchemes.length === 0 || sectors.length === 0) {
    throw new Error('Nothing was written: this database has no divisions, schemes or sectors to attach the demo projects to.');
  }
  const pick = <T>(list: T[], i: number): T => list[i % list.length]!;

  let created = 0;
  const backdate: Array<{ projectId: string; agoDays: number }> = [];
  for (const [i, s] of SPECS.entries()) {
    const [existing] = await db.select({ id: project.projectId }).from(project).where(eq(project.projectName, s.name)).limit(1);
    if (existing) {
      process.stdout.write(`skip  ${s.name}\n`);
      continue;
    }
    const input = createProjectSchema.parse({
      projectName: s.name,
      // Spread over divisions / sectors that are far apart in the list.
      divisionId: pick(divs, i * 5 + 3).divisionId,
      sectorId: pick(sectors, i).sectorId,
      schemes: [pick(portfolioSchemes, i).schemeId],
      city: s.city,
      contractor: s.stage === 'Tender' ? null : `M/s ${s.city} Infra Projects Pvt. Ltd.`,
      pd: 'Er. Sample PD (Demo)',
      mainWork: `Demo record for dashboard sorting and filtering — ${s.city}.`,
      contractType: 'Work Contract',
      sponsoringDept: s.sponsoringDept,
      implementingAgency: 'BUIDCO',
      projectBrief: 'Sample project added by seedDashboardDemoData — not a real BUIDCO record.',
      // Every project starts in Tender (the service enforces it); built
      // ones are advanced below, the way a real project moves.
      projectStageV2: 'Tender',
      status: s.status,
      priority: s.priority,
      aaAmountCr: s.aaCr,
      agreementAmountCr: s.agreementCr,
      agreementNumber: s.agreementNumber,
      physicalProgressPct: s.physicalPct,
      financialProgressPct: s.financialPct,
      financialProgressCr: s.agreementCr ? +((s.agreementCr * s.financialPct) / 100).toFixed(2) : null,
      plannedEndDate: dayOffset(s.expectedCompletionDays - 60),
      expectedCompletionDate: dayOffset(s.expectedCompletionDays),
      pbgExpiryDate: s.pbgDays === null ? null : dayOffset(s.pbgDays),
      pbgAmountCr: s.pbgDays === null || !s.agreementCr ? null : +(s.agreementCr * 0.05).toFixed(2),
      insuranceExpiryDate: s.insuranceDays === null ? null : dayOffset(s.insuranceDays),
      insuranceStartDate: s.insuranceDays === null ? null : dayOffset(s.insuranceDays - 730),
      omApplicable: Boolean(s.om),
      omStartDate: s.om ? dayOffset(s.om.startDays) : null,
      omPeriodMonths: s.om?.months ?? null,
      omStatusOverride: s.om?.override ?? null,
      nitNumber: s.nitDays === null ? null : `NIT/BUIDCO/DEMO/${String(i + 1).padStart(2, '0')}`,
      nitDate: s.nitDays === null ? null : dayOffset(s.nitDays),
    });
    const row = await createProject(input, SEED_ACTOR);
    if (s.stage === 'Tender') {
      if (s.tenderSubStage && s.tenderSubStage !== 'NIT Published') {
        await updateProject(row.projectId, { tenderSubStage: s.tenderSubStage }, SEED_ACTOR, null, { allowSubStageWrite: true });
      }
    } else {
      await updateProject(row.projectId, { tenderSubStage: FINAL_TENDER_SUB_STAGE }, SEED_ACTOR, null, { allowSubStageWrite: true });
      await updateProject(row.projectId, { projectStageV2: 'Construction' }, SEED_ACTOR);
      if (s.stage === 'O&M') await updateProject(row.projectId, { projectStageV2: 'O&M' }, SEED_ACTOR);
    }

    if (s.funds) {
      const f = s.funds;
      await createFundsUc(
        fundsUcCreateSchema.parse({
          projectId: row.projectId,
          fundingSource: f.fundingSource,
          fundSanctionAgency: f.agency,
          fundSanctionedAmountCr: f.sanctioned,
          sanctionNo: `SANC/DEMO/${String(i + 1).padStart(2, '0')}`,
          sanctionDate: dayOffset(-700 - i * 30),
          centralSharePct: f.fundingSource === 'Central - State Share' ? 60 : null,
          stateSharePct: f.fundingSource === 'Central - State Share' ? 40 : null,
          fundReleasedToUdhdCr: f.releasedToUdhd,
          openingBalanceCr: f.opening,
          grantReceivedCr: f.received,
          expenditureIncurredCr: f.paid,
          ucSubmittedDate: f.ucAgoDays === null ? null : dayOffset(-f.ucAgoDays),
          ucSentTo: f.ucSentTo ?? null,
          ucAmountCertifiedCr: f.ucCertified ?? null,
          remarks: 'Demo figures — not real BUIDCO data.',
        }),
        SEED_ACTOR,
      );
    }
    if (s.cos) {
      const c = s.cos;
      // Parsed by the route's own schema, which also normalises the amounts.
      await createCosEot(
        row.projectId,
        cosEotCreateSchema.parse({
          cosNumber: `COS-D${i + 1}`,
          cosDate: dayOffset(-c.daysAgo),
          category: c.eotDays ? 'QUANTITY VARIATION' : 'SCOPE ADDITION',
          cosAmountCr: c.amountCr,
          variationPct: c.variationPct,
          eotNumber: c.eotDays ? `EOT-D${i + 1}` : null,
          eotDaysGranted: c.eotDays,
          timeLinked: c.eotDays !== null,
          originalEndDate: c.eotDays ? dayOffset(s.expectedCompletionDays - c.eotDays) : null,
          newEndDate: c.eotDays ? dayOffset(s.expectedCompletionDays) : null,
        }),
        SEED_ACTOR,
      );
    }

    backdate.push({ projectId: row.projectId, agoDays: s.updatedAgoDays });
    process.stdout.write(`add   ${s.name} [${s.tenderSubStage ?? s.stage}, ${s.status}]\n`);
    created++;
  }
  await backdateLastUpdated(backdate);
  process.stdout.write(`Projects: ${created} added.\n`);
}

/**
 * Spreads "Last Updated" over the past four months for the projects this
 * run just created. The column is stamped with now() by an UPDATE trigger
 * (fn_touch_last_updated), so the trigger is switched off for these
 * statements only — inside a transaction, so it is back on even if one fails.
 */
async function backdateLastUpdated(list: Array<{ projectId: string; agoDays: number }>): Promise<void> {
  if (list.length === 0) return;
  await db.transaction(async (tx) => {
    await tx.execute(sql`ALTER TABLE project DISABLE TRIGGER trg_project_touch`);
    for (const { projectId, agoDays } of list) {
      await tx
        .update(project)
        .set({ lastUpdated: new Date(Date.now() - agoDays * DAY_MS) })
        .where(eq(project.projectId, projectId));
    }
    await tx.execute(sql`ALTER TABLE project ENABLE TRIGGER trg_project_touch`);
  });
}

async function seedPreMonsoon(): Promise<void> {
  let created = 0;
  for (const item of PRE_MONSOON) {
    const [existing] = await db.select({ id: preMonsoonItem.itemId }).from(preMonsoonItem).where(eq(preMonsoonItem.topic, item.topic)).limit(1);
    if (existing) continue;
    await createPreMonsoon(
      { topic: item.topic, priority: item.priority, deadlineDate: item.deadlineDays === null ? null : dayOffset(item.deadlineDays) },
      SEED_ACTOR,
    );
    created++;
  }
  process.stdout.write(`Pre-Monsoon topics: ${created} added.\n`);
}

async function seedUsers(): Promise<void> {
  const creators = await db
    .select({ userId: appUser.userId, username: appUser.username, role: appUser.role })
    .from(appUser)
    .where(inArray(appUser.username, ['demo_md', 'demo_admin']));
  const actorFor = (who: UserSpec['createdBy']): AuditActor => {
    const c = who ? creators.find((u) => u.username === who) : undefined;
    return c ? { userId: c.userId, username: c.username, role: c.role as AuditActor['role'] } : SEED_ACTOR;
  };
  // PD accounts need a division; two different ones for variety.
  const divisionIds = (await db.select({ id: division.divisionId }).from(division).orderBy(division.divisionId).limit(2)).map((d) => d.id);

  let created = 0;
  for (const [i, u] of USERS.entries()) {
    const [existing] = await db.select({ id: appUser.userId }).from(appUser).where(eq(appUser.username, u.username)).limit(1);
    if (existing) continue;
    let actor = actorFor(u.createdBy);
    // Only an MD can create an Admin.
    if (u.role === 'Admin' && actor.role !== 'MD') actor = SEED_ACTOR;
    const row = await createUser(
      {
        username: u.username,
        // Random and never shown: these accounts exist to be listed, not used.
        password: randomBytes(24).toString('base64url'),
        fullName: u.fullName,
        role: u.role,
        ...(u.role === 'PD' && divisionIds.length > 0 ? { divisions: [divisionIds[i % divisionIds.length]!] } : {}),
      },
      actor,
    );
    if (!u.active) await updateUser(row.userId, { isActive: false }, SEED_ACTOR);
    // Sign-in time is only ever written by the login flow; set it directly.
    await db
      .update(appUser)
      .set({ lastLogin: u.lastLoginAgoHours === null ? null : new Date(Date.now() - u.lastLoginAgoHours * 3_600_000) })
      .where(eq(appUser.userId, row.userId));
    created++;
  }
  process.stdout.write(`Users: ${created} added.\n`);
}

/* ──────────────────────────── remove ──────────────────────────── */

async function removeAll(): Promise<void> {
  const projects = await db
    .select({ id: project.projectId, name: project.projectName })
    .from(project)
    .where(and(inArray(project.projectName, SPECS.map((s) => s.name)), like(project.projectName, '%(Demo)')));
  for (const p of projects) await deleteProject(p.id, SEED_ACTOR);

  const topics = await db
    .select({ id: preMonsoonItem.itemId })
    .from(preMonsoonItem)
    .where(inArray(preMonsoonItem.topic, PRE_MONSOON.map((t) => t.topic)));
  for (const t of topics) await deletePreMonsoon(t.id, SEED_ACTOR);

  const users = await db
    .select({ id: appUser.userId })
    .from(appUser)
    .where(inArray(appUser.username, USERS.map((u) => u.username)));
  for (const u of users) await deleteUser(u.id, SEED_ACTOR);

  process.stdout.write(`Removed ${projects.length} project(s), ${topics.length} Pre-Monsoon topic(s), ${users.length} user(s).\n`);
}

async function main(): Promise<void> {
  await assertDemoSeedingAllowed('seedDashboardDemoData');
  if (process.argv.includes('--remove')) {
    await removeAll();
    return;
  }
  await seedProjects();
  await seedPreMonsoon();
  await seedUsers();
  process.stdout.write('Dashboard demo data ready. Remove it with: npm run db:seed-dashboard-demo -- --remove\n');
}

main()
  .then(() => pool.end())
  .catch((err: unknown) => {
    process.stderr.write(`${err instanceof Error ? (err.stack ?? err.message) : String(err)}\n`);
    return pool.end().finally(() => process.exit(1));
  });
