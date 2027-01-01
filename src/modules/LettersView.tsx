import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  FileBadge2,
  FileSliders,
  FileText,
  Loader2,
  Lock,
  Mail,
  Pin,
  Plus,
  Printer,
  QrCode,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Stamp,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react';
import {
  ErpDataState,
  HoStatus,
  LetterDocumentKind,
  LetterRecord,
  UserProfile,
  UserSignatoryProfile,
} from '../lib/types';
import { decideLetterHoApproval, deleteRecord, saveLetter } from '../lib/erpService';
import { deriveFinancialYear, FINANCIAL_YEAR_OPTIONS } from '../lib/docFileStore';
import { exportToCsv, statusTextClass, todayIso } from '../lib/format';
import { buildLetterEmailHtml } from '../lib/gmailService';
import { LetterheadPreview } from '../components/LetterheadPreview';
import { EmailComposeDraft, EmailComposeModal } from '../components/EmailComposeModal';
import { btnPrimaryClass, btnSecondaryClass, cardClass, Field, inputClass } from '../components/Field';

const BLANK_PDF_URL = '/assets/aistudio/Letter_Head_Singo_Engg_1db0b552.pdf';
const DEFAULT_MEETING_VENUE =
  'Head Office at H No-1A, 2nd Floor, Namghar Path, Khanapara, Guwahati, Assam - 781022';
const DEFAULT_HEADER_NAME = 'SINGO ENGINEERING INDIA PVT LTD.';
const DEFAULT_HEADER_ADDRESS = 'ADDRESS:-H NO-1A, 2ND FLOOR,\nNAMGHAR PATH, KHANAPARA,\nGUWAHATI, 781022';
const DEFAULT_HEADER_CONTACT =
  'Website-www.singo.co.in,\nEmail:-info@singo.co.in\nContact No-8638279804/+91-3613512102';
const DEFAULT_FOOTER_CIN = 'CIN-U45201AS2018PTC018879';
const DEFAULT_FOOTER_ADDRESS =
  'Registered Office-H.No-63, Ahmedpur, Bhawraguri, Gossaigaon, Kokrajhar, Assam, 783336';

const LETTER_CATEGORIES = [
  'Work Progress / Extension of Time (EOT)',
  'RA Bill Submission & Payment Follow-up',
  'EMD / Performance BG Release Request',
  'Pre-Bid Clarification / Tender Query',
  'Subcontractor Work Order / Authorization',
  'Site Handover / Completion Certificate Request',
  'Statutory Compliance / NOC Correspondence',
  'General Official Correspondence',
];

const BOARD_RESOLUTION_CATEGORIES = [
  'Tender Participation & Bid Signing Authorization',
  'Bank Account Operation & BG / Credit Facility',
  'Joint Venture / Consortium Agreement Execution',
  'Authorized Signatory / Power of Attorney',
  'GeM / CPPP / State e-Procurement Registration',
  'Statutory / GST / EPF / ESIC Portal Authorization',
  'General Board Resolution',
];

const CUSTOM_DOC_CATEGORIES = [
  'To Whomsoever It May Concern',
  'Work Experience / Completion Certificate',
  'Site Authorization / Gate Pass Letter',
  'No Objection Certificate (NOC)',
  'Employee Appointment / Relieving Letter',
  'Custom Memo / Office Circular',
  'Bespoke Official Document',
];

const BOARD_RESOLUTION_TEMPLATES: {
  label: string;
  category: string;
  subject: string;
  referenceLine: string;
  recipientOrg: string;
  body: string;
}[] = [
  {
    label: 'Tender & Bid Authority',
    category: 'Tender Participation & Bid Signing Authorization',
    subject: 'AUTHORIZATION TO PARTICIPATE IN TENDERS, SIGN BIDS & EXECUTE CONTRACTS',
    referenceLine: 'AGENDA ITEM NO. 01 · EPC TENDERING & CONTRACT EXECUTION',
    recipientOrg: 'PWD / NHAI / PHED / Tender Inviting Authority',
    body: `RESOLVED THAT the consent of the Board of Directors of Singo Engineering India Private Limited ("the Company") be and is hereby accorded to participate in Government, Semi-Government, Public Sector Undertaking, and Private EPC tenders including GeM, CPPP, and State e-Procurement portals.

RESOLVED FURTHER THAT Mr./Ms. [Authorized Person Name], [Designation] of the Company, be and is hereby severally authorized to sign, verify, upload, and submit technical and financial bid documents, execute Agreements, Letters of Acceptance (LoA), Measurement Books, Running Account (RA) Bills, and all incidental correspondence on behalf of the Company.

RESOLVED FURTHER THAT a Certified True Copy of this resolution signed by any Director of the Company be furnished to the concerned Tender Inviting Authority and acted upon until formally revoked in writing.`,
  },
  {
    label: 'Bank & BG Facility',
    category: 'Bank Account Operation & BG / Credit Facility',
    subject: 'AUTHORIZATION FOR BANK GUARANTEE (EMD / PBG) & BANKING OPERATIONS',
    referenceLine: 'AGENDA ITEM NO. 02 · TREASURY & BANKING',
    recipientOrg: 'The Branch Manager, State Bank of India / Lending Bank',
    body: `RESOLVED THAT Singo Engineering India Private Limited be and is hereby authorized to avail, renew, amend, and release Bank Guarantees (Bid Security, Performance Bank Guarantee, Mobilization Advance BG, and Retention BG), Fixed Deposit Receipts (FDRs), and Cash Credit / Overdraft facilities for execution of EPC infrastructure contracts.

RESOLVED FURTHER THAT the Authorized Signatory(ies) named hereinbelow be and are hereby empowered to execute indemnity bonds, counter-guarantees, margin deposit instructions, and all requisite banking documentation with the Bank on behalf of the Company.

RESOLVED FURTHER THAT the Bank be and is hereby requested to act upon instructions signed in accordance with this resolution until written notice of modification is delivered to the Bank.`,
  },
  {
    label: 'JV / Consortium',
    category: 'Joint Venture / Consortium Agreement Execution',
    subject: 'APPROVAL TO ENTER INTO JOINT VENTURE / CONSORTIUM AGREEMENT',
    referenceLine: 'AGENDA ITEM NO. 03 · STRATEGIC CONSORTIUM & JV',
    recipientOrg: 'Lead Partner / Client Contracting Authority',
    body: `RESOLVED THAT the Company be and is hereby authorized to form and enter into a Joint Venture / Consortium Agreement with the shortlisted infrastructure partner(s) for bidding and execution of civil engineering and EPC works, with profit/work share as approved by the Board.

RESOLVED FURTHER THAT the Director(s) of the Company be and are hereby authorized to negotiate, finalize, and execute the Joint Bidding Agreement, Power of Attorney in favour of the Lead Partner, back-to-back sub-contract splits, and related statutory filings.

RESOLVED FURTHER THAT the Common Seal / Official Seal of the Company be affixed to the Joint Venture documents wherever required in the presence of the authorized Director(s).`,
  },
];

const CUSTOM_DOC_PRESETS: {
  label: string;
  customTitle: string;
  category: string;
  subject: string;
  showRecipientBlock: boolean;
  showSubjectBlock: boolean;
  body: string;
}[] = [
  {
    label: 'To Whomsoever It May Concern',
    customTitle: 'TO WHOMSOEVER IT MAY CONCERN',
    category: 'To Whomsoever It May Concern',
    subject: 'Verification & Authorization Certificate',
    showRecipientBlock: false,
    showSubjectBlock: false,
    body: `This is to certify that Mr./Ms. [Full Name], bearing Employee / ID No. [ID Number], is duly associated with Singo Engineering India Private Limited as [Designation] and is authorized to represent the Company for site coordination, statutory inspection, and official document submission.

This certificate is issued upon request for official verification purposes without any financial liability on the Company unless expressly stated in writing.`,
  },
  {
    label: 'Work Completion Certificate',
    customTitle: 'WORK EXPERIENCE & COMPLETION CERTIFICATE',
    category: 'Work Experience / Completion Certificate',
    subject: 'Satisfactory Completion of Subcontracted Civil / EPC Works',
    showRecipientBlock: false,
    showSubjectBlock: true,
    body: `This is to certify that M/s [Subcontractor / Agency Name] has successfully executed and completed the scope of [Nature of Work] under Work Order No. [WO Ref] for Project [Project Name & Location] for a certified final contract value of INR [Amount].

The quality of workmanship, adherence to safety protocols, and adherence to project timelines were found to be satisfactory as per site engineering and QA/QC records.`,
  },
  {
    label: 'Site Authorization / NOC',
    customTitle: 'AUTHORIZATION & NO OBJECTION CERTIFICATE',
    category: 'No Objection Certificate (NOC)',
    subject: 'Authorization for Site Mobilization & Material Movement',
    showRecipientBlock: true,
    showSubjectBlock: true,
    body: `Singo Engineering India Private Limited hereby authorizes [Representative / Vendor Name] to mobilize machinery, inspect site coordinates, and coordinate material weighbridge & gate entry procedures at our project site.

All concerned security, store, and site engineering personnel are requested to extend necessary cooperation upon verification of valid identity credentials.`,
  },
];

interface LettersViewProps {
  data: ErpDataState;
  uid: string;
  profile: UserProfile;
  userEmail?: string;
  isSuperAdmin: boolean;
  canApproveLetters: boolean;
  initialLetterId?: string | null;
  onOpenFullRegister?: () => void;
  onNavigateToAdmin?: () => void;
  onRefresh: () => Promise<void>;
  onToast?: (msg: string, tone?: 'success' | 'error' | 'warning' | 'info') => void;
}

function nextRefNumber(count: number, kind: LetterDocumentKind): string {
  const num = String(count + 1).padStart(3, '0');
  if (kind === 'Board Resolution') return `SEIPL/BR/2026-27/${num}`;
  if (kind === 'Custom Document') return `SEIPL/DOC/2026-27/${num}`;
  return `SEIPL/GHY/2026-27/${num}`;
}

type LetterFormState = Omit<
  LetterRecord,
  'id' | 'ownerId' | 'workspaceId' | 'createdAt' | 'updatedAt'
>;

export function LettersView({
  data,
  uid,
  profile,
  userEmail,
  isSuperAdmin,
  canApproveLetters,
  initialLetterId = null,
  onOpenFullRegister,
  onNavigateToAdmin,
  onRefresh,
  onToast,
}: LettersViewProps) {
  const [selectedId, setSelectedId] = useState<string | null>(initialLetterId);
  const [emailDraft, setEmailDraft] = useState<EmailComposeDraft | null>(null);
  const [registerFilter, setRegisterFilter] = useState<'ALL' | LetterDocumentKind>('ALL');
  const [registerHoFilter, setRegisterHoFilter] = useState<'ALL' | HoStatus>('ALL');
  const [registerFyFilter, setRegisterFyFilter] = useState<string>('ALL');
  const [registerSearch, setRegisterSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const setStatusMsg = (msg: string | null) => {
    if (msg) {
      const tone = /unable|error|failed|missing|configure|cannot/i.test(msg)
        ? 'warning'
        : 'success';
      onToast?.(msg, tone);
    }
  };
  const [aiKeyPoints, setAiKeyPoints] = useState('');
  const [aiTone, setAiTone] = useState('Formal Government / PWD / NHAI');
  const [customizeOpen, setCustomizeOpen] = useState(false);

  const senderEmail = userEmail || profile.email || '';

  const openEmailForLetter = (target: LetterRecord | LetterFormState) => {
    const asLetter: LetterRecord = {
      ownerId: uid,
      workspaceId: 'singo-india',
      ...target,
    };
    setEmailDraft({
      to: '',
      subject: `${asLetter.refNo} — ${asLetter.customTitle || asLetter.subject || 'Official Letter'}`,
      note: '',
      contextLabel: `${asLetter.documentKind || 'Official Letter'} (${asLetter.refNo})`,
      previewSummary: `${asLetter.customTitle || asLetter.subject} · To: ${asLetter.recipientOrg || 'Concerned Authority'}`,
      buildHtml: (personalNote) => buildLetterEmailHtml(asLetter, personalNote),
    });
  };

  const mySignatory: UserSignatoryProfile | null = useMemo(
    () => data.userSignatories.find((s) => s.userId === uid) || null,
    [data.userSignatories, uid]
  );

  const authorizedSignatories = useMemo(
    () => data.userSignatories.filter((s) => s.signingEnabled),
    [data.userSignatories]
  );

  const signatoryFieldsFromProfile = (sig: UserSignatoryProfile | null) => {
    if (sig && sig.signingEnabled) {
      return {
        signatoryUserId: sig.userId,
        signatoryName: sig.signatoryName,
        signatoryDesignation: sig.signatoryDesignation,
        signatoryDin: sig.signatoryDin || '',
        signatureStyle: sig.signatureMode,
        signatureText: sig.signatoryName,
        sealApplied: sig.sealMode !== 'none',
        sealStyle: (sig.sealMode === 'uploaded' ? 'uploaded' : 'default') as 'default' | 'uploaded',
      };
    }
    return {
      signatoryUserId: uid,
      signatoryName: profile.displayName || 'Authorized Signatory',
      signatoryDesignation: profile.role || 'Staff',
      signatoryDin: '',
      signatureStyle: 'none' as const,
      signatureText: profile.displayName || 'Authorized Signatory',
      sealApplied: false,
      sealStyle: 'default' as const,
    };
  };

  useEffect(() => {
    if (initialLetterId) {
      setSelectedId(initialLetterId);
    }
  }, [initialLetterId]);

  const buildDefaultForm = (kind: LetterDocumentKind): LetterFormState => {
    const isBr = kind === 'Board Resolution';
    const isCustom = kind === 'Custom Document';
    const today = todayIso();
    const sigFields = signatoryFieldsFromProfile(mySignatory);
    return {
      refNo: nextRefNumber(data.letters.length, kind),
      letterDate: today,
      documentKind: kind,
      category: isBr
        ? BOARD_RESOLUTION_CATEGORIES[0]
        : isCustom
        ? CUSTOM_DOC_CATEGORIES[0]
        : LETTER_CATEGORIES[0],
      projectCode: data.projects[0]?.projectCode || '',
      financialYear: deriveFinancialYear(today),
      workOrderRef: '',
      createdByName: profile.displayName || 'ERP User',
      meetingDate: today,
      meetingTime: '11:00 A.M.',
      meetingVenue: DEFAULT_MEETING_VENUE,
      customTitle: isCustom ? 'TO WHOMSOEVER IT MAY CONCERN' : '',
      fontFamily: 'serif',
      bodyAlign: 'justify',
      fontSize: 'standard',
      showRefDate: true,
      showRecipientBlock: !isBr && !isCustom,
      showSubjectBlock: !isCustom,
      pinHeaderFooter: true,
      customHeaderName: '',
      customHeaderAddress: '',
      customHeaderContact: '',
      customFooterCin: '',
      customFooterAddress: '',
      recipientName: isBr || isCustom ? '' : 'The Executive Engineer',
      recipientOrg: isBr
        ? 'Concerned Authority / Bank / Tender Inviting Authority'
        : isCustom
        ? 'To Whomsoever It May Concern'
        : 'PWD Roads Division / Client Authority',
      recipientAddress: isBr || isCustom ? '' : 'Guwahati, Assam',
      subject: '',
      referenceLine: isBr ? 'AGENDA ITEM NO. 01' : '',
      salutation: isBr || isCustom ? '' : 'Respected Sir/Madam,',
      body: '',
      closing: isBr ? '// CERTIFIED TRUE COPY //' : 'Thanking you,\nYours faithfully,',
      ...sigFields,
      esignedDate: today,
      jointSignEnabled: false,
      jointSignatoryUserId: '',
      jointSignatoryName: '',
      jointSignatoryDesignation: '',
      jointSignatoryDin: '',
      jointSignatureStyle: 'none',
      jointSignatureText: '',
      jointEsignedDate: today,
      qrEnabled: false,
      qrCustomPayload: '',
      aiGenerated: false,
      hoStatus: 'Pending',
      hoNotes: '',
    };
  };

  const [form, setForm] = useState<LetterFormState>(() => buildDefaultForm('Official Letter'));

  // Sync Super-Admin-assigned signatory settings onto new drafts when loaded
  useEffect(() => {
    if (!selectedId) {
      const sigFields = signatoryFieldsFromProfile(mySignatory);
      setForm((prev) => ({
        ...prev,
        ...sigFields,
      }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mySignatory, selectedId]);

  const selectedRecord = data.letters.find((l) => l.id === selectedId) || null;
  const isBoardResolution = form.documentKind === 'Board Resolution';
  const isCustomDoc = form.documentKind === 'Custom Document';

  // Resolve active Super-Admin signatory records for live & archived preview
  const resolvedPrimarySigProfile = useMemo(() => {
    const targetId = form.signatoryUserId || selectedRecord?.signatoryUserId || selectedRecord?.ownerId || uid;
    return data.userSignatories.find((s) => s.userId === targetId) || null;
  }, [data.userSignatories, form.signatoryUserId, selectedRecord, uid]);

  const resolvedJointSigProfile = useMemo(() => {
    if (!form.jointSignEnabled || !form.jointSignatoryUserId) return null;
    return data.userSignatories.find((s) => s.userId === form.jointSignatoryUserId) || null;
  }, [data.userSignatories, form.jointSignEnabled, form.jointSignatoryUserId]);

  useEffect(() => {
    if (selectedRecord) {
      const kind: LetterDocumentKind =
        selectedRecord.documentKind === 'Board Resolution'
          ? 'Board Resolution'
          : selectedRecord.documentKind === 'Custom Document'
          ? 'Custom Document'
          : 'Official Letter';
      const ownerSig =
        data.userSignatories.find(
          (s) => s.userId === (selectedRecord.signatoryUserId || selectedRecord.ownerId)
        ) || null;
      const useOwnerSig = selectedRecord.hoStatus !== 'Approved' && selectedRecord.ownerId === uid;
      const sigOverride = useOwnerSig ? signatoryFieldsFromProfile(mySignatory) : null;

      setForm({
        refNo: selectedRecord.refNo,
        letterDate: selectedRecord.letterDate,
        documentKind: kind,
        category: selectedRecord.category,
        projectCode: selectedRecord.projectCode || '',
        financialYear:
          selectedRecord.financialYear || deriveFinancialYear(selectedRecord.letterDate),
        workOrderRef: selectedRecord.workOrderRef || '',
        createdByName: selectedRecord.createdByName || profile.displayName,
        meetingDate: selectedRecord.meetingDate || selectedRecord.letterDate,
        meetingTime: selectedRecord.meetingTime || '11:00 A.M.',
        meetingVenue: selectedRecord.meetingVenue || DEFAULT_MEETING_VENUE,
        customTitle: selectedRecord.customTitle || '',
        fontFamily: selectedRecord.fontFamily || 'serif',
        bodyAlign: selectedRecord.bodyAlign || 'justify',
        fontSize: selectedRecord.fontSize || 'standard',
        showRefDate: selectedRecord.showRefDate ?? true,
        showRecipientBlock:
          selectedRecord.showRecipientBlock ?? kind === 'Official Letter',
        showSubjectBlock: selectedRecord.showSubjectBlock ?? true,
        pinHeaderFooter: selectedRecord.pinHeaderFooter ?? true,
        customHeaderName: selectedRecord.customHeaderName || '',
        customHeaderAddress: selectedRecord.customHeaderAddress || '',
        customHeaderContact: selectedRecord.customHeaderContact || '',
        customFooterCin: selectedRecord.customFooterCin || '',
        customFooterAddress: selectedRecord.customFooterAddress || '',
        recipientName: selectedRecord.recipientName || '',
        recipientOrg: selectedRecord.recipientOrg,
        recipientAddress: selectedRecord.recipientAddress || '',
        subject: selectedRecord.subject,
        referenceLine: selectedRecord.referenceLine || '',
        salutation:
          selectedRecord.salutation ??
          (kind === 'Official Letter' ? 'Respected Sir/Madam,' : ''),
        body: selectedRecord.body,
        closing:
          selectedRecord.closing ||
          (kind === 'Board Resolution'
            ? '// CERTIFIED TRUE COPY //'
            : 'Thanking you,\nYours faithfully,'),
        signatoryUserId:
          sigOverride?.signatoryUserId ||
          selectedRecord.signatoryUserId ||
          ownerSig?.userId ||
          selectedRecord.ownerId,
        signatoryName: sigOverride?.signatoryName || selectedRecord.signatoryName,
        signatoryDesignation:
          sigOverride?.signatoryDesignation || selectedRecord.signatoryDesignation,
        signatoryDin: sigOverride?.signatoryDin ?? (selectedRecord.signatoryDin || ''),
        signatureStyle: sigOverride?.signatureStyle || selectedRecord.signatureStyle || 'none',
        signatureText:
          sigOverride?.signatureText ||
          selectedRecord.signatureText ||
          selectedRecord.signatoryName,
        esignedDate: selectedRecord.esignedDate || selectedRecord.letterDate || todayIso(),
        jointSignEnabled: Boolean(selectedRecord.jointSignEnabled),
        jointSignatoryUserId: selectedRecord.jointSignatoryUserId || '',
        jointSignatoryName: selectedRecord.jointSignatoryName || '',
        jointSignatoryDesignation: selectedRecord.jointSignatoryDesignation || '',
        jointSignatoryDin: selectedRecord.jointSignatoryDin || '',
        jointSignatureStyle: selectedRecord.jointSignatureStyle || 'none',
        jointSignatureText:
          selectedRecord.jointSignatureText || selectedRecord.jointSignatoryName || '',
        jointEsignedDate:
          selectedRecord.jointEsignedDate || selectedRecord.letterDate || todayIso(),
        sealApplied: sigOverride ? sigOverride.sealApplied : selectedRecord.sealApplied,
        sealStyle: sigOverride ? sigOverride.sealStyle : selectedRecord.sealStyle || 'default',
        qrEnabled: Boolean(selectedRecord.qrEnabled),
        qrCustomPayload: selectedRecord.qrCustomPayload || '',
        aiGenerated: Boolean(selectedRecord.aiGenerated),
        hoStatus: selectedRecord.hoStatus,
        hoNotes: selectedRecord.hoNotes || '',
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedRecord]);

  const startNewDocument = (kind: LetterDocumentKind = 'Official Letter') => {
    setSelectedId(null);
    setAiError(null);
    setStatusMsg(null);
    setAiKeyPoints('');
    if (kind === 'Custom Document') setCustomizeOpen(true);
    setForm(buildDefaultForm(kind));
  };

  const cloneLetterAsNewDraft = (source: LetterRecord) => {
    const kind: LetterDocumentKind =
      source.documentKind === 'Board Resolution'
        ? 'Board Resolution'
        : source.documentKind === 'Custom Document'
        ? 'Custom Document'
        : 'Official Letter';
    const today = todayIso();
    const sigFields = signatoryFieldsFromProfile(mySignatory);
    setSelectedId(null);
    setAiError(null);
    setForm({
      ...buildDefaultForm(kind),
      refNo: nextRefNumber(data.letters.length, kind),
      letterDate: today,
      financialYear: deriveFinancialYear(today),
      category: source.category,
      projectCode: source.projectCode || '',
      workOrderRef: source.workOrderRef || '',
      customTitle: source.customTitle || '',
      fontFamily: source.fontFamily || 'serif',
      bodyAlign: source.bodyAlign || 'justify',
      fontSize: source.fontSize || 'standard',
      showRefDate: source.showRefDate ?? true,
      showRecipientBlock: source.showRecipientBlock ?? kind === 'Official Letter',
      showSubjectBlock: source.showSubjectBlock ?? true,
      pinHeaderFooter: source.pinHeaderFooter ?? true,
      customHeaderName: source.customHeaderName || '',
      customHeaderAddress: source.customHeaderAddress || '',
      customHeaderContact: source.customHeaderContact || '',
      customFooterCin: source.customFooterCin || '',
      customFooterAddress: source.customFooterAddress || '',
      recipientName: source.recipientName || '',
      recipientOrg: source.recipientOrg,
      recipientAddress: source.recipientAddress || '',
      subject: source.subject,
      referenceLine: source.referenceLine || '',
      salutation: source.salutation || '',
      body: source.body,
      closing: source.closing || '',
      qrEnabled: Boolean(source.qrEnabled),
      qrCustomPayload: source.qrCustomPayload || '',
      ...sigFields,
      hoStatus: 'Pending',
      hoNotes: '',
    });
    setStatusMsg(
      `Cloned archived letter ${source.refNo} as a fresh draft with your Super-Admin-assigned seal & signature.`
    );
  };

  const switchDocumentKind = (kind: LetterDocumentKind) => {
    if (form.hoStatus === 'Approved') return;
    const isBr = kind === 'Board Resolution';
    const isCust = kind === 'Custom Document';
    if (isCust) setCustomizeOpen(true);
    setForm((prev) => ({
      ...prev,
      documentKind: kind,
      refNo: selectedId ? prev.refNo : nextRefNumber(data.letters.length, kind),
      category: isBr
        ? BOARD_RESOLUTION_CATEGORIES[0]
        : isCust
        ? CUSTOM_DOC_CATEGORIES[0]
        : LETTER_CATEGORIES[0],
      customTitle: isCust ? prev.customTitle || 'TO WHOMSOEVER IT MAY CONCERN' : isBr ? '' : prev.customTitle,
      showRecipientBlock: !isBr && !isCust,
      showSubjectBlock: !isCust,
      meetingDate: prev.meetingDate || prev.letterDate || todayIso(),
      meetingTime: prev.meetingTime || '11:00 A.M.',
      meetingVenue: prev.meetingVenue || DEFAULT_MEETING_VENUE,
      salutation: isBr || isCust ? '' : prev.salutation || 'Respected Sir/Madam,',
      closing: isBr ? '// CERTIFIED TRUE COPY //' : 'Thanking you,\nYours faithfully,',
      signatoryDesignation: isBr
        ? 'Director'
        : prev.signatoryDesignation ||
          (profile.role === 'Director' ? 'Director' : 'Authorized Signatory'),
      jointSignatoryDesignation: isBr
        ? prev.jointSignatoryDesignation || 'Director'
        : prev.jointSignatoryDesignation || 'Joint Authorized Signatory',
      recipientOrg:
        prev.recipientOrg ||
        (isBr
          ? 'Concerned Authority / Bank / Tender Inviting Authority'
          : isCust
          ? 'To Whomsoever It May Concern'
          : ''),
    }));
  };

  const applyBoardTemplate = (tpl: (typeof BOARD_RESOLUTION_TEMPLATES)[number]) => {
    if (form.hoStatus === 'Approved') return;
    setForm((prev) => ({
      ...prev,
      documentKind: 'Board Resolution',
      category: tpl.category,
      subject: tpl.subject,
      referenceLine: tpl.referenceLine,
      recipientOrg: tpl.recipientOrg,
      salutation: '',
      body: tpl.body,
      closing: '// CERTIFIED TRUE COPY //',
    }));
    setStatusMsg(`Loaded "${tpl.label}" Board Resolution template.`);
  };

  const applyCustomPreset = (preset: (typeof CUSTOM_DOC_PRESETS)[number]) => {
    if (form.hoStatus === 'Approved') return;
    setForm((prev) => ({
      ...prev,
      documentKind: 'Custom Document',
      customTitle: preset.customTitle,
      category: preset.category,
      subject: preset.subject,
      showRecipientBlock: preset.showRecipientBlock,
      showSubjectBlock: preset.showSubjectBlock,
      salutation: '',
      body: preset.body,
      closing: 'Issued under official authority,',
    }));
    setStatusMsg(`Loaded "${preset.label}" custom letterhead preset.`);
  };

  // Select a Super-Admin-configured Joint Signatory
  const handleSelectJointSignatory = (targetUserId: string) => {
    const picked = authorizedSignatories.find((s) => s.userId === targetUserId) || null;
    if (!picked) {
      setForm((prev) => ({
        ...prev,
        jointSignatoryUserId: '',
        jointSignatoryName: '',
        jointSignatoryDesignation: '',
        jointSignatoryDin: '',
        jointSignatureStyle: 'none',
        jointSignatureText: '',
      }));
      return;
    }
    setForm((prev) => ({
      ...prev,
      jointSignatoryUserId: picked.userId,
      jointSignatoryName: picked.signatoryName,
      jointSignatoryDesignation: picked.signatoryDesignation,
      jointSignatoryDin: picked.signatoryDin || '',
      jointSignatureStyle: picked.signatureMode,
      jointSignatureText: picked.signatoryName,
      jointEsignedDate: prev.letterDate || todayIso(),
    }));
  };

  // Server-Side Gemini AI Document Drafting
  const handleAiDraft = async () => {
    setAiBusy(true);
    setAiError(null);
    setStatusMsg(null);
    try {
      const matchedProject = data.projects.find((p) => p.projectCode === form.projectCode);
      const resp = await fetch('/api/ai/draft-letter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          documentKind: form.documentKind || 'Official Letter',
          customTitle: form.customTitle,
          category: form.category,
          meetingDate: form.meetingDate,
          meetingTime: form.meetingTime,
          meetingVenue: form.meetingVenue,
          recipientName: form.recipientName,
          recipientOrg: form.recipientOrg,
          recipientAddress: form.recipientAddress,
          projectCode: form.projectCode,
          projectName: matchedProject
            ? `${matchedProject.name} (Client: ${matchedProject.client}, LoA: ${matchedProject.loaRef || 'N/A'})`
            : '',
          subjectHint: form.subject,
          keyPoints: aiKeyPoints,
          tone: aiTone,
        }),
      });
      const payload = await resp.json();
      if (!resp.ok) {
        throw new Error(payload.error || 'AI document generation failed.');
      }
      setForm((prev) => ({
        ...prev,
        subject: payload.subject || prev.subject,
        referenceLine: payload.referenceLine || prev.referenceLine,
        salutation:
          form.documentKind === 'Official Letter'
            ? payload.salutation || prev.salutation
            : payload.salutation ?? '',
        body: payload.body || prev.body,
        closing: payload.closing || prev.closing,
        aiGenerated: true,
      }));
      setStatusMsg(
        `AI ${form.documentKind || 'Letter'} drafted on official letterhead. Review and submit for Head Office approval.`
      );
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to reach AI drafting service.');
    } finally {
      setAiBusy(false);
    }
  };

  const handleSaveLetter = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setStatusMsg(null);
    // Always enforce Super-Admin-configured seal & signature for the signing user
    const enforcedSig = signatoryFieldsFromProfile(mySignatory);
    const enforcedJoint =
      form.jointSignEnabled && form.jointSignatoryUserId
        ? authorizedSignatories.find((s) => s.userId === form.jointSignatoryUserId) || null
        : null;
    try {
      const savedId = await saveLetter(
        uid,
        profile.displayName,
        {
          refNo: form.refNo,
          letterDate: form.letterDate,
          documentKind: form.documentKind || 'Official Letter',
          category: form.category,
          projectCode: form.projectCode,
          financialYear: form.financialYear || deriveFinancialYear(form.letterDate),
          workOrderRef: form.workOrderRef,
          createdByName: profile.displayName || 'ERP User',
          meetingDate: form.meetingDate,
          meetingTime: form.meetingTime,
          meetingVenue: form.meetingVenue,
          customTitle: form.customTitle,
          fontFamily: form.fontFamily,
          bodyAlign: form.bodyAlign,
          fontSize: form.fontSize,
          showRefDate: form.showRefDate,
          showRecipientBlock: form.showRecipientBlock,
          showSubjectBlock: form.showSubjectBlock,
          pinHeaderFooter: form.pinHeaderFooter,
          customHeaderName: form.customHeaderName,
          customHeaderAddress: form.customHeaderAddress,
          customHeaderContact: form.customHeaderContact,
          customFooterCin: form.customFooterCin,
          customFooterAddress: form.customFooterAddress,
          recipientName: form.recipientName,
          recipientOrg:
            form.recipientOrg ||
            (isBoardResolution
              ? 'Concerned Authority / Bank / Tender Inviting Authority'
              : isCustomDoc
              ? 'To Whomsoever It May Concern'
              : ''),
          recipientAddress: form.recipientAddress,
          subject: form.subject || form.customTitle || 'Official Document',
          referenceLine: form.referenceLine,
          salutation: form.salutation,
          body: form.body,
          closing: form.closing,
          signatoryUserId: enforcedSig.signatoryUserId,
          signatoryName: enforcedSig.signatoryName,
          signatoryDesignation: enforcedSig.signatoryDesignation,
          signatoryDin: enforcedSig.signatoryDin,
          signatureStyle: enforcedSig.signatureStyle,
          signatureText: enforcedSig.signatureText,
          esignedDate: form.esignedDate || form.letterDate,
          jointSignEnabled: Boolean(enforcedJoint),
          jointSignatoryUserId: enforcedJoint?.userId,
          jointSignatoryName: enforcedJoint?.signatoryName,
          jointSignatoryDesignation: enforcedJoint?.signatoryDesignation,
          jointSignatoryDin: enforcedJoint?.signatoryDin,
          jointSignatureStyle: enforcedJoint?.signatureMode,
          jointSignatureText: enforcedJoint?.signatoryName,
          jointEsignedDate: form.jointEsignedDate || form.letterDate,
          sealApplied: enforcedSig.sealApplied,
          sealStyle: enforcedSig.sealStyle,
          qrEnabled: Boolean(form.qrEnabled),
          qrCustomPayload: form.qrCustomPayload,
          aiGenerated: form.aiGenerated,
        },
        selectedId || undefined
      );
      setSelectedId(savedId);
      setForm((prev) => ({ ...prev, ...enforcedSig, hoStatus: 'Pending' }));
      await onRefresh();
      setStatusMsg(
        selectedId
          ? `${form.documentKind || 'Letter'} updated and retained in Head Office & Dilbor Hossain approval queue.`
          : `${form.documentKind || 'Letter'} saved to permanent register and routed to Head Office & Dilbor Hossain for approval.`
      );
    } finally {
      setBusy(false);
    }
  };

  const handleHoDecision = async (decision: 'Approved' | 'Rejected') => {
    if (!selectedId || !canApproveLetters) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      await decideLetterHoApproval(
        selectedId,
        decision,
        undefined,
        decision === 'Approved'
          ? 'Head Office approval granted'
          : 'Returned by Head Office for revision'
      );
      await onRefresh();
      setStatusMsg(
        decision === 'Approved'
          ? 'Head Office Approved — assigned signature(s), company seal, QR verification, and final PDF print are now unlocked.'
          : 'Document returned for revision.'
      );
    } finally {
      setBusy(false);
    }
  };

  const isLockedApproved = form.hoStatus === 'Approved';
  const activeCategories = isBoardResolution
    ? BOARD_RESOLUTION_CATEGORIES
    : isCustomDoc
    ? CUSTOM_DOC_CATEGORIES
    : LETTER_CATEGORIES;

  const letterFyOptions = useMemo(() => {
    const set = new Set<string>(FINANCIAL_YEAR_OPTIONS);
    data.letters.forEach((l) => {
      set.add(l.financialYear || deriveFinancialYear(l.letterDate));
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [data.letters]);

  const filteredLetters = data.letters.filter((l) => {
    const kind: LetterDocumentKind =
      l.documentKind === 'Board Resolution'
        ? 'Board Resolution'
        : l.documentKind === 'Custom Document'
        ? 'Custom Document'
        : 'Official Letter';
    if (registerFilter !== 'ALL' && kind !== registerFilter) return false;
    if (registerHoFilter !== 'ALL' && l.hoStatus !== registerHoFilter) return false;
    if (registerFyFilter !== 'ALL') {
      const fy = l.financialYear || deriveFinancialYear(l.letterDate);
      if (fy !== registerFyFilter) return false;
    }
    const q = registerSearch.trim().toLowerCase();
    if (q) {
      const hay = `${l.refNo} ${l.customTitle || ''} ${l.subject} ${l.recipientOrg} ${l.signatoryName} ${l.projectCode || ''} ${l.workOrderRef || ''} ${l.letterDate}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const handleExportLettersCsv = () => {
    if (filteredLetters.length === 0) return;
    exportToCsv(
      'singo-letters-register',
      filteredLetters.map((l) => ({
        'Ref No': l.refNo,
        'Financial Year': l.financialYear || deriveFinancialYear(l.letterDate),
        Date: l.letterDate,
        Format: l.documentKind || 'Official Letter',
        Category: l.category,
        Project: l.projectCode || '',
        'Work Order Ref': l.workOrderRef || '',
        Subject: l.customTitle || l.subject,
        Recipient: l.recipientOrg,
        Signatory: l.signatoryName,
        'Joint Signatory': l.jointSignEnabled ? l.jointSignatoryName || '' : '',
        Status: l.hoStatus,
      }))
    );
  };

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Letters, Board Resolutions, Custom Docs &amp; Archive
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Create letters with your Super-Admin-assigned seal &amp; signature; final release requires Head Office or Dilbor Hossain approval. All letters are permanently recorded for future reference.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {onOpenFullRegister && (
            <button
              type="button"
              onClick={onOpenFullRegister}
              className={btnSecondaryClass}
            >
              <Archive className="w-3.5 h-3.5 text-[var(--accent)]" />
              All Records Register
            </button>
          )}
          <a
            href={BLANK_PDF_URL}
            target="_blank"
            rel="noreferrer"
            className={btnSecondaryClass}
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Blank Letterhead PDF
          </a>
          <button
            type="button"
            onClick={() => startNewDocument('Official Letter')}
            className={btnSecondaryClass}
          >
            <Plus className="w-4 h-4" />
            Letter
          </button>
          <button
            type="button"
            onClick={() => startNewDocument('Board Resolution')}
            className={btnSecondaryClass}
          >
            <FileBadge2 className="w-4 h-4 text-[var(--accent)]" />
            Board Resolution
          </button>
          <button
            type="button"
            onClick={() => startNewDocument('Custom Document')}
            className={btnSecondaryClass}
          >
            <FileSliders className="w-4 h-4 text-[var(--accent)]" />
            Custom Letter
          </button>
          <button
            type="button"
            onClick={() => openEmailForLetter(selectedRecord || form)}
            className={btnSecondaryClass}
          >
            <Mail className="w-4 h-4 text-[var(--accent)]" />
            Email Letter
          </button>
          <button
            type="button"
            disabled={!isLockedApproved}
            onClick={() => window.print()}
            title={
              isLockedApproved
                ? 'Print or Save Official PDF'
                : 'Requires Head Office or Dilbor Hossain approval before final print'
            }
            className={btnPrimaryClass}
          >
            <Printer className="w-4 h-4" />
            {isLockedApproved ? 'Print / Save Final PDF' : 'HO / Dilbor Approval Required'}
          </button>
        </div>
      </div>

      {/* Saved Register */}
      <div className={`no-print ${cardClass} p-4 space-y-3`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="font-display text-xs font-semibold text-slate-900 dark:text-slate-100">
              Document Register ({filteredLetters.length})
            </span>
            <div className="flex items-center gap-1 p-0.5 bg-[var(--app-surface-muted)] border border-[var(--app-border)] rounded-xl">
              {(['ALL', 'Official Letter', 'Board Resolution', 'Custom Document'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setRegisterFilter(tab)}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                    registerFilter === tab
                      ? 'bg-[var(--app-surface)] text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {tab === 'ALL'
                    ? 'All'
                    : tab === 'Official Letter'
                    ? 'Letters'
                    : tab === 'Board Resolution'
                    ? 'Board Resolutions'
                    : 'Custom Docs'}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <input
                type="text"
                value={registerSearch}
                onChange={(e) => setRegisterSearch(e.target.value)}
                placeholder="Search ref, subject, recipient…"
                className="pl-8 pr-2.5 py-1 text-xs rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[var(--accent-ring)] w-48"
              />
            </div>
            <select
              aria-label="Filter letters by Financial Year"
              value={registerFyFilter}
              onChange={(e) => setRegisterFyFilter(e.target.value)}
              className="px-2.5 py-1 text-xs rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <option value="ALL">All FYs</option>
              {letterFyOptions.map((fy) => (
                <option key={fy} value={fy}>
                  {fy}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter letters by HO approval status"
              value={registerHoFilter}
              onChange={(e) => setRegisterHoFilter(e.target.value as 'ALL' | HoStatus)}
              className="px-2.5 py-1 text-xs rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <option value="ALL">All Status</option>
              <option value="Pending">Pending HO</option>
              <option value="Approved">Approved</option>
              <option value="Rejected">Rejected</option>
            </select>
            {filteredLetters.length > 0 && (
              <button
                type="button"
                onClick={handleExportLettersCsv}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-slate-700 dark:text-slate-200 hover:border-[var(--accent)] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                CSV
              </button>
            )}
          </div>
        </div>

        {filteredLetters.length === 0 ? (
          <p className="text-xs text-slate-500 py-3">
            No matching documents saved yet. Draft an official letter, Board Resolution, or custom document below.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
            {filteredLetters.map((l) => {
              const active = l.id === selectedId;
              const isBr = l.documentKind === 'Board Resolution';
              const isCust = l.documentKind === 'Custom Document';
              const canDeleteThis = l.hoStatus === 'Approved' ? isSuperAdmin : canApproveLetters || l.ownerId === uid;
              return (
                <div
                  key={l.id}
                  onClick={() => setSelectedId(l.id || null)}
                  className={`erp-interactive-card p-3 rounded-lg border cursor-pointer flex items-start justify-between gap-2 ${
                    active
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] dark:bg-[var(--accent-soft-dark)]'
                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-500">
                      {isBr ? (
                        <FileBadge2 className="w-3 h-3 text-[var(--accent)] shrink-0" />
                      ) : isCust ? (
                        <FileSliders className="w-3 h-3 text-[var(--accent)] shrink-0" />
                      ) : (
                        <FileText className="w-3 h-3 shrink-0" />
                      )}
                      <span className="truncate">{l.refNo}</span>
                      <span>·</span>
                      <span className={`font-sans font-medium ${statusTextClass(l.hoStatus)}`}>
                        {l.hoStatus === 'Pending' ? 'Pending HO / Dilbor' : l.hoStatus}
                      </span>
                    </div>
                    <div className="mt-1 text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                      {l.customTitle || l.subject}
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {isBr ? 'Board Resolution' : isCust ? 'Custom Doc' : `To: ${l.recipientOrg}`} ·{' '}
                      {l.letterDate} · {l.financialYear || deriveFinancialYear(l.letterDate)}
                      {l.qrEnabled ? ' · QR' : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      title="Email letter from your Gmail"
                      aria-label="Email letter"
                      onClick={(e) => {
                        e.stopPropagation();
                        openEmailForLetter(l);
                      }}
                      className="p-1 text-slate-400 hover:text-[var(--accent)] cursor-pointer"
                    >
                      <Mail className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Clone as new draft (preserves archived record)"
                      aria-label="Clone as new draft"
                      onClick={(e) => {
                        e.stopPropagation();
                        cloneLetterAsNewDraft(l);
                      }}
                      className="p-1 text-slate-400 hover:text-[var(--accent)] cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    {l.id && canDeleteThis && (
                      <button
                        type="button"
                        aria-label="Delete document"
                        onClick={async (e) => {
                          e.stopPropagation();
                          await deleteRecord('letters', l.id!);
                          if (selectedId === l.id) startNewDocument('Official Letter');
                          await onRefresh();
                        }}
                        className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Main Split: Composer + Live A4 Letterhead Preview */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Mode Switch, Customizer, AI, Metadata, Upload Sign & Seal */}
        <div className="no-print xl:col-span-5 space-y-5">
          {/* Document Format & Pin Header/Footer Controls */}
          <div className={`${cardClass} p-4 space-y-3`}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Letterhead Document Mode
              </span>
              <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  disabled={isLockedApproved}
                  checked={form.pinHeaderFooter !== false}
                  onChange={(e) => setForm({ ...form, pinHeaderFooter: e.target.checked })}
                  className="w-3.5 h-3.5 accent-[var(--accent)] rounded"
                />
                <Pin className="w-3 h-3 text-[var(--accent)]" />
                <span>Pin Header &amp; Footer</span>
              </label>
            </div>

            <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              {(['Official Letter', 'Board Resolution', 'Custom Document'] as const).map((kind) => {
                const active = (form.documentKind || 'Official Letter') === kind;
                return (
                  <button
                    key={kind}
                    type="button"
                    disabled={isLockedApproved}
                    onClick={() => switchDocumentKind(kind)}
                    className={`flex items-center justify-center gap-1 px-2 py-2 text-[11px] font-semibold rounded-md transition-all cursor-pointer disabled:opacity-60 whitespace-nowrap ${
                      active
                        ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    {kind === 'Board Resolution' ? (
                      <FileBadge2 className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                    ) : kind === 'Custom Document' ? (
                      <FileSliders className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                    ) : (
                      <FileText className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span className="truncate">
                      {kind === 'Official Letter'
                        ? 'Letter'
                        : kind === 'Board Resolution'
                        ? 'Board Res.'
                        : 'Custom'}
                    </span>
                  </button>
                );
              })}
            </div>

            {isBoardResolution && !isLockedApproved && (
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Quick-fill Board Resolution templates
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {BOARD_RESOLUTION_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.label}
                      type="button"
                      onClick={() => applyBoardTemplate(tpl)}
                      className="px-2.5 py-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors cursor-pointer"
                    >
                      {tpl.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {isCustomDoc && !isLockedApproved && (
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Quick-fill Custom Letter presets
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {CUSTOM_DOC_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => applyCustomPreset(preset)}
                      className="px-2.5 py-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors cursor-pointer"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Expandable Letter & Letterhead Customizer */}
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setCustomizeOpen((v) => !v)}
                className="w-full flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-[var(--accent)] transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-1.5">
                  <FileSliders className="w-3.5 h-3.5 text-[var(--accent)]" />
                  Customize Letter Layout, Typography &amp; Header/Footer
                </span>
                {customizeOpen ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>

              {customizeOpen && (
                <div className="erp-panel-reveal mt-3 space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <Field label="Custom Centered Document Banner / Title (Optional)">
                    <input
                      disabled={isLockedApproved}
                      value={form.customTitle || ''}
                      onChange={(e) => setForm({ ...form, customTitle: e.target.value })}
                      placeholder="e.g., TO WHOMSOEVER IT MAY CONCERN / EXPERIENCE CERTIFICATE"
                      className={inputClass}
                    />
                  </Field>

                  <div className="grid grid-cols-3 gap-2">
                    <Field label="Font">
                      <select
                        disabled={isLockedApproved}
                        value={form.fontFamily || 'serif'}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            fontFamily: e.target.value as LetterRecord['fontFamily'],
                          })
                        }
                        className={inputClass}
                      >
                        <option value="serif">Classic Serif</option>
                        <option value="sans">Modern Sans</option>
                        <option value="mono">Formal Mono</option>
                      </select>
                    </Field>
                    <Field label="Alignment">
                      <select
                        disabled={isLockedApproved}
                        value={form.bodyAlign || 'justify'}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            bodyAlign: e.target.value as LetterRecord['bodyAlign'],
                          })
                        }
                        className={inputClass}
                      >
                        <option value="justify">Justify</option>
                        <option value="left">Left</option>
                        <option value="center">Center</option>
                      </select>
                    </Field>
                    <Field label="Text Size">
                      <select
                        disabled={isLockedApproved}
                        value={form.fontSize || 'standard'}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            fontSize: e.target.value as LetterRecord['fontSize'],
                          })
                        }
                        className={inputClass}
                      >
                        <option value="compact">Compact</option>
                        <option value="standard">Standard</option>
                        <option value="large">Large</option>
                      </select>
                    </Field>
                  </div>

                  {/* Section Visibility Toggles */}
                  <div className="flex flex-wrap gap-3 text-xs text-slate-700 dark:text-slate-300">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={isLockedApproved}
                        checked={form.showRefDate !== false}
                        onChange={(e) => setForm({ ...form, showRefDate: e.target.checked })}
                        className="w-3.5 h-3.5 accent-[var(--accent)] rounded"
                      />
                      <span>Ref &amp; Date</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={isLockedApproved}
                        checked={form.showRecipientBlock !== false}
                        onChange={(e) =>
                          setForm({ ...form, showRecipientBlock: e.target.checked })
                        }
                        className="w-3.5 h-3.5 accent-[var(--accent)] rounded"
                      />
                      <span>Recipient Block</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={isLockedApproved}
                        checked={form.showSubjectBlock !== false}
                        onChange={(e) => setForm({ ...form, showSubjectBlock: e.target.checked })}
                        className="w-3.5 h-3.5 accent-[var(--accent)] rounded"
                      />
                      <span>Subject Line</span>
                    </label>
                  </div>

                  {/* Custom Header & Footer Text Overrides (Sister Concern / JV / Branch Office) */}
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                        Custom Header &amp; Footer (Optional JV / Branch Override)
                      </span>
                      {!isLockedApproved && (
                        <button
                          type="button"
                          onClick={() =>
                            setForm({
                              ...form,
                              customHeaderName: '',
                              customHeaderAddress: '',
                              customHeaderContact: '',
                              customFooterCin: '',
                              customFooterAddress: '',
                            })
                          }
                          className="text-[11px] text-[var(--accent)] hover:underline cursor-pointer"
                        >
                          Reset to Singo HQ
                        </button>
                      )}
                    </div>
                    <Field label="Header Company / JV Name">
                      <input
                        disabled={isLockedApproved}
                        value={form.customHeaderName || ''}
                        onChange={(e) => setForm({ ...form, customHeaderName: e.target.value })}
                        placeholder={DEFAULT_HEADER_NAME}
                        className={inputClass}
                      />
                    </Field>
                    <div className="grid sm:grid-cols-2 gap-2">
                      <Field label="Header Address Lines">
                        <textarea
                          rows={2}
                          disabled={isLockedApproved}
                          value={form.customHeaderAddress || ''}
                          onChange={(e) =>
                            setForm({ ...form, customHeaderAddress: e.target.value })
                          }
                          placeholder={DEFAULT_HEADER_ADDRESS}
                          className={inputClass}
                        />
                      </Field>
                      <Field label="Header Website / Email / Phone">
                        <textarea
                          rows={2}
                          disabled={isLockedApproved}
                          value={form.customHeaderContact || ''}
                          onChange={(e) =>
                            setForm({ ...form, customHeaderContact: e.target.value })
                          }
                          placeholder={DEFAULT_HEADER_CONTACT}
                          className={inputClass}
                        />
                      </Field>
                    </div>
                    <div className="grid sm:grid-cols-2 gap-2">
                      <Field label="Footer CIN / Reg No.">
                        <input
                          disabled={isLockedApproved}
                          value={form.customFooterCin || ''}
                          onChange={(e) => setForm({ ...form, customFooterCin: e.target.value })}
                          placeholder={DEFAULT_FOOTER_CIN}
                          className={inputClass}
                        />
                      </Field>
                      <Field label="Footer Registered Office">
                        <input
                          disabled={isLockedApproved}
                          value={form.customFooterAddress || ''}
                          onChange={(e) =>
                            setForm({ ...form, customFooterAddress: e.target.value })
                          }
                          placeholder={DEFAULT_FOOTER_ADDRESS}
                          className={inputClass}
                        />
                      </Field>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Mandatory Head Office & Dilbor Hossain Approval Gate */}
          <div className={`${cardClass} p-4 space-y-2.5`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  <ShieldCheck className="w-3.5 h-3.5 text-[var(--accent)]" />
                  <span>Head Office &amp; Dilbor Hossain Approval Gate</span>
                </div>
                <div className={`text-xs font-medium mt-0.5 ${statusTextClass(form.hoStatus)}`}>
                  {!selectedId
                    ? 'Save draft to route to Head Office & Dilbor Hossain for approval before print & release'
                    : form.hoStatus === 'Approved'
                    ? 'Head Office Approved · Official Seal & Final PDF Unlocked'
                    : form.hoStatus === 'Rejected'
                    ? `Returned for revision: ${form.hoNotes || 'Please review and resubmit'}`
                    : 'Pending Approval (Head Office / Dilbor Hossain) — final sign, seal & print locked'}
                </div>
              </div>

              {selectedId && form.hoStatus === 'Pending' && canApproveLetters && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleHoDecision('Approved')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Approve &amp; Seal
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleHoDecision('Rejected')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    Reject
                  </button>
                </div>
              )}
            </div>

            {selectedId && form.hoStatus === 'Pending' && !canApproveLetters && (
              <div className="text-[11px] text-slate-500 dark:text-slate-400 pt-1.5 border-t border-slate-100 dark:border-slate-800">
                Only <strong className="font-semibold text-slate-700 dark:text-slate-200">Head Office</strong> or{' '}
                <strong className="font-semibold text-slate-700 dark:text-slate-200">Dilbor Hossain</strong> can approve letters and unlock official seal &amp; PDF export.
              </div>
            )}
          </div>

          {/* AI Drafting Assistant */}
          <div className={`${cardClass} p-5 space-y-3.5`}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[var(--accent)]" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {isBoardResolution
                    ? 'AI Board Resolution Drafting'
                    : isCustomDoc
                    ? 'AI Custom Document Drafting'
                    : 'AI Letter Creation'}
                </h3>
              </div>
              <span className="text-[11px] text-slate-400">Uses Singo Letterhead</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Category">
                <select
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                  className={inputClass}
                >
                  {activeCategories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Tone">
                <select
                  value={aiTone}
                  onChange={(e) => setAiTone(e.target.value)}
                  className={inputClass}
                >
                  {isBoardResolution ? (
                    <>
                      <option>Indian Companies Act, 2013 Secretarial</option>
                      <option>Banking / Credit Facility &amp; BG</option>
                      <option>Government Tender / Authority Submission</option>
                      <option>Joint Venture / Consortium Governance</option>
                    </>
                  ) : (
                    <>
                      <option>Formal Government / PWD / NHAI</option>
                      <option>Corporate / Private EPC Client</option>
                      <option>Subcontractor / Vendor Notice</option>
                      <option>HR / Internal Certificate / Memo</option>
                    </>
                  )}
                </select>
              </Field>
            </div>

            <Field label="Brief instructions / key points for AI">
              <textarea
                rows={3}
                value={aiKeyPoints}
                onChange={(e) => setAiKeyPoints(e.target.value)}
                placeholder={
                  isBoardResolution
                    ? 'e.g., Authorize Director to bid for Assam PWD Highway Package IV (Rs. 42 Cr) and furnish Performance BG via SBI Khanapara.'
                    : isCustomDoc
                    ? 'e.g., Issue Work Completion Certificate to M/s Brahmaputra Infra Works for Rs. 4.85 Cr piling works completed on schedule.'
                    : 'e.g., Requesting 45-day Extension of Time without LD due to unprecedented monsoon rainfall at Ch 5+400.'
                }
                className={inputClass}
              />
            </Field>

            {aiError && (
              <p className="text-xs text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 rounded-lg px-3 py-2">
                {aiError}
              </p>
            )}

            <button
              type="button"
              disabled={aiBusy || isLockedApproved}
              onClick={handleAiDraft}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-950 hover:bg-slate-800 dark:hover:bg-slate-200 disabled:opacity-50 transition-all active:scale-[0.985] cursor-pointer"
            >
              {aiBusy ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Drafting with AI…
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" />
                  Draft {form.documentKind || 'letter'} with AI
                </>
              )}
            </button>
          </div>

          {/* Main Document Form + Seal & Signature Upload Studio */}
          <form onSubmit={handleSaveLetter} className={`${cardClass} p-5 space-y-4`}>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Document Content, Seal &amp; Signatures
            </h3>

            <div className="grid grid-cols-2 gap-3">
              <Field label="Ref No." required>
                <input
                  required
                  disabled={isLockedApproved}
                  value={form.refNo}
                  onChange={(e) => setForm({ ...form, refNo: e.target.value })}
                  className={inputClass}
                />
              </Field>
              <Field label="Issue Date" required>
                <input
                  type="date"
                  required
                  disabled={isLockedApproved}
                  value={form.letterDate}
                  onChange={(e) => setForm({ ...form, letterDate: e.target.value })}
                  className={inputClass}
                />
              </Field>
            </div>

            {isBoardResolution && (
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 space-y-3">
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Board Meeting Particulars
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Meeting Date" required>
                    <input
                      type="date"
                      required
                      disabled={isLockedApproved}
                      value={form.meetingDate || ''}
                      onChange={(e) => setForm({ ...form, meetingDate: e.target.value })}
                      className={inputClass}
                    />
                  </Field>
                  <Field label="Meeting Time">
                    <input
                      disabled={isLockedApproved}
                      value={form.meetingTime || ''}
                      onChange={(e) => setForm({ ...form, meetingTime: e.target.value })}
                      placeholder="11:00 A.M."
                      className={inputClass}
                    />
                  </Field>
                </div>
                <Field label="Meeting Venue">
                  <input
                    disabled={isLockedApproved}
                    value={form.meetingVenue || ''}
                    onChange={(e) => setForm({ ...form, meetingVenue: e.target.value })}
                    placeholder={DEFAULT_MEETING_VENUE}
                    className={inputClass}
                  />
                </Field>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Field label="Financial Year">
                <select
                  disabled={isLockedApproved}
                  value={form.financialYear || deriveFinancialYear(form.letterDate)}
                  onChange={(e) => setForm({ ...form, financialYear: e.target.value })}
                  className={inputClass}
                >
                  {FINANCIAL_YEAR_OPTIONS.map((fy) => (
                    <option key={fy} value={fy}>
                      {fy}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Linked Project (Optional)">
                <select
                  disabled={isLockedApproved}
                  value={form.projectCode}
                  onChange={(e) => setForm({ ...form, projectCode: e.target.value })}
                  className={inputClass}
                >
                  <option value="">General / Head Office</option>
                  {data.projects.map((p) => (
                    <option key={p.projectCode} value={p.projectCode}>
                      {p.projectCode} — {p.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Work Order Ref (Optional)">
                <input
                  disabled={isLockedApproved}
                  list="letter-wo-options"
                  value={form.workOrderRef || ''}
                  onChange={(e) => setForm({ ...form, workOrderRef: e.target.value })}
                  placeholder="WO / LoA Ref"
                  className={inputClass}
                />
                <datalist id="letter-wo-options">
                  {data.vendorWorkOrders.map((wo) => (
                    <option key={wo.id || wo.woNo} value={wo.woNo}>
                      {wo.woNo} — {wo.vendorName}
                    </option>
                  ))}
                </datalist>
              </Field>
            </div>

            {isBoardResolution ? (
              <div className="grid sm:grid-cols-2 gap-3">
                <Field label="Submitted To / Authority" required>
                  <input
                    required
                    disabled={isLockedApproved}
                    value={form.recipientOrg}
                    onChange={(e) => setForm({ ...form, recipientOrg: e.target.value })}
                    placeholder="SBI Khanapara / PWD Assam"
                    className={inputClass}
                  />
                </Field>
                <Field label="Agenda Item / Reference">
                  <input
                    disabled={isLockedApproved}
                    value={form.referenceLine}
                    onChange={(e) => setForm({ ...form, referenceLine: e.target.value })}
                    placeholder="AGENDA ITEM NO. 01"
                    className={inputClass}
                  />
                </Field>
              </div>
            ) : (
              form.showRecipientBlock !== false && (
                <>
                  <div className="grid sm:grid-cols-2 gap-3">
                    <Field label="Recipient Name / Title">
                      <input
                        disabled={isLockedApproved}
                        value={form.recipientName}
                        onChange={(e) => setForm({ ...form, recipientName: e.target.value })}
                        placeholder="The Executive Engineer"
                        className={inputClass}
                      />
                    </Field>
                    <Field label="Recipient Organization" required>
                      <input
                        required
                        disabled={isLockedApproved}
                        value={form.recipientOrg}
                        onChange={(e) => setForm({ ...form, recipientOrg: e.target.value })}
                        placeholder="PWD Roads Division"
                        className={inputClass}
                      />
                    </Field>
                  </div>
                  <Field label="Recipient Address">
                    <input
                      disabled={isLockedApproved}
                      value={form.recipientAddress}
                      onChange={(e) => setForm({ ...form, recipientAddress: e.target.value })}
                      placeholder="Dispur, Guwahati, Assam 781006"
                      className={inputClass}
                    />
                  </Field>
                </>
              )
            )}

            <Field label={isBoardResolution ? 'Resolution Heading' : 'Subject / Document Title'} required>
              <input
                required
                disabled={isLockedApproved}
                value={form.subject}
                onChange={(e) => setForm({ ...form, subject: e.target.value })}
                placeholder={
                  isBoardResolution
                    ? 'AUTHORIZATION TO PARTICIPATE IN TENDERS & SIGN CONTRACTS'
                    : 'Subject or Document Title'
                }
                className={inputClass}
              />
            </Field>

            {!isBoardResolution && form.showSubjectBlock !== false && (
              <div className="grid sm:grid-cols-2 gap-3">
                <Field label="Prior Reference Line (Optional)">
                  <input
                    disabled={isLockedApproved}
                    value={form.referenceLine}
                    onChange={(e) => setForm({ ...form, referenceLine: e.target.value })}
                    placeholder="LoA No. PWD/LOA/2026/408"
                    className={inputClass}
                  />
                </Field>
                <Field label="Salutation (Optional)">
                  <input
                    disabled={isLockedApproved}
                    value={form.salutation || ''}
                    onChange={(e) => setForm({ ...form, salutation: e.target.value })}
                    placeholder="Respected Sir/Madam,"
                    className={inputClass}
                  />
                </Field>
              </div>
            )}

            <Field label={isBoardResolution ? 'Resolution Clauses' : 'Document Body'} required>
              <textarea
                required
                rows={7}
                disabled={isLockedApproved}
                value={form.body}
                onChange={(e) => setForm({ ...form, body: e.target.value })}
                placeholder={
                  isBoardResolution
                    ? 'RESOLVED THAT ...\n\nRESOLVED FURTHER THAT ...'
                    : 'Write paragraphs separated by a blank line, or use AI Drafting above.'
                }
                className={inputClass}
              />
            </Field>

            <Field label="Closing Line">
              <input
                disabled={isLockedApproved}
                value={form.closing || ''}
                onChange={(e) => setForm({ ...form, closing: e.target.value })}
                placeholder={isBoardResolution ? '// CERTIFIED TRUE COPY //' : 'Thanking you, Yours faithfully,'}
                className={inputClass}
              />
            </Field>

            {/* Super-Admin-Controlled User Seal & Signature Block (Locked to Assigned Profile) */}
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  <Lock className="w-3.5 h-3.5 text-[var(--accent)]" />
                  Authorized Signatory &amp; Seal (Super Admin Controlled)
                </div>
                {isSuperAdmin && onNavigateToAdmin && (
                  <button
                    type="button"
                    onClick={onNavigateToAdmin}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent-text)] hover:underline cursor-pointer"
                  >
                    <Settings className="w-3 h-3" />
                    Manage User Seals
                  </button>
                )}
              </div>

              {resolvedPrimarySigProfile && resolvedPrimarySigProfile.signingEnabled ? (
                <div className="p-3.5 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="text-xs space-y-0.5">
                      <p className="font-semibold text-slate-900 dark:text-slate-100">
                        {form.signatoryName}
                      </p>
                      <p className="text-slate-600 dark:text-slate-400">
                        {form.signatoryDesignation}
                        {form.signatoryDin ? ` · ${form.signatoryDin}` : ''}
                      </p>
                      <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium pt-0.5">
                        Sign: {resolvedPrimarySigProfile.signatureMode} · Seal:{' '}
                        {resolvedPrimarySigProfile.sealMode} (Locked by Super Admin)
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {resolvedPrimarySigProfile.signatureMode === 'uploaded' &&
                        resolvedPrimarySigProfile.signatureDataUrl && (
                          <img
                            src={resolvedPrimarySigProfile.signatureDataUrl}
                            alt="Assigned user signature"
                            className="h-9 max-w-[96px] object-contain bg-white rounded border border-slate-200 px-1.5 py-0.5"
                          />
                        )}
                      {resolvedPrimarySigProfile.sealMode === 'uploaded' &&
                      resolvedPrimarySigProfile.sealDataUrl ? (
                        <img
                          src={resolvedPrimarySigProfile.sealDataUrl}
                          alt="Assigned company seal"
                          className="h-10 w-10 object-contain bg-white rounded border border-slate-200 p-0.5"
                        />
                      ) : resolvedPrimarySigProfile.sealMode === 'default' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300">
                          <Stamp className="w-3 h-3 text-[var(--accent)]" />
                          Official Seal
                        </span>
                      ) : null}
                    </div>
                  </div>
                  {resolvedPrimarySigProfile.signatureMode === 'esigned' && !isLockedApproved && (
                    <Field label="E-Sign Date">
                      <input
                        type="date"
                        value={form.esignedDate || form.letterDate}
                        onChange={(e) => setForm({ ...form, esignedDate: e.target.value })}
                        className={inputClass}
                      />
                    </Field>
                  )}
                </div>
              ) : (
                <div className="p-3.5 rounded-xl border border-amber-200 dark:border-amber-900/70 bg-amber-50/60 dark:bg-amber-950/30 space-y-2">
                  <div className="flex items-start gap-2 text-xs text-amber-900 dark:text-amber-200">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold">
                        Your Seal &amp; Signature is not configured yet
                      </p>
                      <p className="text-[11px] text-amber-800/90 dark:text-amber-300/90 mt-0.5">
                        Users can sign letters only with the Seal &amp; Signature set by the Super Admin. You may still draft and save this letter; ask the Super Admin to assign your seal &amp; signature in Admin &amp; Masters → Users &amp; RBAC.
                      </p>
                    </div>
                  </div>
                  {isSuperAdmin && onNavigateToAdmin && (
                    <button
                      type="button"
                      onClick={onNavigateToAdmin}
                      className={btnSecondaryClass}
                    >
                      <Settings className="w-3.5 h-3.5" />
                      Configure Seal &amp; Sign in Users &amp; RBAC
                    </button>
                  )}
                </div>
              )}

              {/* Optional Joint Signatory (Restricted to Super-Admin-Configured Signatories) */}
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
                <label className="flex items-center justify-between gap-3 cursor-pointer select-none">
                  <span className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                    <Users className="w-3.5 h-3.5 text-[var(--accent)]" />
                    Joint Signatory (Optional · Authorized Signatories Only)
                  </span>
                  <span className="inline-flex items-center gap-2 text-xs text-slate-500">
                    <input
                      type="checkbox"
                      disabled={isLockedApproved}
                      checked={Boolean(form.jointSignEnabled)}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setForm((prev) => ({
                          ...prev,
                          jointSignEnabled: checked,
                          ...(checked
                            ? {}
                            : {
                                jointSignatoryUserId: '',
                                jointSignatoryName: '',
                                jointSignatoryDesignation: '',
                                jointSignatoryDin: '',
                                jointSignatureStyle: 'none',
                              }),
                        }));
                      }}
                      className="w-4 h-4 accent-[var(--accent)] rounded"
                    />
                    <span>{form.jointSignEnabled ? 'Enabled' : 'Add Co-Signatory'}</span>
                  </span>
                </label>

                {form.jointSignEnabled && (
                  <div className="erp-panel-reveal p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 space-y-2.5">
                    <Field label="Select Authorized Joint Signatory (Set by Super Admin)">
                      <select
                        disabled={isLockedApproved}
                        value={form.jointSignatoryUserId || ''}
                        onChange={(e) => handleSelectJointSignatory(e.target.value)}
                        className={inputClass}
                      >
                        <option value="">— Select Super-Admin-Configured Signatory —</option>
                        {authorizedSignatories
                          .filter((s) => s.userId !== (form.signatoryUserId || uid))
                          .map((s) => (
                            <option key={s.userId} value={s.userId}>
                              {s.signatoryName} — {s.signatoryDesignation}
                            </option>
                          ))}
                      </select>
                    </Field>
                    {resolvedJointSigProfile && (
                      <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300">
                        <span>
                          {resolvedJointSigProfile.signatoryName} ·{' '}
                          {resolvedJointSigProfile.signatoryDesignation}
                        </span>
                        <span className="font-mono text-emerald-700 dark:text-emerald-400">
                          Sign: {resolvedJointSigProfile.signatureMode}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Optional Verification QR Code */}
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                <label className="flex items-center justify-between gap-3 cursor-pointer select-none">
                  <span className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                    <QrCode className="w-3.5 h-3.5 text-[var(--accent)]" />
                    Document Verification QR Code (Optional)
                  </span>
                  <span className="inline-flex items-center gap-2 text-xs text-slate-500">
                    <input
                      type="checkbox"
                      disabled={isLockedApproved}
                      checked={Boolean(form.qrEnabled)}
                      onChange={(e) => setForm({ ...form, qrEnabled: e.target.checked })}
                      className="w-4 h-4 accent-[var(--accent)] rounded"
                    />
                    <span>{form.qrEnabled ? 'Included on Letter' : 'Add QR Code'}</span>
                  </span>
                </label>

                {form.qrEnabled && (
                  <div className="erp-panel-reveal p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 space-y-2">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Encodes Singo company name, Ref No., issue date, subject, signatory, and Head Office approval status.
                    </p>
                    <Field label="Optional Custom URL or Verification Note (in QR)">
                      <input
                        disabled={isLockedApproved}
                        value={form.qrCustomPayload || ''}
                        onChange={(e) => setForm({ ...form, qrCustomPayload: e.target.value })}
                        placeholder="e.g., https://www.singo.co.in/verify or Tender Portal Ref"
                        className={inputClass}
                      />
                    </Field>
                  </div>
                )}
              </div>
            </div>

            {!isLockedApproved && (
              <div className="flex justify-end gap-2 pt-2">
                <button type="submit" disabled={busy} className={btnPrimaryClass}>
                  {busy
                    ? 'Submitting for HO Approval…'
                    : selectedId
                    ? 'Update & keep in HO approval queue'
                    : `Save ${form.documentKind || 'Letter'} for HO / Dilbor approval`}
                </button>
              </div>
            )}
          </form>
        </div>

        {/* Right: Live Official A4 Singo Letterhead Preview (with Pinned Header & Footer) */}
        <div className="xl:col-span-7 xl:sticky xl:top-20">
          <LetterheadPreview
            letter={form}
            uploadedSignatureDataUrl={resolvedPrimarySigProfile?.signatureDataUrl || null}
            jointUploadedSignatureDataUrl={resolvedJointSigProfile?.signatureDataUrl || null}
            uploadedSealDataUrl={resolvedPrimarySigProfile?.sealDataUrl || null}
            isLockedApproved={isLockedApproved}
            onTogglePinHeaderFooter={() =>
              setForm((prev) => ({ ...prev, pinHeaderFooter: prev.pinHeaderFooter === false }))
            }
          />
        </div>
      </div>

      {/* Direct Email Modal */}
      <EmailComposeModal
        open={Boolean(emailDraft)}
        onClose={() => setEmailDraft(null)}
        userEmail={senderEmail}
        draft={emailDraft}
        onToast={onToast}
      />
    </div>
  );
}
