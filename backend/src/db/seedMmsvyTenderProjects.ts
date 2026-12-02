/**
 * Dummy-data seeder for the MMSVY scheme (bhaveshTask.md Task 2): 15
 * Tender-stage projects under "Mukhyamantri Samagra Shahri Vikas Yojana
 * (MMSVY)", the Tender-Dashboard-only scheme added by drizzle/0022.
 *
 * Every field a user can see or edit is filled — Basic Info, Contract &
 * Security, insurance, EMD, payments, progress, O&M, MPR and remarks — so
 * the Tender Dashboard and the project detail show complete records. The
 * soft-removed legacy columns (project_stage, work_type, current_phase) are
 * left empty on purpose: the UI no longer shows them and new writes must not
 * populate them (see db/enums.ts).
 *
 * The records are spread over all 8 tender sub-stages, weighted towards the
 * five "pending" stages so the Cumulative Pending Projects box has real
 * numbers to show.
 *
 * Goes through createProject, the same service the API uses, so each record
 * passes the normal validation (including the rule that MMSVY projects stay
 * in the Tender stage) and gets a real "Created" audit entry. Idempotent:
 * a project whose name already exists is skipped.
 *
 * Usage:
 *   npm run db:seed-mmsvy-tender
 */

import { eq, sql } from 'drizzle-orm';
import { db, pool } from './client.js';
import { assertDemoSeedingAllowed } from './seedGuard.js';
import { project } from './schema.js';
import type { TenderSubStage } from './enums.js';
import type { AuditActor } from '../lib/audit.js';
import { createProject } from '../services/projectsService.js';
import { createProjectSchema } from '../lib/projectFields.js';

const SEED_ACTOR: AuditActor = {
  userId: null,
  username: 'system:seed-mmsvy',
  role: 'MD',
};

export const MMSVY_SCHEME_NAME = 'Mukhyamantri Samagra Shahri Vikas Yojana (MMSVY)';

interface Town {
  city: string;
  district: string;
  division: string;
  lat: number;
  lng: number;
}

/** City → district → BUIDCO division, as named in the lookup tables. */
const TOWNS: Town[] = [
  { city: 'Patna', district: 'Patna', division: 'Patna Bankipur', lat: 25.594, lng: 85.137 },
  { city: 'Gaya', district: 'Gaya', division: 'Gaya', lat: 24.796, lng: 85.008 },
  { city: 'Bhagalpur', district: 'Bhagalpur', division: 'Bhagalpur', lat: 25.244, lng: 86.972 },
  { city: 'Muzaffarpur', district: 'Muzaffarpur', division: 'Muzaffarpur', lat: 26.121, lng: 85.39 },
  { city: 'Darbhanga', district: 'Darbhanga', division: 'Darbhanga', lat: 26.152, lng: 85.897 },
  { city: 'Purnia', district: 'Purnia', division: 'Purnea', lat: 25.778, lng: 87.476 },
  { city: 'Begusarai', district: 'Begusarai', division: 'Begusarai', lat: 25.418, lng: 86.134 },
  { city: 'Munger', district: 'Munger', division: 'Munger', lat: 25.375, lng: 86.474 },
  { city: 'Biharsharif', district: 'Nalanda', division: 'Nalanda', lat: 25.197, lng: 85.523 },
  { city: 'Hajipur', district: 'Vaishali', division: 'Vaishali', lat: 25.686, lng: 85.209 },
  { city: 'Sitamarhi', district: 'Sitamarhi', division: 'Sitamarahi', lat: 26.594, lng: 85.481 },
  { city: 'Bettiah', district: 'West Champaran', division: 'West Champaran', lat: 26.802, lng: 84.503 },
  { city: 'Saharsa', district: 'Saharsa', division: 'Saharsa', lat: 25.88, lng: 86.596 },
  { city: 'Aurangabad', district: 'Aurangabad', division: 'Aurangabad', lat: 24.752, lng: 84.374 },
  { city: 'Kishanganj', district: 'Kishanganj', division: 'Kishanganj', lat: 26.093, lng: 87.95 },
];

/** Sector + the kind of work MMSVY funds in it. */
const WORKS: Array<{ sector: string; title: string; scope: string }> = [
  { sector: 'SWD', title: 'Integrated Storm Water Drainage', scope: 'Primary and secondary RCC drains with outfall structures' },
  { sector: 'Water Supply', title: 'Water Supply Augmentation', scope: 'Production wells, OHTs and HDPE distribution network with house connections' },
  { sector: 'Sewerage', title: 'Sewerage Network & STP', scope: 'Gravity sewer network, pumping stations and an SBR-based STP' },
  { sector: 'Crematorium', title: 'Modern Electric Crematorium', scope: 'Twin-furnace electric crematorium with prayer hall and landscaping' },
  { sector: 'Others', title: 'Urban Road & Junction Improvement', scope: 'Road widening, junction redesign, footpaths and street lighting' },
  { sector: 'Others', title: 'Vending Zone & Market Complex', scope: 'Organised vending zone, G+2 market complex and parking' },
  { sector: 'Others', title: 'Riverfront & Ghat Development', scope: 'Ghat steps, promenade, changing rooms and solar lighting' },
];

const CONTRACTORS = [
  'M/s Pataliputra Infracon Pvt. Ltd.',
  'M/s Vaishali Buildtech Ltd.',
  'M/s Gandak Engineering Works',
  'M/s Videha Construction Co.',
  'M/s Kosi Urban Infra Pvt. Ltd.',
  'M/s Nalanda Civil Projects Ltd.',
];
const PDS = [
  'Er. Abhishek Anand', 'Er. Priya Bharti', 'Er. Rajesh Mandal',
  'Er. Sunita Kumari', 'Er. Vikash Ranjan', 'Er. Nidhi Sinha',
];
const BANKS = ['State Bank of India', 'Punjab National Bank', 'Bank of Baroda', 'Canara Bank', 'Union Bank of India'];
const INSURERS = [
  'New India Assurance Co. Ltd.',
  'United India Insurance Co. Ltd.',
  'National Insurance Co. Ltd.',
  'The Oriental Insurance Co. Ltd.',
];
const OM_AGENCIES = ['Urban Local Body (Nagar Nigam)', 'Contractor (5-year O&M)', 'BUIDCO O&M Cell'];
const PRIORITIES = ['High', 'Medium', 'Low', 'High', 'Medium'] as const;
const STATUSES = ['Not Started', 'In Progress', 'Delayed', 'On Hold', 'Not Started'] as const;
const CONTRACT_TYPES = ['Work Contract', 'Work Contract', 'Service Contract', 'Work Contract', 'O&M Contract'] as const;

/** 12 of 15 in the pending stages, at least one in every sub-stage. */
const SUB_STAGES: TenderSubStage[] = [
  'NIT Published', 'NIT Published', 'NIT Published',
  'Bid Submission (Open)', 'Bid Submission (Open)', 'Bid Submission (Open)',
  'Technical Evaluation', 'Technical Evaluation',
  'Financial Evaluation', 'Financial Evaluation',
  'Approval Process', 'Approval Process',
  'LoA Issued',
  'Agreement Signing',
  'Work Order Issued',
];

const DEPT_STUCK = [
  'Urban Development & Housing Department — technical sanction',
  'District Administration — land NOC',
  'Bihar State Pollution Control Board — consent to establish',
  'Water Resources Department — outfall clearance',
  'Tender Evaluation Committee — clarifications',
];

function pick<T>(arr: readonly T[], i: number): T {
  return arr[i % arr.length]!;
}

const pad2 = (n: number): string => String(n).padStart(2, '0');
const round2 = (n: number): number => Math.round(n * 100) / 100;

function buildRecord(i: number) {
  const town = TOWNS[i]!;
  const work = pick(WORKS, i);
  const status = pick(STATUSES, i);
  const seq = pad2(i + 1);
  const aa = round2(12 + (i % 8) * 4.75);
  const agreement = round2(aa * 0.94);
  const month = (i % 9) + 1; // 1..9

  return {
    town,
    sectorName: work.sector,
    tenderSubStage: SUB_STAGES[i]!,
    input: {
      projectName: `${town.city} ${work.title} (MMSVY Pkg-${seq})`,
      city: town.city,
      contractor: pick(CONTRACTORS, i),
      pd: pick(PDS, i),
      mainWork: `${work.scope} for ${town.city} under the Mukhyamantri Samagra Shahri Vikas Yojana.`,
      physicalWorkProgressNote: `Tender stage — survey, DPR and site handover readiness confirmed for ${town.city}.`,
      contractType: pick(CONTRACT_TYPES, i),
      sponsoringDept: 'Urban Development & Housing Department, Govt. of Bihar',
      implementingAgency: 'Bihar Urban Infrastructure Development Corporation (BUIDCO)',
      sanctionDate: `2026-${pad2(month)}-05`,
      projectBrief: `MMSVY package ${seq}: ${work.title.toLowerCase()} for ${town.city} (${town.district} district), procured through the Tender Dashboard.`,

      status,
      projectStageV2: 'Tender' as const,
      tenderSubStage: SUB_STAGES[i]!,
      nitNumber: `NIT/BUIDCO/MMSVY/2026/${String(201 + i)}`,
      nitDate: `2026-${pad2(Math.min(month + 1, 10))}-12`,
      plannedEndDate: `2028-${pad2(month)}-28`,
      revisedEndDate: `2028-${pad2(Math.min(month + 3, 12))}-28`,
      delayReason:
        status === 'Delayed'
          ? 'Bid submission deadline extended twice on bidder requests.'
          : 'No delay recorded — timeline as per sanctioned schedule.',
      deptStuckAt: pick(DEPT_STUCK, i),
      expectedCompletionDate: `2028-${pad2(Math.min(month + 3, 12))}-28`,
      expectedCompletionRaw: `Q${Math.min(Math.ceil((month + 3) / 3), 4)} 2028`,

      priority: pick(PRIORITIES, i),
      sanctionedCostCr: round2(aa * 1.08),
      aaAmountCr: aa,
      revisedAaAmountCr: round2(aa * 1.03),
      agreementAmountCr: agreement,
      physicalProgressPct: i % 4,
      financialProgressCr: round2(aa * 0.02),
      financialProgressPct: 2,
      scheduledProgressPct: 5 + (i % 3),

      agreementNumber: `BUIDCO/MMSVY/AGR/2026/${String(301 + i)}`,
      agreementDate: `2026-${pad2(Math.min(month + 2, 11))}-20`,
      appointedDate: `2026-${pad2(Math.min(month + 2, 11))}-27`,
      contractValueCr: agreement,
      mobAdvanceIssuedCr: round2(agreement * 0.05),
      mobAdvanceRecoveredCr: round2(agreement * 0.01),
      advanceOutstandingCr: round2(agreement * 0.04),
      retentionMoneyHeldCr: round2(agreement * 0.005),
      pbgNumber: `PBG/${pick(BANKS, i).split(' ').map((w) => w[0]).join('')}/2026/${String(401 + i)}`,
      pbgAmountCr: round2(agreement * 0.05),
      pbgExpiryDate: `2029-${pad2(month)}-28`,
      pbgIssuingBank: pick(BANKS, i),

      insurancePolicyNo: `CAR/2026/${String(5001 + i)}`,
      insurer: pick(INSURERS, i),
      insuredAmountCr: agreement,
      insuranceStartDate: `2026-${pad2(Math.min(month + 2, 11))}-27`,
      insuranceExpiryDate: `2028-${pad2(Math.min(month + 3, 12))}-28`,
      emdAmountCr: round2(aa * 0.02),
      emdRefNumber: `EMD/MMSVY/${String(601 + i)}`,
      emdDate: `2026-${pad2(Math.min(month + 1, 10))}-25`,
      totalPaymentsCr: round2(aa * 0.02),
      lastPaymentDate: `2026-${pad2(Math.min(month + 2, 11))}-15`,
      lastRaBillNo: `RA-${pad2((i % 3) + 1)}`,

      geoTaggingUrl: `https://www.google.com/maps?q=${town.lat},${town.lng}`,
      remark: `MMSVY Pkg-${seq}: ${SUB_STAGES[i]} — follow up with ${pick(DEPT_STUCK, i + 1).split(' — ')[0]}.`,

      omApplicable: true,
      omStartDate: `2028-${pad2(Math.min(month + 4, 12))}-01`,
      omPeriodMonths: 60,
      omEndDate: `2033-${pad2(Math.min(month + 4, 12))}-01`,
      omAgency: pick(OM_AGENCIES, i),
      omStatusOverride: 'Not Started' as const,
      omRemarks: 'O&M to begin after commissioning and trial run.',

      mprMonth: '2026-10',
      fundReceivedCr: round2(aa * 0.1),
      expenditureCentralRaw: '0.00 Cr (state-funded scheme)',
      expenditureStateRaw: `${round2(aa * 0.02).toFixed(2)} Cr`,
      manpowerEngagedRaw: `${12 + i} (survey and site preparation)`,
      mainComponentScope: work.scope,
      progressPrevMonthRaw: 'Tender documents finalised',
      progressThisMonthRaw: `Tender at ${SUB_STAGES[i]}`,
      mprRemark: `Monthly progress — tender at ${SUB_STAGES[i]}.`,
    },
  };
}

async function main(): Promise<void> {
  await assertDemoSeedingAllowed('seedMmsvyTenderProjects');

  const [sectorRows, districtRows, divisionRows, schemeRows] = await Promise.all([
    db.query.sector.findMany(),
    db.query.district.findMany(),
    db.query.division.findMany(),
    db.query.scheme.findMany(),
  ]);
  const sectorByName = new Map(sectorRows.map((s) => [s.sectorName, s.sectorId]));
  const districtByName = new Map(districtRows.map((d) => [d.districtName, d.districtId]));
  const divisionByName = new Map(divisionRows.map((d) => [d.divisionName, d.divisionId]));
  const mmsvy = schemeRows.find((s) => s.schemeName === MMSVY_SCHEME_NAME);
  if (!mmsvy) {
    throw new Error(`Scheme "${MMSVY_SCHEME_NAME}" not found — run npm run db:migrate first (drizzle/0022).`);
  }

  let created = 0;
  let skipped = 0;
  for (let i = 0; i < TOWNS.length; i++) {
    const rec = buildRecord(i);
    const [existing] = await db
      .select({ projectId: project.projectId })
      .from(project)
      .where(eq(project.projectName, rec.input.projectName))
      .limit(1);
    if (existing) {
      process.stdout.write(`skip  ${rec.input.projectName} (already exists)\n`);
      skipped++;
      continue;
    }

    const sectorId = sectorByName.get(rec.sectorName);
    const districtId = districtByName.get(rec.town.district);
    const divisionId = divisionByName.get(rec.town.division);
    if (!sectorId || !districtId || !divisionId) {
      throw new Error(
        `Lookup missing for ${rec.input.projectName}: sector=${rec.sectorName} district=${rec.town.district} division=${rec.town.division}`,
      );
    }

    const parsed = createProjectSchema.parse({
      ...rec.input,
      sectorId,
      districtId,
      divisionId,
      schemes: [mmsvy.schemeId],
    });
    const createdProject = await createProject(parsed, SEED_ACTOR);
    // last_updated is maintained by an UPDATE trigger (fn_touch_last_updated),
    // so a freshly inserted row has none. Stamp it, as the first edit would,
    // so the Tender Dashboard's Last Updated column is filled too.
    await db
      .update(project)
      .set({ lastUpdated: sql`now()` })
      .where(eq(project.projectId, createdProject.projectId));
    process.stdout.write(`apply ${rec.input.projectName} [${rec.tenderSubStage}]\n`);
    created++;
  }

  process.stdout.write(`MMSVY seed complete — ${created} created, ${skipped} skipped.\n`);
}

main()
  .catch((err) => {
    process.stderr.write(`${err instanceof Error ? err.stack ?? err.message : String(err)}\n`);
    process.exitCode = 1;
  })
  .finally(() => {
    void pool.end();
  });
