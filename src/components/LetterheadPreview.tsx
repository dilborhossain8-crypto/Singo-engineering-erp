import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Pin, PinOff, ShieldCheck } from 'lucide-react';
import { LetterRecord, LetterSignatureStyle } from '../lib/types';

const LOGO_URL = '/assets/aistudio/20540d03-83bf-4ce6-ae1f-9ecb7ec45938_beaa713a.jpeg';

export function CompanySealSvg({ approved, compact = false }: { approved: boolean; compact?: boolean }) {
  return (
    <svg
      viewBox="0 0 180 180"
      className={`${compact ? 'w-24 h-24' : 'w-28 h-28'} select-none ${approved ? 'opacity-90' : 'opacity-35'}`}
      aria-label="Singo Engineering India Pvt Ltd Official Seal"
    >
      <defs>
        <path id="sealOuterTop" d="M 24,90 A 66,66 0 1,1 156,90" />
        <path id="sealOuterBottom" d="M 156,90 A 66,66 0 1,1 24,90" />
      </defs>
      <circle cx="90" cy="90" r="82" fill="none" stroke="#1e3a8a" strokeWidth="3" />
      <circle cx="90" cy="90" r="76" fill="none" stroke="#1e3a8a" strokeWidth="1.2" />
      <circle cx="90" cy="90" r="50" fill="none" stroke="#1e3a8a" strokeWidth="1.5" />
      <text
        fill="#1e3a8a"
        fontSize="11.5"
        fontWeight="700"
        letterSpacing="1.6"
        fontFamily="serif"
      >
        <textPath href="#sealOuterTop" startOffset="50%" textAnchor="middle">
          SINGO ENGINEERING INDIA PVT. LTD.
        </textPath>
      </text>
      <text
        fill="#1e3a8a"
        fontSize="10.5"
        fontWeight="700"
        letterSpacing="2"
        fontFamily="serif"
      >
        <textPath href="#sealOuterBottom" startOffset="50%" textAnchor="middle">
          ★ GUWAHATI · ASSAM ★
        </textPath>
      </text>
      <text
        x="90"
        y="80"
        textAnchor="middle"
        fill="#1e3a8a"
        fontSize="9"
        fontWeight="700"
        fontFamily="monospace"
      >
        OFFICIAL SEAL
      </text>
      <text
        x="90"
        y="95"
        textAnchor="middle"
        fill="#1e3a8a"
        fontSize="7.4"
        fontWeight="600"
        fontFamily="monospace"
      >
        U45201AS2018PTC
      </text>
      <text
        x="90"
        y="107"
        textAnchor="middle"
        fill="#1e3a8a"
        fontSize="8.5"
        fontWeight="700"
        fontFamily="monospace"
      >
        018879
      </text>
    </svg>
  );
}

function formatDisplayDate(iso?: string): string {
  if (!iso) return '';
  const parts = iso.split('-');
  if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`;
  return iso;
}

function formatLongMeetingDate(iso?: string): string {
  if (!iso) return '___________';
  const parsed = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return formatDisplayDate(iso);
  return parsed
    .toLocaleDateString('en-IN', {
      weekday: 'long',
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    })
    .toUpperCase();
}

function renderResolutionParagraph(para: string) {
  const leadMatch = para.match(
    /^(\s*(?:"|“)?(?:RESOLVED FURTHER THAT|FURTHER RESOLVED THAT|RESOLVED THAT|CERTIFIED THAT))/i
  );
  if (!leadMatch) {
    return para;
  }
  const prefix = leadMatch[1];
  const rest = para.slice(prefix.length);
  return (
    <>
      <span className="font-bold">{prefix}</span>
      {rest}
    </>
  );
}

function LetterQrCode({
  payload,
  approved,
}: {
  payload: string;
  approved: boolean;
}) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(payload, {
      width: 156,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl(null);
      });
    return () => {
      active = false;
    };
  }, [payload]);

  return (
    <div className="flex flex-col items-center shrink-0">
      <div className="p-1 bg-white border border-slate-300 rounded">
        {dataUrl ? (
          <img
            src={dataUrl}
            alt="Document verification QR code"
            className="w-[72px] h-[72px] block"
          />
        ) : (
          <div className="w-[72px] h-[72px] flex items-center justify-center text-[9px] font-mono text-slate-400">
            QR…
          </div>
        )}
      </div>
      <span className="mt-1 text-[8.5px] font-mono uppercase tracking-wider text-slate-600">
        {approved ? 'Scan to Verify' : 'Draft QR'}
      </span>
    </div>
  );
}

function SignatureBlock({
  isApproved,
  name,
  designation,
  din,
  signatureStyle,
  signatureText,
  esignedDate,
  letterDate,
  drawnUrl,
  uploadedUrl,
  align = 'left',
}: {
  isApproved: boolean;
  name?: string;
  designation?: string;
  din?: string;
  signatureStyle?: LetterSignatureStyle;
  signatureText?: string;
  esignedDate?: string;
  letterDate?: string;
  drawnUrl?: string | null;
  uploadedUrl?: string | null;
  align?: 'left' | 'right';
}) {
  const alignClass = align === 'right' ? 'text-right items-end' : 'text-left items-start';
  const resolvedImageUrl =
    signatureStyle === 'uploaded'
      ? uploadedUrl
      : signatureStyle === 'drawn'
      ? drawnUrl
      : null;
  const resolvedEsignDate = formatDisplayDate(esignedDate || letterDate) || '—';

  return (
    <div className={`flex flex-col space-y-0.5 ${alignClass}`}>
      <div className={`min-h-[58px] flex items-center py-1 ${align === 'right' ? 'justify-end' : 'justify-start'}`}>
        {isApproved ? (
          signatureStyle === 'esigned' ? (
            <div className="border border-blue-900/45 bg-blue-50/40 rounded px-2.5 py-1.5 text-left max-w-[235px]">
              <div className="flex items-center gap-1 text-[8.5px] font-mono font-bold uppercase tracking-wider text-blue-900">
                <ShieldCheck className="w-3 h-3 text-emerald-700 shrink-0" />
                <span>Digitally E-Signed</span>
              </div>
              <div className="text-[11px] font-bold text-slate-950 leading-tight mt-0.5 truncate">
                {name || 'Authorized Signatory'}
              </div>
              <div className="text-[9.5px] font-mono text-slate-700 tabular-nums mt-0.5">
                Date: {resolvedEsignDate}
              </div>
            </div>
          ) : resolvedImageUrl ? (
            <img
              src={resolvedImageUrl}
              alt={`${name || 'Authorized signatory'} signature`}
              className="max-h-12 max-w-[180px] object-contain mix-blend-multiply"
            />
          ) : signatureStyle === 'uploaded' ? (
            <div className="text-[10px] font-mono text-amber-600 border border-dashed border-amber-300 px-2.5 py-1 rounded">
              Upload signature image
            </div>
          ) : signatureStyle !== 'none' ? (
            <div
              className="text-xl sm:text-2xl italic text-blue-950 tracking-wide"
              style={{ fontFamily: 'Georgia, "Times New Roman", serif' }}
            >
              {signatureText || name || 'Authorized Signatory'}
            </div>
          ) : (
            <div className="h-10" />
          )
        ) : (
          <div className="text-[9.5px] font-mono text-slate-400 border border-dashed border-slate-300 px-2.5 py-1 rounded max-w-[225px] leading-snug">
            {signatureStyle === 'esigned'
              ? `E-Sign (${name || 'Signatory'} · ${resolvedEsignDate}) — awaiting Head Office approval`
              : 'Signature locked until Head Office approval'}
          </div>
        )}
      </div>

      <div className="w-40 border-t border-slate-400/70 pt-1" />
      <div className="font-semibold text-slate-950 leading-snug">
        {name || 'Authorized Signatory'}
      </div>
      <div className="text-xs text-slate-700 leading-snug">
        {designation || 'Director / Authorized Signatory'}
      </div>
      {din && (
        <div className="text-[11px] font-mono text-slate-600 tabular-nums">
          DIN: {din.replace(/^DIN[:\s-]*/i, '')}
        </div>
      )}
    </div>
  );
}

function SealVisual({
  sealApplied,
  sealStyle,
  isApproved,
  uploadedSealUrl,
  compact = false,
}: {
  sealApplied: boolean;
  sealStyle?: 'default' | 'uploaded';
  isApproved: boolean;
  uploadedSealUrl?: string | null;
  compact?: boolean;
}) {
  const sizeClass = compact ? 'w-24 h-24' : 'w-28 h-28';
  if (!sealApplied) {
    return (
      <div className={`${sizeClass} rounded-full border border-dashed border-slate-300 flex items-center justify-center text-center px-2.5`}>
        <span className="text-[9.5px] font-mono text-slate-400">Seal disabled</span>
      </div>
    );
  }
  if (!isApproved) {
    return (
      <div className={`${sizeClass} rounded-full border border-dashed border-slate-300 flex items-center justify-center text-center px-2.5`}>
        <span className="text-[9px] font-mono text-slate-400 leading-tight">
          Seal locked until Head Office approval
        </span>
      </div>
    );
  }
  if (sealStyle === 'uploaded' && uploadedSealUrl) {
    return (
      <img
        src={uploadedSealUrl}
        alt="Uploaded company seal"
        className={`${sizeClass} object-contain mix-blend-multiply -rotate-3 select-none`}
      />
    );
  }
  return (
    <div className="-rotate-6">
      <CompanySealSvg approved={true} compact={compact} />
    </div>
  );
}

interface LetterheadPreviewProps {
  letter: Omit<LetterRecord, 'ownerId' | 'workspaceId' | 'createdAt' | 'updatedAt'>;
  drawnSignatureDataUrl?: string | null;
  uploadedSignatureDataUrl?: string | null;
  jointDrawnSignatureDataUrl?: string | null;
  jointUploadedSignatureDataUrl?: string | null;
  uploadedSealDataUrl?: string | null;
  onTogglePinHeaderFooter?: () => void;
  isLockedApproved?: boolean;
}

export function LetterheadPreview({
  letter,
  drawnSignatureDataUrl,
  uploadedSignatureDataUrl,
  jointDrawnSignatureDataUrl,
  jointUploadedSignatureDataUrl,
  uploadedSealDataUrl,
  onTogglePinHeaderFooter,
  isLockedApproved,
}: LetterheadPreviewProps) {
  const isApproved = letter.hoStatus === 'Approved';
  const isBoardResolution = letter.documentKind === 'Board Resolution';
  const isCustomDoc = letter.documentKind === 'Custom Document';
  const hasJointSign = Boolean(letter.jointSignEnabled);
  const isPinned = letter.pinHeaderFooter !== false;

  const fontClass =
    letter.fontFamily === 'sans'
      ? 'font-sans'
      : letter.fontFamily === 'mono'
      ? 'font-mono'
      : 'font-serif';

  const bodySizeClass =
    letter.fontSize === 'compact'
      ? 'text-[12.5px] leading-[1.6]'
      : letter.fontSize === 'large'
      ? 'text-[14.5px] leading-[1.8]'
      : 'text-[13.5px] leading-[1.72]';

  const bodyAlignClass =
    letter.bodyAlign === 'left'
      ? 'text-left'
      : letter.bodyAlign === 'center'
      ? 'text-center'
      : 'text-justify';

  const showRefDate = letter.showRefDate !== false;
  const showRecipientBlock =
    letter.showRecipientBlock !== undefined
      ? letter.showRecipientBlock
      : !isBoardResolution && !isCustomDoc;
  const showSubjectBlock = letter.showSubjectBlock !== false;

  const headerName = letter.customHeaderName?.trim() || 'SINGO ENGINEERING INDIA PVT LTD.';
  const headerAddressLines = (
    letter.customHeaderAddress?.trim() ||
    'ADDRESS:-H NO-1A, 2ND FLOOR,\nNAMGHAR PATH, KHANAPARA,\nGUWAHATI, 781022'
  )
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const headerContactLines = (
    letter.customHeaderContact?.trim() ||
    'Website-www.singo.co.in,\nEmail:-info@singo.co.in\nContact No-8638279804/+91-3613512102'
  )
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  const footerCin = letter.customFooterCin?.trim() || 'CIN-U45201AS2018PTC018879';
  const footerAddress =
    letter.customFooterAddress?.trim() ||
    'Registered Office-H.No-63, Ahmedpur, Bhawraguri, Gossaigaon, Kokrajhar, Assam, 783336';

  const paragraphs = (letter.body || '')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);

  const HeaderContent = (
    <div className="bg-white">
      <div className="flex items-start justify-between gap-6 pb-3">
        <div className="flex flex-col items-center shrink-0">
          <img
            src={LOGO_URL}
            alt="Singo Engineering India Pvt Ltd logo"
            referrerPolicy="no-referrer"
            className="w-20 h-20 rounded-full object-cover"
          />
          <div className="mt-1 text-center leading-tight">
            <div className="text-[11px] font-bold tracking-wide text-rose-700 font-serif">
              SINGO ENGINEERING
            </div>
            <div className="text-[10px] font-bold tracking-wide text-rose-700 font-serif">
              INDIA PVT.LTD
            </div>
          </div>
        </div>

        <div className="text-left text-[11px] sm:text-xs font-mono leading-[1.45] text-slate-900 max-w-[340px]">
          <div className="font-bold text-xs sm:text-[13px] tracking-tight text-slate-950">
            {headerName}
          </div>
          {headerAddressLines.map((line, idx) => (
            <div key={`addr-${idx}`}>{line}</div>
          ))}
          {headerContactLines.map((line, idx) => (
            <div key={`cnt-${idx}`}>{line}</div>
          ))}
        </div>
      </div>

      {/* Double horizontal hairline matching uploaded PDF */}
      <div className="border-t-2 border-slate-900 pt-[2px]">
        <div className="border-t border-slate-900" />
      </div>
    </div>
  );

  const FooterContent = (
    <div className="bg-white pt-3 border-t border-slate-300 text-center leading-snug">
      <div className="text-xs font-bold tracking-wide text-slate-950">{footerCin}</div>
      <div className="text-[11px] text-slate-800 mt-0.5">{footerAddress}</div>
    </div>
  );

  const BodyContent = (
    <div className={`${fontClass} text-slate-900`}>
      {/* Ref & Date Row */}
      {showRefDate && (
        <div className="flex items-center justify-between gap-4 pt-2.5 pb-6 text-xs sm:text-[13px] text-slate-900">
          <div>
            <span className="font-semibold">Ref.</span>{' '}
            <span>
              {letter.refNo ||
                (isBoardResolution
                  ? 'SEIPL/BR/2026-27/......'
                  : isCustomDoc
                  ? 'SEIPL/DOC/2026-27/......'
                  : 'SEIPL/GHY/2026-27/......')}
            </span>
          </div>
          <div>
            <span className="font-semibold">Date:-</span>{' '}
            <span className="tabular-nums">{formatDisplayDate(letter.letterDate)}</span>
          </div>
        </div>
      )}

      {isBoardResolution ? (
        <>
          <div className="text-center space-y-2 mb-6">
            <div className="text-[13px] sm:text-[14px] font-bold tracking-wide text-slate-950 leading-snug underline underline-offset-4">
              {letter.customTitle?.trim() ||
                'CERTIFIED TRUE COPY OF THE RESOLUTION PASSED AT THE MEETING OF THE BOARD OF DIRECTORS OF SINGO ENGINEERING INDIA PRIVATE LIMITED'}
            </div>
            <div className="text-[12px] font-semibold text-slate-800 leading-relaxed max-w-[650px] mx-auto">
              HELD ON {formatLongMeetingDate(letter.meetingDate || letter.letterDate)}
              {letter.meetingTime ? ` AT ${letter.meetingTime.toUpperCase()}` : ''} AT{' '}
              {(
                letter.meetingVenue ||
                'HEAD OFFICE, H NO-1A, 2ND FLOOR, NAMGHAR PATH, KHANAPARA, GUWAHATI, ASSAM - 781022'
              ).toUpperCase()}
            </div>
            {letter.referenceLine && (
              <div className="text-xs font-semibold text-slate-700 pt-1">
                {letter.referenceLine}
              </div>
            )}
          </div>

          {showSubjectBlock && (
            <div className="mb-5 text-center">
              <div className="inline-block text-[13.5px] font-bold text-slate-950 border-b border-slate-900 pb-0.5">
                {letter.subject || '[Board Resolution Subject / Authorization Title]'}
              </div>
              {letter.recipientOrg && (
                <div className="mt-1.5 text-xs text-slate-700">
                  For submission to: <span className="font-semibold">{letter.recipientOrg}</span>
                  {letter.recipientAddress ? `, ${letter.recipientAddress}` : ''}
                </div>
              )}
            </div>
          )}

          <div className={`space-y-4 ${bodySizeClass} ${bodyAlignClass} text-slate-900`}>
            {letter.salutation && <p>{letter.salutation}</p>}
            {paragraphs.length > 0 ? (
              paragraphs.map((para, idx) => (
                <p key={idx} className="whitespace-pre-line">
                  {renderResolutionParagraph(para)}
                </p>
              ))
            ) : (
              <p className="text-slate-400 italic text-center">
                Load a Board Resolution template or click &quot;Draft with AI&quot; to compose formal RESOLVED THAT clauses.
              </p>
            )}
          </div>

          <div className="mt-8 text-center text-xs font-bold tracking-widest text-slate-900">
            {letter.closing || '// CERTIFIED TRUE COPY //'}
          </div>
        </>
      ) : (
        <>
          {/* Optional Custom Banner Title (for Custom Document or custom Official Letter) */}
          {letter.customTitle?.trim() && (
            <div className="text-center mb-5">
              <div className="inline-block text-[14px] sm:text-[15px] font-bold tracking-wider text-slate-950 uppercase underline underline-offset-4">
                {letter.customTitle.trim()}
              </div>
            </div>
          )}

          {/* Recipient Block */}
          {showRecipientBlock && (
            <div className="space-y-0.5 text-[13px] leading-relaxed text-slate-900 mb-5">
              <div className="font-semibold">To,</div>
              {letter.recipientName && <div className="font-medium">{letter.recipientName}</div>}
              <div className="font-semibold">{letter.recipientOrg || '[Recipient Organization]'}</div>
              {letter.recipientAddress && (
                <div className="whitespace-pre-line text-slate-700">{letter.recipientAddress}</div>
              )}
            </div>
          )}

          {/* Subject & Reference Line */}
          {showSubjectBlock && (letter.subject || letter.referenceLine || !isCustomDoc) && (
            <div className="space-y-1.5 mb-5 text-[13px] text-slate-950">
              <div>
                <span className="font-bold underline">Sub:</span>{' '}
                <span className="font-semibold">{letter.subject || '[Document Subject]'}</span>
              </div>
              {letter.referenceLine && (
                <div className="text-slate-800">
                  <span className="font-bold">Ref:</span> {letter.referenceLine}
                </div>
              )}
            </div>
          )}

          {/* Salutation & Body */}
          <div className={`space-y-3.5 ${bodySizeClass} ${bodyAlignClass} text-slate-900`}>
            {letter.salutation && <p>{letter.salutation}</p>}
            {paragraphs.length > 0 ? (
              paragraphs.map((para, idx) => (
                <p key={idx} className="whitespace-pre-line">
                  {para}
                </p>
              ))
            ) : (
              <p className="text-slate-400 italic">
                Draft your customized letterhead document manually or click &quot;Draft with AI&quot;.
              </p>
            )}
          </div>
        </>
      )}

      {/* Signatory(ies), Digital/Uploaded Signature(s) & Official/Uploaded Seal */}
      <div className="mt-9 text-[13px] break-inside-avoid">
        {!isBoardResolution && letter.closing && (
          <div className="whitespace-pre-line text-slate-800 mb-3">{letter.closing}</div>
        )}

        <div
          className={`font-bold text-slate-950 mb-3 ${
            hasJointSign ? 'text-center' : 'text-left'
          }`}
        >
          {isBoardResolution
            ? `For and on behalf of the Board of Directors of ${headerName}`
            : `For, ${headerName}`}
        </div>

        {hasJointSign ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 items-end gap-4 pt-1">
            <SignatureBlock
              isApproved={isApproved}
              name={letter.signatoryName}
              designation={letter.signatoryDesignation}
              din={letter.signatoryDin}
              signatureStyle={letter.signatureStyle}
              signatureText={letter.signatureText}
              esignedDate={letter.esignedDate}
              letterDate={letter.letterDate}
              drawnUrl={drawnSignatureDataUrl}
              uploadedUrl={uploadedSignatureDataUrl}
              align="left"
            />

            <div className="flex flex-col items-center justify-center py-1">
              <SealVisual
                sealApplied={letter.sealApplied}
                sealStyle={letter.sealStyle}
                isApproved={isApproved}
                uploadedSealUrl={uploadedSealDataUrl}
                compact
              />
            </div>

            <SignatureBlock
              isApproved={isApproved}
              name={letter.jointSignatoryName || 'Joint Authorized Signatory'}
              designation={letter.jointSignatoryDesignation || 'Director / Co-Signatory'}
              din={letter.jointSignatoryDin}
              signatureStyle={letter.jointSignatureStyle}
              signatureText={letter.jointSignatureText}
              esignedDate={letter.jointEsignedDate}
              letterDate={letter.letterDate}
              drawnUrl={jointDrawnSignatureDataUrl}
              uploadedUrl={jointUploadedSignatureDataUrl}
              align="right"
            />
          </div>
        ) : (
          <div className="flex items-end justify-between gap-6">
            <SignatureBlock
              isApproved={isApproved}
              name={letter.signatoryName}
              designation={letter.signatoryDesignation}
              din={letter.signatoryDin}
              signatureStyle={letter.signatureStyle}
              signatureText={letter.signatureText}
              esignedDate={letter.esignedDate}
              letterDate={letter.letterDate}
              drawnUrl={drawnSignatureDataUrl}
              uploadedUrl={uploadedSignatureDataUrl}
              align="left"
            />

            <div className="shrink-0 flex flex-col items-center">
              <SealVisual
                sealApplied={letter.sealApplied}
                sealStyle={letter.sealStyle}
                isApproved={isApproved}
                uploadedSealUrl={uploadedSealDataUrl}
              />
            </div>
          </div>
        )}

        {letter.qrEnabled && (
          <div className="mt-5 pt-3 border-t border-slate-200 flex items-end justify-between gap-4">
            <div className="text-[10px] font-mono text-slate-500 space-y-0.5 leading-snug">
              <div className="font-semibold text-slate-700">
                {isApproved
                  ? `Head Office Approved · Official Document${hasJointSign ? ' · Joint Signatory' : ''}`
                  : 'Pending Head Office Approval'}
              </div>
              <div className="text-[9.5px] text-slate-500">
                Ref: {letter.refNo || 'DRAFT'} · Date: {formatDisplayDate(letter.letterDate) || '—'}
                {letter.projectCode ? ` · Project: ${letter.projectCode}` : ''}
              </div>
              {letter.qrCustomPayload?.trim() && (
                <div className="text-[9.5px] text-slate-600 break-all max-w-[440px]">
                  {letter.qrCustomPayload.trim()}
                </div>
              )}
            </div>

            <LetterQrCode
              approved={isApproved}
              payload={[
                headerName,
                `Ref: ${letter.refNo || 'DRAFT'}`,
                `Date: ${formatDisplayDate(letter.letterDate) || 'N/A'}`,
                `Type: ${letter.documentKind || 'Official Letter'}`,
                `Subject: ${(letter.customTitle || letter.subject || '').slice(0, 90)}`,
                letter.projectCode ? `Project: ${letter.projectCode}` : null,
                `Signatory: ${letter.signatoryName || 'Authorized Signatory'}${
                  letter.signatureStyle === 'esigned'
                    ? ` (E-Signed ${formatDisplayDate(letter.esignedDate || letter.letterDate)})`
                    : ''
                }`,
                hasJointSign && letter.jointSignatoryName
                  ? `Joint Signatory: ${letter.jointSignatoryName}${
                      letter.jointSignatureStyle === 'esigned'
                        ? ` (E-Signed ${formatDisplayDate(letter.jointEsignedDate || letter.letterDate)})`
                        : ''
                    }`
                  : null,
                `Status: ${isApproved ? 'Head Office Approved' : 'Pending Head Office Approval'}`,
                letter.qrCustomPayload?.trim() ? `Verify: ${letter.qrCustomPayload.trim()}` : null,
              ]
                .filter(Boolean)
                .join('\n')}
            />
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="space-y-2.5">
      {/* Live Sheet Utility Strip (No-Print) */}
      <div className="no-print flex flex-wrap items-center justify-between gap-2 max-w-[794px] mx-auto px-1 text-xs text-slate-500 dark:text-slate-400">
        <div className="flex items-center gap-2">
          <span className="font-medium text-slate-700 dark:text-slate-300">
            Live A4 Letterhead Preview
          </span>
          <span aria-hidden="true">·</span>
          <span>{isPinned ? 'Header & Footer pinned on scroll & every printed page' : 'Flowing single-stream layout'}</span>
        </div>
        {onTogglePinHeaderFooter && (
          <button
            type="button"
            disabled={isLockedApproved}
            onClick={onTogglePinHeaderFooter}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border transition-all cursor-pointer disabled:opacity-50 ${
              isPinned
                ? 'border-[var(--accent)] bg-[var(--accent-soft)] dark:bg-[var(--accent-soft-dark)] text-[var(--accent-text)] dark:text-[var(--accent-text-dark)]'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            {isPinned ? <Pin className="w-3.5 h-3.5" /> : <PinOff className="w-3.5 h-3.5" />}
            <span>{isPinned ? 'Header & Footer Pinned' : 'Pin Header & Footer'}</span>
          </button>
        )}
      </div>

      {/* Main A4 Sheet Container */}
      <div
        key={`${letter.documentKind || 'Official Letter'}-${letter.id || 'draft'}`}
        className={`print-letterhead-sheet ${
          isPinned ? 'print-letterhead-pinned max-h-[84vh]' : 'min-h-[1040px]'
        } erp-sheet-enter relative bg-white text-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-sm w-full max-w-[794px] mx-auto flex flex-col overflow-hidden`}
      >
        {/* Draft Watermark until Head Office approves */}
        {!isApproved && (
          <div
            aria-hidden="true"
            className="pointer-events-none select-none absolute inset-0 flex items-center justify-center z-20"
          >
            <div className="-rotate-35 border-4 border-rose-500/25 px-6 py-3 rounded-lg text-center">
              <div className="text-xl sm:text-2xl font-bold tracking-widest text-rose-600/25 uppercase">
                {letter.hoStatus === 'Rejected'
                  ? 'RETURNED FOR REVISION'
                  : 'DRAFT · PENDING HEAD OFFICE APPROVAL'}
              </div>
              <div className="text-xs font-mono text-rose-600/30 mt-1">
                Final sign, seal &amp; official release locked until Head Office approval
              </div>
            </div>
          </div>
        )}

        {isPinned ? (
          <>
            {/* Screen Pinned Header + Print Fixed Repeating Header */}
            <div className="print-pinned-header shrink-0 px-8 sm:px-11 pt-7 sm:pt-9 pb-1 bg-white z-10 shadow-[0_6px_12px_-10px_rgba(15,23,42,0.2)] print:shadow-none">
              {HeaderContent}
            </div>

            {/* Scrollable Body (Screen) / Multi-page Table with Header & Footer Spacers (Print) */}
            <div className="print-pinned-scroll flex-1 overflow-y-auto px-8 sm:px-11 py-2">
              <table className="w-full border-collapse">
                <thead className="hidden print:table-header-group">
                  <tr>
                    <td>
                      <div className="h-[46mm]" aria-hidden="true" />
                    </td>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="align-top pb-6">{BodyContent}</td>
                  </tr>
                </tbody>
                <tfoot className="hidden print:table-footer-group">
                  <tr>
                    <td>
                      <div className="h-[24mm]" aria-hidden="true" />
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Screen Pinned Footer + Print Fixed Repeating Footer */}
            <div className="print-pinned-footer shrink-0 px-8 sm:px-11 pb-6 sm:pb-8 pt-1 bg-white z-10 shadow-[0_-6px_12px_-10px_rgba(15,23,42,0.2)] print:shadow-none">
              {FooterContent}
            </div>
          </>
        ) : (
          <div className="flex-1 flex flex-col justify-between p-8 sm:p-11">
            <div>
              {HeaderContent}
              {BodyContent}
            </div>
            <div className="mt-10">{FooterContent}</div>
          </div>
        )}
      </div>
    </div>
  );
}
