import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({ limit: '2mb' }));

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.post('/api/ai/draft-letter', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'Gemini API key is not configured on the server. Please configure GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const {
      documentKind = 'Official Letter',
      customTitle = '',
      category = 'Official Correspondence',
      meetingDate = '',
      meetingTime = '',
      meetingVenue = '',
      recipientName = '',
      recipientOrg = '',
      recipientAddress = '',
      projectCode = '',
      projectName = '',
      subjectHint = '',
      keyPoints = '',
      tone = 'Formal Government / Corporate',
    } = req.body ?? {};

    const isBoardResolution = documentKind === 'Board Resolution';
    const isCustomDoc = documentKind === 'Custom Document';

    if (!recipientOrg && !subjectHint && !keyPoints && !customTitle) {
      res.status(400).json({ error: 'Provide at least a title, recipient, subject, or key points to draft the document.' });
      return;
    }

    const prompt = isBoardResolution
      ? [
          `Draft a formal Indian Companies Act, 2013 Certified True Copy of a Board Resolution on behalf of Singo Engineering India Private Limited (CIN: U45201AS2018PTC018879; Head Office: H No-1A, 2nd Floor, Namghar Path, Khanapara, Guwahati, Assam 781022; Registered Office: H.No-63, Ahmedpur, Bhawraguri, Gossaigaon, Kokrajhar, Assam 783336).`,
          `Resolution Category: ${String(category).slice(0, 80)}`,
          meetingDate ? `Board Meeting Date: ${String(meetingDate).slice(0, 20)}` : '',
          meetingTime ? `Board Meeting Time: ${String(meetingTime).slice(0, 30)}` : '',
          meetingVenue ? `Board Meeting Venue: ${String(meetingVenue).slice(0, 260)}` : '',
          recipientOrg ? `Submitted To / Concerned Authority: ${String(recipientOrg).slice(0, 200)}` : '',
          projectCode || projectName ? `Project / Tender Context: ${String(projectCode)} ${String(projectName)}`.trim() : '',
          subjectHint ? `Resolution Subject Hint: ${String(subjectHint).slice(0, 240)}` : '',
          keyPoints ? `Key Points / Authorizations Required:\n${String(keyPoints).slice(0, 2000)}` : '',
          `Format the body with authentic Indian corporate secretarial clauses starting with "RESOLVED THAT ..." and subsequent paragraphs starting with "RESOLVED FURTHER THAT ...". Do NOT repeat the company letterhead, CIN, date/ref, or signature block inside the body.`,
        ]
          .filter(Boolean)
          .join('\n')
      : isCustomDoc
      ? [
          `Draft a customized official letterhead document on behalf of Singo Engineering India Pvt Ltd (Head Office: Guwahati, Assam; CIN: U45201AS2018PTC018879).`,
          customTitle ? `Document Banner Title: ${String(customTitle).slice(0, 160)}` : '',
          `Category: ${String(category).slice(0, 80)}`,
          `Tone: ${String(tone).slice(0, 80)}`,
          recipientOrg ? `Recipient / Authority: ${String(recipientOrg).slice(0, 200)}` : '',
          projectCode || projectName ? `Project Context: ${String(projectCode)} ${String(projectName)}`.trim() : '',
          subjectHint ? `Subject Hint: ${String(subjectHint).slice(0, 240)}` : '',
          keyPoints ? `Key Points / Custom Instructions:\n${String(keyPoints).slice(0, 2000)}` : '',
          `Write clear, formal Indian corporate/EPC document text separated by blank lines. Do not include letterhead addresses, dates, or signature blocks in the body.`,
        ]
          .filter(Boolean)
          .join('\n')
      : [
          `Draft an official business letter on behalf of Singo Engineering India Pvt Ltd (Head Office: H No-1A, 2nd Floor, Namghar Path, Khanapara, Guwahati, Assam 781022; Registered Office: Kokrajhar, Assam; CIN: U45201AS2018PTC018879).`,
          `Category: ${String(category).slice(0, 80)}`,
          `Tone: ${String(tone).slice(0, 80)}`,
          recipientName ? `Recipient Name/Designation: ${String(recipientName).slice(0, 160)}` : '',
          recipientOrg ? `Recipient Organization: ${String(recipientOrg).slice(0, 200)}` : '',
          recipientAddress ? `Recipient Address: ${String(recipientAddress).slice(0, 300)}` : '',
          projectCode || projectName ? `Project Context: ${String(projectCode)} ${String(projectName)}`.trim() : '',
          subjectHint ? `Subject Hint: ${String(subjectHint).slice(0, 240)}` : '',
          keyPoints ? `Key Points / Instructions:\n${String(keyPoints).slice(0, 2000)}` : '',
          `Write crisp, authoritative Indian engineering / EPC official prose suitable for PWD, NHAI, PHED/JJM, or corporate clients. Do not include letterhead address lines or date/ref numbers inside the body.`,
        ]
          .filter(Boolean)
          .join('\n');

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: prompt,
      system_instruction: isBoardResolution
        ? 'You are the Company Secretary and Legal Counsel for Singo Engineering India Private Limited, an Indian civil infrastructure and EPC company. Return strict JSON matching the schema. Draft legally accurate Indian Companies Act, 2013 Board Resolutions with clear "RESOLVED THAT" and "RESOLVED FURTHER THAT" paragraphs separated by blank lines, suitable for submission to Banks, GeM/CPPP/PWD/NHAI tender authorities, ROC, and JV partners.'
        : 'You are the Executive Correspondence Officer for Singo Engineering India Pvt Ltd, an Indian civil infrastructure and EPC company. Return strict JSON matching the schema. Keep the body formal, well-structured in clear paragraphs separated by blank lines, accurate to Indian civil/EPC terminology (LoA, RA Bill, e-MB, BG, DLP, SOR/BOQ where relevant), and ready for Head Office review.',
      generation_config: { thinking_level: 'low' },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            subject: { type: 'string', description: 'Concise formal subject or document heading without prefix' },
            referenceLine: { type: 'string', description: 'Optional agenda item / prior LoA / tender reference line, or empty string' },
            salutation: { type: 'string', description: isBoardResolution || isCustomDoc ? 'Optional opening phrase or empty string' : 'Formal Indian official salutation e.g. Respected Sir/Madam,' },
            body: { type: 'string', description: isBoardResolution ? 'Board resolution clauses (RESOLVED THAT / RESOLVED FURTHER THAT) separated by double newlines' : 'Main document paragraphs separated by double newlines, no header or signature block' },
            closing: { type: 'string', description: isBoardResolution ? 'Certified True Copy attestation line e.g. // CERTIFIED TRUE COPY //' : 'Formal closing phrase e.g. Thanking you, Yours faithfully,' },
          },
          required: ['subject', 'referenceLine', 'salutation', 'body', 'closing'],
        },
      },
    });

    const raw = interaction.output_text?.trim();
    if (!raw) {
      res.status(502).json({ error: 'AI model returned an empty response. Please try again.' });
      return;
    }

    const parsed = JSON.parse(raw);
    res.json({
      subject: String(parsed.subject || '').slice(0, 240),
      referenceLine: String(parsed.referenceLine || '').slice(0, 240),
      salutation: String(parsed.salutation ?? (isBoardResolution || isCustomDoc ? '' : 'Respected Sir/Madam,')).slice(0, 80),
      body: String(parsed.body || '').slice(0, 7500),
      closing: String(
        parsed.closing || (isBoardResolution ? '// CERTIFIED TRUE COPY //' : 'Thanking you,\nYours faithfully,')
      ).slice(0, 120),
    });
  } catch (err) {
    console.error('AI letter draft failed:', err);
    const message = err instanceof Error ? err.message : 'Unable to generate letter draft.';
    res.status(500).json({ error: message });
  }
});

async function start() {
  const port = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';
  const httpServer = http.createServer(app);

  if (isProd) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: false,
        ws: {
          server: httpServer,
        },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`Singo Engineering ERP server listening on http://0.0.0.0:${port}`);
  });
}

start();
