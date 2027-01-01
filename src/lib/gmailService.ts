import { DocumentStoreRecord, LetterRecord, PayslipTemplate, SalarySlipRecord } from './types';
import { formatDate, formatINR } from './format';

export interface EmailAttachment {
  filename: string;
  mimeType: string;
  base64Content: string;
}

export interface SendGmailPayload {
  accessToken: string;
  fromEmail: string;
  to: string;
  cc?: string;
  subject: string;
  htmlBody: string;
  textBody?: string;
  attachment?: EmailAttachment;
}

function escapeHtml(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function utf8ToBase64(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function toBase64Url(str: string): string {
  return utf8ToBase64(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function encodeMimeHeader(value: string): string {
  if (/^[\x20-\x7E]*$/.test(value)) return value;
  return `=?UTF-8?B?${utf8ToBase64(value)}?=`;
}

export async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = String(reader.result || '');
      const idx = res.indexOf(',');
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = () => reject(new Error('Could not read file attachment.'));
    reader.readAsDataURL(blob);
  });
}

function buildRawMimeMessage(payload: SendGmailPayload): string {
  const headers = [
    `From: ${payload.fromEmail}`,
    `To: ${payload.to.trim()}`,
    ...(payload.cc?.trim() ? [`Cc: ${payload.cc.trim()}`] : []),
    `Subject: ${encodeMimeHeader(payload.subject.trim())}`,
    'MIME-Version: 1.0',
  ];

  if (!payload.attachment) {
    headers.push('Content-Type: text/html; charset="UTF-8"');
    headers.push('Content-Transfer-Encoding: base64');
    return `${headers.join('\r\n')}\r\n\r\n${utf8ToBase64(payload.htmlBody)}`;
  }

  const boundary = `singo_erp_${Date.now().toString(36)}`;
  headers.push(`Content-Type: multipart/mixed; boundary="${boundary}"`);

  const safeFilename = payload.attachment.filename.replace(/["\r\n]/g, '_');
  const parts = [
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    utf8ToBase64(payload.htmlBody),
    `--${boundary}`,
    `Content-Type: ${payload.attachment.mimeType || 'application/octet-stream'}; name="${safeFilename}"`,
    `Content-Disposition: attachment; filename="${safeFilename}"`,
    'Content-Transfer-Encoding: base64',
    '',
    payload.attachment.base64Content,
    `--${boundary}--`,
  ];

  return `${headers.join('\r\n')}\r\n\r\n${parts.join('\r\n')}`;
}

export async function sendGmailMessage(payload: SendGmailPayload): Promise<{ id: string }> {
  const rawMime = buildRawMimeMessage(payload);
  const raw = toBase64Url(rawMime);

  const response = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${payload.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw }),
  });

  if (!response.ok) {
    let detail = `HTTP ${response.status}`;
    try {
      const errJson = await response.json();
      detail = errJson?.error?.message || detail;
    } catch {
      // ignore json parse failure
    }
    throw new Error(`Gmail send failed: ${detail}`);
  }

  const data = await response.json();
  return { id: data.id || 'sent' };
}

export function buildLetterEmailHtml(letter: LetterRecord, customNote?: string): string {
  const bodyHtml = escapeHtml(letter.body).replace(/\n/g, '<br/>');
  const statusLabel =
    letter.hoStatus === 'Approved'
      ? 'Head Office Approved'
      : letter.hoStatus === 'Rejected'
      ? 'Revision Required'
      : 'Pending Head Office Approval';

  return `
  <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 680px; margin: 0 auto; color: #0f172a; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
    <div style="background: #1e3a8a; color: #ffffff; padding: 20px 24px;">
      <div style="font-size: 16px; font-weight: 700; letter-spacing: 0.02em;">SINGO ENGINEERING INDIA PVT LTD</div>
      <div style="font-size: 12px; opacity: 0.85; margin-top: 3px;">Official Correspondence · ${escapeHtml(letter.documentKind || 'Official Letter')}</div>
    </div>
    <div style="padding: 24px;">
      ${
        customNote?.trim()
          ? `<div style="margin-bottom: 18px; padding: 12px 14px; background: #f8fafc; border-left: 3px solid #2563eb; font-size: 13px; color: #334155;">${escapeHtml(customNote).replace(/\n/g, '<br/>')}</div>`
          : ''
      }
      <table style="width: 100%; font-size: 12px; color: #475569; margin-bottom: 16px; border-bottom: 1px solid #e2e8f0; padding-bottom: 10px;">
        <tr>
          <td><strong>Ref No.:</strong> ${escapeHtml(letter.refNo)}</td>
          <td style="text-align: right;"><strong>Date:</strong> ${escapeHtml(formatDate(letter.letterDate))}</td>
        </tr>
        <tr>
          <td><strong>Status:</strong> ${escapeHtml(statusLabel)}</td>
          <td style="text-align: right;">${letter.projectCode ? `<strong>Project:</strong> ${escapeHtml(letter.projectCode)}` : ''}</td>
        </tr>
      </table>
      ${
        letter.recipientOrg
          ? `<div style="font-size: 13px; margin-bottom: 14px;"><strong>To,</strong><br/>${
              letter.recipientName ? `${escapeHtml(letter.recipientName)}<br/>` : ''
            }${escapeHtml(letter.recipientOrg)}${
              letter.recipientAddress ? `<br/>${escapeHtml(letter.recipientAddress)}` : ''
            }</div>`
          : ''
      }
      <div style="font-size: 14px; font-weight: 700; margin-bottom: 12px; color: #0f172a;">Subject: ${escapeHtml(letter.customTitle || letter.subject)}</div>
      <div style="font-size: 13px; line-height: 1.65; color: #1e293b; margin-bottom: 22px;">
        ${letter.salutation ? `<p>${escapeHtml(letter.salutation)}</p>` : ''}
        <p>${bodyHtml}</p>
      </div>
      <div style="border-top: 1px solid #e2e8f0; padding-top: 14px; font-size: 13px;">
        <div>${escapeHtml(letter.closing || 'Yours faithfully,')}</div>
        <div style="margin-top: 14px; font-weight: 700;">${escapeHtml(letter.signatoryName)}</div>
        <div style="font-size: 12px; color: #475569;">${escapeHtml(letter.signatoryDesignation)}</div>
        <div style="font-size: 11px; color: #64748b; margin-top: 2px;">For Singo Engineering India Pvt Ltd</div>
      </div>
    </div>
    <div style="background: #f8fafc; padding: 12px 24px; font-size: 11px; color: #64748b; border-top: 1px solid #e2e8f0;">
      Sent directly via Singo Engineering ERP · CIN: U45201AS2018PTC
    </div>
  </div>`;
}

export function buildDocumentEmailHtml(docRec: DocumentStoreRecord, customNote?: string): string {
  return `
  <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 660px; margin: 0 auto; color: #0f172a; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
    <div style="background: #0f172a; color: #ffffff; padding: 18px 24px;">
      <div style="font-size: 15px; font-weight: 700;">SINGO ENGINEERING INDIA PVT LTD</div>
      <div style="font-size: 12px; opacity: 0.8; margin-top: 2px;">Documents Store · ${escapeHtml(docRec.vaultType)} Vault</div>
    </div>
    <div style="padding: 22px 24px;">
      ${
        customNote?.trim()
          ? `<p style="font-size: 13px; line-height: 1.6; color: #1e293b; margin: 0 0 16px;">${escapeHtml(customNote).replace(/\n/g, '<br/>')}</p>`
          : ''
      }
      <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
        <tr><td style="padding: 7px 10px; background: #f8fafc; border: 1px solid #e2e8f0; width: 34%;"><strong>Document No.</strong></td><td style="padding: 7px 10px; border: 1px solid #e2e8f0;">${escapeHtml(docRec.docNo)}</td></tr>
        <tr><td style="padding: 7px 10px; background: #f8fafc; border: 1px solid #e2e8f0;"><strong>Title</strong></td><td style="padding: 7px 10px; border: 1px solid #e2e8f0;">${escapeHtml(docRec.title)}</td></tr>
        <tr><td style="padding: 7px 10px; background: #f8fafc; border: 1px solid #e2e8f0;"><strong>Category</strong></td><td style="padding: 7px 10px; border: 1px solid #e2e8f0;">${escapeHtml(docRec.vaultType)} — ${escapeHtml(docRec.category)}</td></tr>
        ${docRec.financialYear ? `<tr><td style="padding: 7px 10px; background: #f8fafc; border: 1px solid #e2e8f0;"><strong>Financial Year</strong></td><td style="padding: 7px 10px; border: 1px solid #e2e8f0;">${escapeHtml(docRec.financialYear)}</td></tr>` : ''}
        ${docRec.workOrderRef ? `<tr><td style="padding: 7px 10px; background: #f8fafc; border: 1px solid #e2e8f0;"><strong>Work Order Ref</strong></td><td style="padding: 7px 10px; border: 1px solid #e2e8f0;">${escapeHtml(docRec.workOrderRef)}</td></tr>` : ''}
        ${docRec.enlistmentDepartment ? `<tr><td style="padding: 7px 10px; background: #f8fafc; border: 1px solid #e2e8f0;"><strong>Department</strong></td><td style="padding: 7px 10px; border: 1px solid #e2e8f0;">${escapeHtml(docRec.enlistmentDepartment)} ${docRec.enlistmentClass ? `(${escapeHtml(docRec.enlistmentClass)})` : ''}</td></tr>` : ''}
        ${docRec.issueDate ? `<tr><td style="padding: 7px 10px; background: #f8fafc; border: 1px solid #e2e8f0;"><strong>Issue / Expiry</strong></td><td style="padding: 7px 10px; border: 1px solid #e2e8f0;">${escapeHtml(formatDate(docRec.issueDate))} · ${docRec.expiryDate ? `Expires ${escapeHtml(formatDate(docRec.expiryDate))}` : 'No Expiry'}</td></tr>` : ''}
        ${docRec.fileUrl ? `<tr><td style="padding: 7px 10px; background: #f8fafc; border: 1px solid #e2e8f0;"><strong>Cloud Document Link</strong></td><td style="padding: 7px 10px; border: 1px solid #e2e8f0;"><a href="${escapeHtml(docRec.fileUrl)}">${escapeHtml(docRec.fileUrl)}</a></td></tr>` : ''}
      </table>
      ${docRec.notes ? `<p style="font-size: 12px; color: #475569; margin-top: 14px;"><strong>Remarks:</strong> ${escapeHtml(docRec.notes)}</p>` : ''}
    </div>
    <div style="background: #f8fafc; padding: 12px 24px; font-size: 11px; color: #64748b; border-top: 1px solid #e2e8f0;">
      Shared from Singo Engineering ERP Documents Store
    </div>
  </div>`;
}

export function getDefaultPayslipTemplate(workspaceId = 'singo-india'): PayslipTemplate {
  return {
    id: 'default',
    workspaceId,
    templateName: 'Singo Corporate Standard Payslip',
    companyName: 'SINGO ENGINEERING INDIA PVT LTD',
    companySubtitle: 'Civil, Structural & Infrastructure EPC Contractors',
    companyAddress: 'Guwahati, Assam — 781005, India',
    companyContact: 'hr@singoengineering.in · www.singoengineering.in',
    cinNo: 'U45201AS2018PTC',
    pfEstCode: 'AS/GHY/0048219',
    esicCode: '43000482190001001',
    accentColor: '#1d4ed8',
    headerStyle: 'modern-band',
    showLogo: true,
    showBankDetails: true,
    showStatutoryIds: true,
    showAttendanceSummary: true,
    showPaymentRef: true,
    showAuthorizedSignatory: true,
    showCompanySeal: true,
    authorizedSignatoryLabel: 'Authorized Signatory — HR & Payroll',
    footerNote: 'This is a computer-generated salary slip issued by Singo Engineering India Pvt Ltd.',
    confidentialityText: 'PRIVATE & CONFIDENTIAL — FOR EMPLOYEE USE ONLY',
  };
}

export function buildPayslipEmailHtml(
  slip: SalarySlipRecord,
  templateInput?: PayslipTemplate,
  customNote?: string
): string {
  const tpl = templateInput || getDefaultPayslipTemplate();
  const accent = tpl.accentColor || '#1d4ed8';
  const earningsRows = [
    ['Basic Salary', slip.basicSalary || 0],
    ['House Rent Allowance (HRA)', slip.hra || 0],
    ['Conveyance Allowance', slip.conveyanceAllowance || 0],
    ['Special Allowance', slip.specialAllowance || 0],
    ['Overtime / Site Allowance', slip.overtimeAmount || 0],
    ['Bonus / Incentive', slip.bonusAmount || 0],
  ].filter(([, amt]) => Number(amt) > 0);

  const deductionRows = [
    ['Provident Fund (EPF)', slip.pfDeduction || 0],
    ['ESIC Contribution', slip.esicDeduction || 0],
    ['Professional Tax (PT)', slip.professionalTax || 0],
    ['Income Tax (TDS)', slip.tdsDeduction || 0],
    ['Advance Recovery', slip.advanceRecovery || 0],
    ['Other Deductions', slip.otherDeduction || 0],
  ].filter(([, amt]) => Number(amt) > 0);

  const maxRows = Math.max(earningsRows.length, deductionRows.length, 1);
  const tableRowsHtml = Array.from({ length: maxRows })
    .map((_, idx) => {
      const eRow = earningsRows[idx];
      const dRow = deductionRows[idx];
      return `<tr>
        <td style="padding: 7px 10px; border: 1px solid #e2e8f0;">${eRow ? escapeHtml(eRow[0]) : ''}</td>
        <td style="padding: 7px 10px; border: 1px solid #e2e8f0; text-align: right; font-family: monospace;">${eRow ? escapeHtml(formatINR(Number(eRow[1]))) : ''}</td>
        <td style="padding: 7px 10px; border: 1px solid #e2e8f0;">${dRow ? escapeHtml(dRow[0]) : ''}</td>
        <td style="padding: 7px 10px; border: 1px solid #e2e8f0; text-align: right; font-family: monospace;">${dRow ? escapeHtml(formatINR(Number(dRow[1]))) : ''}</td>
      </tr>`;
    })
    .join('');

  const headerStyleCss =
    tpl.headerStyle === 'modern-band'
      ? `background: ${escapeHtml(accent)}; color: #ffffff; padding: 20px 24px;`
      : tpl.headerStyle === 'minimal-border'
      ? `background: #ffffff; color: #0f172a; padding: 20px 24px; border-bottom: 3px solid ${escapeHtml(accent)};`
      : `background: #f8fafc; color: #0f172a; padding: 20px 24px; border-bottom: 2px solid ${escapeHtml(accent)};`;

  return `
  <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 720px; margin: 0 auto; color: #0f172a; border: 1px solid #cbd5e1; border-radius: 10px; overflow: hidden; background: #ffffff;">
    <div style="${headerStyleCss}">
      <div style="font-size: 17px; font-weight: 800; letter-spacing: 0.01em;">${escapeHtml(tpl.companyName)}</div>
      ${tpl.companySubtitle ? `<div style="font-size: 12px; opacity: 0.88; margin-top: 2px;">${escapeHtml(tpl.companySubtitle)}</div>` : ''}
      ${tpl.companyAddress ? `<div style="font-size: 11px; opacity: 0.8; margin-top: 3px;">${escapeHtml(tpl.companyAddress)}${tpl.companyContact ? ` · ${escapeHtml(tpl.companyContact)}` : ''}</div>` : ''}
    </div>

    <div style="padding: 20px 24px;">
      ${
        customNote?.trim()
          ? `<p style="font-size: 13px; color: #334155; margin: 0 0 16px;">${escapeHtml(customNote).replace(/\n/g, '<br/>')}</p>`
          : ''
      }
      <div style="display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 14px; border-bottom: 1px solid #e2e8f0; padding-bottom: 10px;">
        <div>
          <div style="font-size: 15px; font-weight: 700; color: ${escapeHtml(accent)};">SALARY SLIP — ${escapeHtml(slip.payMonth)}</div>
          <div style="font-size: 11px; color: #64748b; margin-top: 2px;">Slip No: ${escapeHtml(slip.slipNo)} · Pay Date: ${escapeHtml(formatDate(slip.payDate))}</div>
        </div>
        <div style="text-align: right; font-size: 12px;">
          <strong>Status:</strong> ${escapeHtml(slip.paymentStatus)}
        </div>
      </div>

      <table style="width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 16px;">
        <tr>
          <td style="padding: 6px 8px; background: #f8fafc; border: 1px solid #e2e8f0;"><strong>Employee Name</strong></td>
          <td style="padding: 6px 8px; border: 1px solid #e2e8f0;">${escapeHtml(slip.employeeName)}</td>
          <td style="padding: 6px 8px; background: #f8fafc; border: 1px solid #e2e8f0;"><strong>Employee Code</strong></td>
          <td style="padding: 6px 8px; border: 1px solid #e2e8f0; font-family: monospace;">${escapeHtml(slip.empCode)}</td>
        </tr>
        <tr>
          <td style="padding: 6px 8px; background: #f8fafc; border: 1px solid #e2e8f0;"><strong>Designation</strong></td>
          <td style="padding: 6px 8px; border: 1px solid #e2e8f0;">${escapeHtml(slip.designation || '—')}</td>
          <td style="padding: 6px 8px; background: #f8fafc; border: 1px solid #e2e8f0;"><strong>Department / Site</strong></td>
          <td style="padding: 6px 8px; border: 1px solid #e2e8f0;">${escapeHtml([slip.department, slip.siteLocation].filter(Boolean).join(' · ') || '—')}</td>
        </tr>
        ${
          tpl.showBankDetails !== false || tpl.showStatutoryIds !== false
            ? `<tr>
          <td style="padding: 6px 8px; background: #f8fafc; border: 1px solid #e2e8f0;"><strong>Bank Account</strong></td>
          <td style="padding: 6px 8px; border: 1px solid #e2e8f0;">${escapeHtml(slip.bankSummary || '—')}</td>
          <td style="padding: 6px 8px; background: #f8fafc; border: 1px solid #e2e8f0;"><strong>PAN / UAN</strong></td>
          <td style="padding: 6px 8px; border: 1px solid #e2e8f0; font-family: monospace;">${escapeHtml([slip.panNo, slip.uanNo].filter(Boolean).join(' / ') || '—')}</td>
        </tr>`
            : ''
        }
        ${
          tpl.showAttendanceSummary !== false
            ? `<tr>
          <td style="padding: 6px 8px; background: #f8fafc; border: 1px solid #e2e8f0;"><strong>Attendance</strong></td>
          <td style="padding: 6px 8px; border: 1px solid #e2e8f0;">Working: ${slip.workingDays ?? 30} · Paid: ${slip.paidDays ?? 30} · LOP: ${slip.lopDays ?? 0}</td>
          <td style="padding: 6px 8px; background: #f8fafc; border: 1px solid #e2e8f0;"><strong>Payment Ref No.</strong></td>
          <td style="padding: 6px 8px; border: 1px solid #e2e8f0; font-family: monospace;">${escapeHtml([slip.paymentMode, slip.paymentRefNo].filter(Boolean).join(' · ') || 'Pending')}</td>
        </tr>`
            : ''
        }
      </table>

      <table style="width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 16px;">
        <thead>
          <tr style="background: #f1f5f9;">
            <th style="padding: 8px 10px; border: 1px solid #cbd5e1; text-align: left;">Earnings</th>
            <th style="padding: 8px 10px; border: 1px solid #cbd5e1; text-align: right;">Amount (₹)</th>
            <th style="padding: 8px 10px; border: 1px solid #cbd5e1; text-align: left;">Deductions</th>
            <th style="padding: 8px 10px; border: 1px solid #cbd5e1; text-align: right;">Amount (₹)</th>
          </tr>
        </thead>
        <tbody>
          ${tableRowsHtml}
          <tr style="background: #f8fafc; font-weight: 700;">
            <td style="padding: 8px 10px; border: 1px solid #cbd5e1;">Gross Earnings</td>
            <td style="padding: 8px 10px; border: 1px solid #cbd5e1; text-align: right; font-family: monospace;">${escapeHtml(formatINR(slip.grossEarnings))}</td>
            <td style="padding: 8px 10px; border: 1px solid #cbd5e1;">Total Deductions</td>
            <td style="padding: 8px 10px; border: 1px solid #cbd5e1; text-align: right; font-family: monospace;">${escapeHtml(formatINR(slip.totalDeductions))}</td>
          </tr>
        </tbody>
      </table>

      <div style="background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 8px; padding: 14px 16px; display: flex; justify-content: space-between; align-items: center;">
        <span style="font-size: 13px; font-weight: 700; color: #1e3a8a;">NET SALARY PAYABLE</span>
        <span style="font-size: 20px; font-weight: 800; font-family: monospace; color: ${escapeHtml(accent)};">${escapeHtml(formatINR(slip.netPay))}</span>
      </div>

      ${
        tpl.footerNote
          ? `<p style="font-size: 11px; color: #475569; margin-top: 16px;">${escapeHtml(tpl.footerNote)}</p>`
          : ''
      }
    </div>
    <div style="background: #f8fafc; padding: 10px 24px; font-size: 10px; color: #64748b; border-top: 1px solid #e2e8f0; display: flex; justify-content: space-between;">
      <span>${escapeHtml(tpl.confidentialityText || 'CONFIDENTIAL PAYSLIP')}</span>
      <span>${tpl.cinNo ? `CIN: ${escapeHtml(tpl.cinNo)}` : ''}</span>
    </div>
  </div>`;
}
