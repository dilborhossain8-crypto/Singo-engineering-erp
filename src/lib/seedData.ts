interface SeedEntry {
  collection: 'companies' | 'masterItems' | 'tenders' | 'projects' | 'operations' | 'approvals';
  id: string;
  data: Record<string, unknown>;
}

export function buildSeedBatch(ownerId: string, workspaceId: string): SeedEntry[] {
  const base = { ownerId, workspaceId };

  return [
    // Module A: Multi-Company & JV Entities
    {
      collection: 'companies',
      id: 'seed-cmp-seipl',
      data: { ...base, code: 'SEIPL-HQ', name: 'Singo Engineering India Pvt Ltd', entityType: 'Parent', gstin: '19AABCS1429B1Z5', pan: 'AABCS1429B', sharePercent: 100, leadPartner: 'Singo Engineering', status: 'active' },
    },
    {
      collection: 'companies',
      id: 'seed-cmp-jv-nhai',
      data: { ...base, code: 'SINGO-KNR-JV', name: 'Singo-KNR Highway Consortium JV', entityType: 'Joint Venture', gstin: '10AAKCS8821K1Z2', pan: 'AAKCS8821K', sharePercent: 60, leadPartner: 'Singo Engineering India Pvt Ltd', status: 'active' },
    },
    {
      collection: 'companies',
      id: 'seed-cmp-infra',
      data: { ...base, code: 'SINGO-MECH', name: 'Singo Fabrication & P&M Division', entityType: 'Division', gstin: '19AABCS1429B2Z4', pan: 'AABCS1429B', sharePercent: 100, leadPartner: 'Singo Engineering', status: 'active' },
    },

    // Module A: Master Libraries (Material/HSN, Labor, Equipment, SOR/DSR)
    {
      collection: 'masterItems',
      id: 'seed-mst-cement',
      data: { ...base, category: 'Material', code: 'MAT-CEM-OPC43', name: 'OPC 43 Grade Cement (50 kg Bag)', hsnOrRef: 'HSN 2523', unit: 'Bag', standardRate: 395, gstRate: 28, sector: 'BOTH' },
    },
    {
      collection: 'masterItems',
      id: 'seed-mst-steel',
      data: { ...base, category: 'Material', code: 'MAT-TMT-FE550D', name: 'TMT Steel Bar Fe-550D (12mm–25mm)', hsnOrRef: 'HSN 7214', unit: 'MT', standardRate: 58500, gstRate: 18, sector: 'BOTH' },
    },
    {
      collection: 'masterItems',
      id: 'seed-mst-mason',
      data: { ...base, category: 'Labor Trade', code: 'LAB-MASON-SK', name: 'Skilled Mason (Civil / RCC)', hsnOrRef: 'CLRA Cat-A', unit: 'Manday', standardRate: 850, gstRate: 0, sector: 'BOTH' },
    },
    {
      collection: 'masterItems',
      id: 'seed-mst-excv',
      data: { ...base, category: 'Equipment', code: 'EQP-EXC-200', name: 'Hydraulic Excavator 20T Class', hsnOrRef: 'SAC 9973', unit: 'Hour', standardRate: 2450, gstRate: 18, sector: 'BOTH' },
    },
    {
      collection: 'masterItems',
      id: 'seed-mst-sor',
      data: { ...base, category: 'SOR/DSR', code: 'DSR-5-1-2', name: 'RCC M25 in Foundation & Footings', hsnOrRef: 'CPWD DSR 2023 · 5.1.2', unit: 'Cum', standardRate: 8640, gstRate: 18, sector: 'GOV' },
    },

    // Module B: Tenders & EMD/BG Register
    {
      collection: 'tenders',
      id: 'seed-tnd-nhai',
      data: { ...base, tenderNo: 'NHAI/WB/2027/PKG-4', title: 'Four-Laning of NH-116B Bypass & Minor Bridges', portal: 'CPPP', sector: 'GOV', authority: 'NHAI RO Kolkata', dueDate: '2027-01-24', estimatedValue: 184000000, emdAmount: 1840000, bgType: 'Bid Security', bgExpiry: '2027-06-30', overheadPercent: 10, profitPercent: 12, jvPartner: 'KNR Construction', jvSharePercent: 40, status: 'Pre-Bid', notes: 'Pre-bid queries submitted regarding ROB span revision.' },
    },
    {
      collection: 'tenders',
      id: 'seed-tnd-jjm',
      data: { ...base, tenderNo: 'PHED/JJM/2027/112', title: 'Jal Jeevan Mission Overhead Tanks & Distribution Grid', portal: 'State e-Proc', sector: 'GOV', authority: 'PHED West Bengal', dueDate: '2027-02-05', estimatedValue: 62500000, emdAmount: 1250000, bgType: 'Performance BG', bgExpiry: '2028-03-15', overheadPercent: 9, profitPercent: 11, status: 'Submitted', notes: 'Technical bid opened; financial opening pending.' },
    },
    {
      collection: 'tenders',
      id: 'seed-tnd-pvt',
      data: { ...base, tenderNo: 'RFP/AUR/2027/09', title: 'Commercial IT Park Core & Shell (G+12)', portal: 'Private RFP', sector: 'PRIVATE', authority: 'Aurelia Estates LLP', dueDate: '2027-01-18', estimatedValue: 94000000, emdAmount: 500000, bgType: 'Advance BG', bgExpiry: '2027-09-10', overheadPercent: 8, profitPercent: 14, status: 'Tracking', notes: 'Client requested negotiated lump-sum abstract.' },
    },

    // Module C: Projects & Client Contract Master
    {
      collection: 'projects',
      id: 'seed-prj-pwd',
      data: { ...base, projectCode: 'PRJ-PWD-01', name: 'SH-14 Widening & Box Culvert Package', client: 'PWD Roads Division', sector: 'GOV', departmentType: 'PWD', companyCode: 'SEIPL-HQ', contractValue: 142000000, budgetCost: 118000000, committedCost: 92500000, actualCost: 68400000, progressPercent: 62, startDate: '2026-02-01', endDate: '2027-07-31', ldClause: '0.5% per week, max 10% of contract value', escalationRule: 'RBI WPI formula (Cement, Steel, Bitumen, POL, Labor)', loaRef: 'PWD/LOA/2026/408', dlpMonths: 36, retentionPercent: 5, status: 'Active', location: 'Bardhaman, WB' },
    },
    {
      collection: 'projects',
      id: 'seed-prj-jjm',
      data: { ...base, projectCode: 'PRJ-JJM-02', name: 'Block-II Rural Piped Water Supply Scheme', client: 'Jal Jeevan Mission (PHED)', sector: 'GOV', departmentType: 'JJM', companyCode: 'SINGO-KNR-JV', contractValue: 78000000, budgetCost: 64500000, committedCost: 54000000, actualCost: 48200000, progressPercent: 78, startDate: '2025-09-15', endDate: '2027-02-28', ldClause: '0.25% per week, max 5% of contract value', escalationRule: 'Star rate formula on DI pipes & OPC cement', loaRef: 'JJM/PHED/2025/119', dlpMonths: 12, retentionPercent: 5, status: 'Active', location: 'Hooghly, WB' },
    },
    {
      collection: 'projects',
      id: 'seed-prj-pvt',
      data: { ...base, projectCode: 'PRJ-PVT-03', name: 'Vertex Logistics Park Warehouse Block A & B', client: 'Vertex Industrial Parks Pvt Ltd', sector: 'PRIVATE', departmentType: 'Private EPC', companyCode: 'SEIPL-HQ', contractValue: 115000000, budgetCost: 96000000, committedCost: 61000000, actualCost: 42800000, progressPercent: 45, startDate: '2026-06-01', endDate: '2027-06-30', ldClause: '0.5% per week after 14-day grace period', escalationRule: 'Fixed-rate contract; negotiated variation orders', loaRef: 'VIP/WO/2026/087', dlpMonths: 12, retentionPercent: 5, status: 'Active', location: 'Howrah, WB' },
    },
    {
      collection: 'projects',
      id: 'seed-prj-dlp',
      data: { ...base, projectCode: 'PRJ-DLP-04', name: 'Municipal Stormwater Drain Phase-I', client: 'Durgapur Municipal Corp', sector: 'GOV', departmentType: 'Municipal', companyCode: 'SEIPL-HQ', contractValue: 36500000, budgetCost: 30200000, committedCost: 29900000, actualCost: 29750000, progressPercent: 100, startDate: '2024-04-01', endDate: '2025-11-30', ldClause: 'Completed ahead of schedule', escalationRule: 'Closed', loaRef: 'DMC/LOA/2024/062', dlpMonths: 12, retentionPercent: 5, status: 'DLP', location: 'Durgapur, WB' },
    },

    // Module A: Maker-Checker Approval Queue
    {
      collection: 'approvals',
      id: 'seed-apr-po1',
      data: { ...base, docType: 'Purchase Order', refNo: 'PO/2026/1042', projectCode: 'PRJ-PWD-01', title: '120 MT TMT Fe-550D Steel Supply — Jindal Panther', amount: 7020000, makerName: 'R. Chatterjee (Procurement)', requiredRole: 'Director', stage: 'Checker' },
    },
    {
      collection: 'approvals',
      id: 'seed-apr-ra1',
      data: { ...base, docType: 'RA Bill', refNo: 'RA/PRJ-JJM-02/06', projectCode: 'PRJ-JJM-02', title: 'Client RA Bill #06 — Overhead Reservoir & DI Pipes', amount: 11250000, makerName: 'S. Mukherjee (Billing)', requiredRole: 'Billing Engineer', stage: 'Checker' },
    },
    {
      collection: 'approvals',
      id: 'seed-apr-ind1',
      data: { ...base, docType: 'Indent', refNo: 'IND/PRJ-PVT-03/088', projectCode: 'PRJ-PVT-03', title: '1,800 Bags OPC 43 Cement for Slab Pour', amount: 711000, makerName: 'A. Mondal (Site Eng)', requiredRole: 'Project Manager', stage: 'Checker', checkerNotes: 'Within BOQ limit; queued for PM verification.' },
    },

    // Module C: Subcontractors & Variations
    {
      collection: 'operations',
      id: 'seed-con-sub1',
      data: { ...base, module: 'contract', subType: 'Subcontractor', refNo: 'WO/SUB/2026/21', projectCode: 'PRJ-PWD-01', sector: 'GOV', title: 'Earthwork & GSB Spreading (Labor + Equipment)', partyName: 'Maa Tara Earthmovers', date: '2026-03-10', amount: 8400000, quantity: 42000, unit: 'Cum', status: 'Approved', notes: 'GSTIN verified · Scope: Labor & tipper hire only.' },
    },
    {
      collection: 'operations',
      id: 'seed-con-vo1',
      data: { ...base, module: 'contract', subType: 'Variation Order', refNo: 'VO/PRJ-PVT-03/02', projectCode: 'PRJ-PVT-03', sector: 'PRIVATE', title: 'Extra Dock Leveller Pits (4 Nos) — Non-BOQ Item', partyName: 'Vertex Industrial Parks', date: '2026-11-18', amount: 1450000, quantity: 4, unit: 'Nos', status: 'Pending', notes: 'Client structural consultant approved revised GA drawing.' },
    },

    // Module D: Planning (WBS, DMS Drawings, DPR)
    {
      collection: 'operations',
      id: 'seed-pln-wbs1',
      data: { ...base, module: 'planning', subType: 'WBS Milestone', refNo: 'WBS-1.2', projectCode: 'PRJ-PWD-01', sector: 'GOV', title: 'Box Culvert Deck Slab & Wing Walls (Ch 4+200 to 6+800)', date: '2027-01-30', quantity: 72, unit: '%', status: 'Pending', metrics: { startDate: '2026-10-01', endDate: '2027-01-30', plannedPct: 78, actualPct: 72, critical: true } },
    },
    {
      collection: 'operations',
      id: 'seed-pln-wbs2',
      data: { ...base, module: 'planning', subType: 'WBS Milestone', refNo: 'WBS-2.1', projectCode: 'PRJ-PVT-03', sector: 'PRIVATE', title: 'PEB Steel Erection — Warehouse Block A', date: '2027-03-15', quantity: 48, unit: '%', status: 'Verified', metrics: { startDate: '2026-11-01', endDate: '2027-03-15', plannedPct: 45, actualPct: 48, critical: false } },
    },
    {
      collection: 'operations',
      id: 'seed-pln-dms1',
      data: { ...base, module: 'planning', subType: 'Drawing / DMS', refNo: 'DWG-STR-104-R3', projectCode: 'PRJ-PVT-03', sector: 'PRIVATE', title: 'GFC Foundation & Grade Slab Reinforcement Layout', partyName: 'Rathi Structural Consultants', date: '2026-12-02', status: 'Approved', notes: 'Rev R3 supersedes R2 · Thickened edge beam at grid D4.' },
    },
    {
      collection: 'operations',
      id: 'seed-pln-dpr1',
      data: { ...base, module: 'planning', subType: 'DPR Log', refNo: 'DPR/2026/1220', projectCode: 'PRJ-PWD-01', sector: 'GOV', title: 'M25 PCC Bedding & Reinforcement Tying (Ch 5+150)', date: '2026-12-20', quantity: 48, unit: 'Cum', status: 'Completed', notes: 'Weather clear · 2 Transit mixers, 1 Excavator deployed.' },
    },

    // Module E: Procurement & Weighbridge
    {
      collection: 'operations',
      id: 'seed-prc-ind1',
      data: { ...base, module: 'procurement', subType: 'Site Indent', refNo: 'IND/2026/409', projectCode: 'PRJ-PWD-01', sector: 'GOV', title: 'Crushed Stone Aggregate 20mm (BOQ Checked)', partyName: 'Site Store Bardhaman', date: '2026-12-14', amount: 1650000, quantity: 1500, unit: 'MT', status: 'Approved', notes: 'Within 82% of budgeted BOQ quantity.' },
    },
    {
      collection: 'operations',
      id: 'seed-prc-wb1',
      data: { ...base, module: 'procurement', subType: 'Weighbridge Entry', refNo: 'WB/2026/992', projectCode: 'PRJ-PWD-01', sector: 'GOV', title: 'WB-18-AK-4920 · TMT Steel 16mm Delivery', partyName: 'Eastern Steel Traders', date: '2026-12-19', amount: 1755000, quantity: 29.82, unit: 'MT', status: 'Flagged', notes: 'Challan 30.00 MT vs Net 29.82 MT · Shortage -0.18 MT flagged.', metrics: { grossMt: 42.12, tareMt: 12.3, challanMt: 30.0, netMt: 29.82, varianceMt: -0.18 } },
    },

    // Module F: Inventory & Reconciliation
    {
      collection: 'operations',
      id: 'seed-inv-grn1',
      data: { ...base, module: 'inventory', subType: 'GRN', refNo: 'GRN/2026/712', projectCode: 'PRJ-PVT-03', sector: 'PRIVATE', title: 'OPC 43 Cement Batch #44B (Lab Cert Verified)', partyName: 'UltraTech Cement Ltd', date: '2026-12-16', amount: 395000, quantity: 1000, unit: 'Bag', status: 'Approved', notes: 'MTC attached · Initial setting time 140 min.' },
    },
    {
      collection: 'operations',
      id: 'seed-inv-rec1',
      data: { ...base, module: 'inventory', subType: 'Reconciliation', refNo: 'REC/CEM/DEC26', projectCode: 'PRJ-PWD-01', sector: 'GOV', title: 'Cement Consumption Reconciliation (Dec 2026)', date: '2026-12-20', quantity: 2480, unit: 'Bag', status: 'Flagged', notes: 'Actual exceeds 2.5% allowable wastage norm.', metrics: { theoretical: 2380, actual: 2480, variancePct: 4.2 } },
    },
    {
      collection: 'operations',
      id: 'seed-inv-scr1',
      data: { ...base, module: 'inventory', subType: 'Scrap Disposal', refNo: 'SCR/2026/019', projectCode: 'PRJ-JJM-02', sector: 'GOV', title: 'Empty Cement Bags & Steel Off-Cuts Sale', partyName: 'Bengal Scrap Recyclers', date: '2026-12-10', amount: 94500, quantity: 2.1, unit: 'MT', status: 'Completed' },
    },

    // Module G: Plant, Machinery & Fleet
    {
      collection: 'operations',
      id: 'seed-flt-eq1',
      data: { ...base, module: 'fleet', subType: 'Equipment Master', refNo: 'WB-19-EX-2201', projectCode: 'PRJ-PWD-01', sector: 'GOV', title: 'Tata Hitachi EX200 Excavator (Owned)', partyName: 'Singo P&M Division', date: '2027-01-22', amount: 2450, quantity: 184, unit: 'Hour', status: 'Verified', notes: 'Insurance expires in 32 days · Hourly hire rate ₹2,450.', metrics: { ownership: 'Owned', insuranceExpiry: '2027-01-22', fitnessExpiry: '2027-08-15', avgMileage: 14.8, normMileage: 13.5 } },
    },
    {
      collection: 'operations',
      id: 'seed-flt-log1',
      data: { ...base, module: 'fleet', subType: 'Diesel Log', refNo: 'DSL/2026/554', projectCode: 'PRJ-PWD-01', sector: 'GOV', title: 'Tipper WB-23-T-8812 Daily Fuel & Km Log', date: '2026-12-20', amount: 11280, quantity: 120, unit: 'Litre', status: 'Approved', metrics: { runKm: 420, dieselLtr: 120, efficiency: 3.5, norm: 3.8 } },
    },

    // Module H: Labor, Muster Roll & Payroll
    {
      collection: 'operations',
      id: 'seed-pay-nmr1',
      data: { ...base, module: 'payroll', subType: 'Muster Roll', refNo: 'NMR/DEC26/W3', projectCode: 'PRJ-PWD-01', sector: 'GOV', title: 'Site Gang #4 Fortnightly NMR & Khoraki Payout', partyName: '42 Workers (Skilled + Unskilled)', date: '2026-12-18', amount: 342800, quantity: 504, unit: 'Manday', status: 'Pending', metrics: { grossWage: 412000, overtime: 18500, cashAdvance: 42000, messCharges: 26500, pfEsic: 19200, netPayable: 342800 } },
    },
    {
      collection: 'operations',
      id: 'seed-pay-cmp1',
      data: { ...base, module: 'payroll', subType: 'Compliance Register', refNo: 'CLRA/FV/2026/09', projectCode: 'PRJ-PVT-03', sector: 'PRIVATE', title: 'PF, ESIC, BOCW Cess & CLRA Form-V Renewal', date: '2027-02-15', amount: 128400, status: 'Verified', notes: 'Active license covering 120 contract workmen.' },
    },

    // Module I: Billing, e-MB & Receivables
    {
      collection: 'operations',
      id: 'seed-bil-ra1',
      data: { ...base, module: 'billing', subType: 'Client RA Bill', refNo: 'RA/PWD-01/08', projectCode: 'PRJ-PWD-01', sector: 'GOV', title: 'Client RA Bill #08 — Box Culvert & Sub-Base', partyName: 'PWD Roads Division', date: '2026-12-15', amount: 18500000, quantity: 1, unit: 'Bill', status: 'Approved', metrics: { gross: 18500000, escalation: 647500, gstTds: 382950, labourCess: 191475, itTds: 382950, retention: 957375, netPayable: 20678550 } },
    },
    {
      collection: 'operations',
      id: 'seed-bil-ra2',
      data: { ...base, module: 'billing', subType: 'Client RA Bill', refNo: 'RA/PVT-03/04', projectCode: 'PRJ-PVT-03', sector: 'PRIVATE', title: 'Milestone Bill #04 — Plinth Beams & Slab', partyName: 'Vertex Industrial Parks', date: '2026-12-12', amount: 14200000, quantity: 1, unit: 'Bill', status: 'Verified', metrics: { gross: 14200000, escalation: 0, gstTds: 0, labourCess: 0, itTds: 284000, retention: 710000, contraCharges: 115000, netPayable: 15647000 } },
    },
    {
      collection: 'operations',
      id: 'seed-bil-emb1',
      data: { ...base, module: 'billing', subType: 'e-MB Entry', refNo: 'MB/42/P-18', projectCode: 'PRJ-PWD-01', sector: 'GOV', title: 'RCC Retaining Wall (12.5m × 0.45m × 4.2m × 2)', date: '2026-12-14', quantity: 47.25, unit: 'Cum', status: 'Approved', notes: 'Deducted 0.90 Cum weep-hole/recess · Verified by AE.' },
    },

    // Module J: QA/QC & EHS Safety
    {
      collection: 'operations',
      id: 'seed-qa-cube1',
      data: { ...base, module: 'qaqc', subType: 'Cube Test', refNo: 'CUBE/M25/114', projectCode: 'PRJ-PWD-01', sector: 'GOV', title: 'M25 Concrete Cube — 28-Day Compressive Strength', date: '2026-12-17', quantity: 31.4, unit: 'MPa', status: 'Approved', notes: 'Pass · Required ≥ 25.0 MPa (Batch #B19 Deck Slab).' },
    },
    {
      collection: 'operations',
      id: 'seed-qa-ehs1',
      data: { ...base, module: 'qaqc', subType: 'EHS Safety', refNo: 'EHS/PTW/2026/88', projectCode: 'PRJ-PVT-03', sector: 'PRIVATE', title: 'Work-at-Height Permit & Toolbox Talk (PEB Erection)', date: '2026-12-20', quantity: 26, unit: 'Workers', status: 'Verified', notes: 'Full body harness check passed · Zero incidents.' },
    },

    // Module K: Finance, GST/TDS & Cash Flow
    {
      collection: 'operations',
      id: 'seed-fin-gst1',
      data: { ...base, module: 'finance', subType: 'GST/TDS Filing', refNo: 'GSTR-2B/NOV26', projectCode: 'ALL', sector: 'BOTH', title: 'GSTR-1 vs 2B ITC Reconciliation & e-Way Audit', date: '2026-12-11', amount: 4280000, status: 'Approved', notes: '98.6% ITC matched · 2% Gov GST-TDS certificates reconciled.' },
    },
    {
      collection: 'operations',
      id: 'seed-fin-cf1',
      data: { ...base, module: 'finance', subType: 'Cash Flow Forecast', refNo: 'CF/JAN27', projectCode: 'PRJ-PWD-01', sector: 'GOV', title: 'January 2027 Working Capital Projection', date: '2027-01-31', amount: 24500000, status: 'Pending', metrics: { inflow: 24500000, outflow: 18200000 } },
    },

    // Module L: Handover, Closure & DLP
    {
      collection: 'operations',
      id: 'seed-dlp-1',
      data: { ...base, module: 'dlp', subType: 'DLP Milestone', refNo: 'DLP/DMC-04/12M', projectCode: 'PRJ-DLP-04', sector: 'GOV', title: '12-Month DLP Retention & Performance BG Release', partyName: 'Durgapur Municipal Corp', date: '2027-01-14', amount: 1825000, status: 'Pending', notes: 'Joint snag inspection cleared; release certificate pending CE signature.' },
    },
  ];
}
