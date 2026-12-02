import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import {
  addImportHistory,
  getAllFigures,
  getAllQuestions,
  getPreviousPapers,
  getSettings,
  saveSettings,
  updateQuestionsBatch,
  upsertFigures,
  upsertPreviousPaper,
  upsertQuestions,
} from '@/src/services/db';
import type {
  FigureAsset,
  ImportSummary,
  PreviousPaperMeta,
  Question,
  QuestionBankManifest,
  QuestionOption,
  SubjectCode,
} from '@/src/types/cbt';
import { SUBJECT_CODES } from '@/src/types/cbt';

const GUJARATI_REGEX = /[\u0A80-\u0AFF]/;
const IMAGE_EXT_REGEX = /\.(png|jpe?g|webp|gif|svg)$/i;

export interface ImportOptions {
  defaultSubject: SubjectCode;
  overwriteDuplicates?: boolean;
  paperId?: string;
  paperTitle?: string;
  paperYear?: string;
  paperShift?: string;
  recordHistory?: boolean;
}

export function detectSubjectFromFilename(filename: string): SubjectCode | null {
  const upper = filename.toUpperCase();
  if (/(^|[_\-\s])TT([_\-\s.]|$)|TRADE[\s_]?THEORY/.test(upper)) return 'TT';
  if (/(^|[_\-\s])ES([_\-\s.]|$)|EMPLOYABILITY/.test(upper)) return 'ES';
  if (/(^|[_\-\s])WCS([_\-\s.]|$)|WORKSHOP/.test(upper)) return 'WCS';
  if (/(^|[_\-\s])ED([_\-\s.]|$)|DRAWING/.test(upper)) return 'ED';
  return null;
}

/**
 * RFC-4180 compliant CSV parser that preserves exact whitespace, newlines,
 * Gujarati UTF-8 characters, spelling, and punctuation inside cells.
 */
export function parseCSVRows(text: string): string[][] {
  const clean = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field);
        field = '';
      } else if (ch === '\r' && next === '\n') {
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows;
}

function normSplitToken(t: string): string {
  return t.replace(/['",.:;()]/g, '').toLowerCase();
}

function splitBilingualLinesVerbatim(
  raw: string,
  kind: 'question' | 'option' = 'question'
): { en: string; gu: string } {
  if (!raw) return { en: '', gu: '' };

  if (!GUJARATI_REGEX.test(raw)) {
    if (kind === 'option') {
      if (raw.includes('\n')) {
        const lines = raw.split(/\r?\n/);
        if (lines.length === 2 && lines[0] === lines[1]) {
          return { en: lines[0], gu: lines[1] };
        }
      }
      const trimmed = raw.trim();
      const len = trimmed.length;
      if (len >= 2 && len % 2 === 1 && trimmed[Math.floor(len / 2)] === ' ') {
        const half = Math.floor(len / 2);
        const left = trimmed.slice(0, half);
        const right = trimmed.slice(half + 1);
        if (left === right) {
          return { en: left, gu: right };
        }
      }
      return { en: raw, gu: raw };
    }
    return { en: raw, gu: '' };
  }

  if (raw.includes('\n')) {
    const lines = raw.split(/\r?\n/);
    const enLines: string[] = [];
    const guLines: string[] = [];

    for (const line of lines) {
      if (GUJARATI_REGEX.test(line)) {
        guLines.push(line);
      } else if (line.length > 0) {
        enLines.push(line);
      }
    }

    return {
      en: enLines.join('\n'),
      gu: guLines.join('\n'),
    };
  }

  // Single-line bilingual Blooket cell (English followed by Gujarati on one line)
  if (kind === 'question') {
    const guIdx = raw.search(GUJARATI_REGEX);
    const prefix = raw.slice(0, guIdx);
    const qMark = prefix.lastIndexOf('?');
    const period = prefix.lastIndexOf('. ');
    const splitAt = Math.max(qMark, period);
    if (splitAt > 0) {
      const end = splitAt + 1;
      return {
        en: raw.slice(0, end).trimEnd(),
        gu: raw.slice(end).trimStart(),
      };
    }
    return {
      en: prefix.trimEnd(),
      gu: raw.slice(guIdx).trimStart(),
    };
  }

  let guStart = raw.search(GUJARATI_REGEX);
  while (guStart > 0 && !/\s/.test(raw[guStart - 1])) {
    guStart--;
  }

  const prefix = raw.slice(0, guStart).trimEnd();
  const suffix = raw.slice(guStart);
  if (!prefix) {
    return { en: '', gu: suffix };
  }

  const tokens: { text: string; start: number }[] = [];
  const tokenRe = /\S+/g;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(prefix)) !== null) {
    tokens.push({ text: match[0], start: match.index });
  }

  let splitCharIdx = prefix.length;

  if (tokens.length >= 4) {
    const n = tokens.length;
    const t2a = normSplitToken(tokens[n - 2].text);
    const t2b = normSplitToken(tokens[n - 1].text);
    for (let j = 0; j < n - 3; j++) {
      if (
        normSplitToken(tokens[j].text) === t2a &&
        normSplitToken(tokens[j + 1].text) === t2b
      ) {
        splitCharIdx = tokens[n - 2].start;
        break;
      }
    }
  }

  if (splitCharIdx === prefix.length && tokens.length >= 2) {
    const last = tokens[tokens.length - 1];
    const lastNorm = normSplitToken(last.text);
    const earlierIdx = tokens.slice(0, -1).findIndex((t) => normSplitToken(t.text) === lastNorm);
    if (earlierIdx !== -1) {
      const hasUpperDigitOrSymbol = /[0-9A-Z+\-/'%°]/.test(last.text);
      const isCommaSeparatedEarlier =
        /[,;]$/.test(tokens[earlierIdx].text) && earlierIdx < tokens.length - 2;
      if (
        hasUpperDigitOrSymbol ||
        (isCommaSeparatedEarlier && normSplitToken(tokens[earlierIdx].text) !== 'joint')
      ) {
        splitCharIdx = last.start;
      }
    }
  }

  if (splitCharIdx < prefix.length) {
    const en = prefix.slice(0, splitCharIdx).trimEnd();
    const movedAscii = prefix.slice(splitCharIdx).trim();
    return { en, gu: `${movedAscii} ${suffix}`.trim() };
  }

  return { en: prefix, gu: suffix };
}

function isMissingQuestionPlaceholder(text: string): boolean {
  const check = text.trim().toLowerCase();
  return (
    /^\[?\s*missing\s*question\b/.test(check) ||
    check === 'missing' ||
    check === '[missing]' ||
    check === 'question missing' ||
    check === 'deleted question'
  );
}

function parseCorrectAnswerIndex(raw: unknown): 0 | 1 | 2 | 3 | null {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim().toUpperCase();
  if (!s) return null;

  const compact = s.replace(/\s+/g, '');
  if (compact === 'ANSWER1' || compact === 'OPTION1' || compact === 'OPTA') return 0;
  if (compact === 'ANSWER2' || compact === 'OPTION2' || compact === 'OPTB') return 1;
  if (compact === 'ANSWER3' || compact === 'OPTION3' || compact === 'OPTC') return 2;
  if (compact === 'ANSWER4' || compact === 'OPTION4' || compact === 'OPTD') return 3;

  const firstToken = s.split(/[,;/\s]+/)[0];
  if (firstToken === '1' || firstToken === 'A') return 0;
  if (firstToken === '2' || firstToken === 'B') return 1;
  if (firstToken === '3' || firstToken === 'C') return 2;
  if (firstToken === '4' || firstToken === 'D') return 3;

  const num = Number(firstToken);
  if (num >= 1 && num <= 4) return (num - 1) as 0 | 1 | 2 | 3;
  return null;
}

function normalizeSubjectCode(raw: unknown, fallback: SubjectCode): SubjectCode {
  if (!raw) return fallback;
  const s = String(raw).trim().toUpperCase();
  if (s === 'TT' || s.includes('TRADE')) return 'TT';
  if (s === 'ES' || s.includes('EMPLOY')) return 'ES';
  if (s === 'WCS' || s.includes('WORKSHOP') || s.includes('CALC')) return 'WCS';
  if (s === 'ED' || s.includes('DRAW')) return 'ED';
  return fallback;
}

interface ColumnMap {
  qid: number;
  subject: number;
  questionText: number;
  questionEn: number;
  questionGu: number;
  opt1: number;
  opt2: number;
  opt3: number;
  opt4: number;
  opt1En: number;
  opt2En: number;
  opt3En: number;
  opt4En: number;
  opt1Gu: number;
  opt2Gu: number;
  opt3Gu: number;
  opt4Gu: number;
  correct: number;
  questionImage: number;
  opt1Image: number;
  opt2Image: number;
  opt3Image: number;
  opt4Image: number;
  paperId: number;
  paperTitle: number;
}

function detectHeaderAndMap(rows: unknown[][]): { headerRowIndex: number; map: ColumnMap } | null {
  const norm = (v: unknown) =>
    String(v ?? '')
      .trim()
      .toLowerCase()
      .replace(/[\r\n]+/g, ' ')
      .replace(/\s+/g, ' ');

  for (let r = 0; r < Math.min(8, rows.length); r++) {
    const row = rows[r];
    if (!Array.isArray(row)) continue;
    const headers = row.map(norm);

    const findCol = (patterns: RegExp[]): number =>
      headers.findIndex((h) => patterns.some((p) => p.test(h)));

    const questionText = findCol([
      /^question text$/,
      /^question$/,
      /^question_text$/,
      /^q_text$/,
    ]);
    const questionEn = findCol([/^question[_\s]?(en|english)$/, /^q[_\s]?en$/]);
    const questionGu = findCol([/^question[_\s]?(gu|gujarati)$/, /^q[_\s]?gu$/]);
    const opt1 = findCol([/^answer 1$/, /^option ?1$/, /^option ?a$/, /^opt ?1$/, /^a$/]);
    const opt1En = findCol([/^(answer|option|opt)[_\s]?(1|a)[_\s]?(en|english)$/]);

    if (questionText !== -1 || questionEn !== -1 || questionGu !== -1 || opt1 !== -1 || opt1En !== -1) {
      // Prefer explicit QID / Question ID over generic Question # / Sr. No.
      const explicitQid = findCol([
        /^original[_\s]?qid$/,
        /^qid$/,
        /^q_?id$/,
        /^question[_\s]?id$/,
      ]);
      const fallbackQid = findCol([/^question #$/, /^sr\.?\s?no\.?$/, /^no\.?$/, /^id$/]);

      const map: ColumnMap = {
        qid: explicitQid !== -1 ? explicitQid : fallbackQid,
        subject: findCol([/^subject$/, /^subject[_\s]?code$/, /^module$/]),
        questionText,
        questionEn,
        questionGu,
        opt1,
        opt2: findCol([/^answer 2$/, /^option ?2$/, /^option ?b$/, /^opt ?2$/, /^b$/]),
        opt3: findCol([/^answer 3$/, /^option ?3$/, /^option ?c$/, /^opt ?3$/, /^c$/]),
        opt4: findCol([/^answer 4$/, /^option ?4$/, /^option ?d$/, /^opt ?4$/, /^d$/]),
        opt1En,
        opt2En: findCol([/^(answer|option|opt)[_\s]?(2|b)[_\s]?(en|english)$/]),
        opt3En: findCol([/^(answer|option|opt)[_\s]?(3|c)[_\s]?(en|english)$/]),
        opt4En: findCol([/^(answer|option|opt)[_\s]?(4|d)[_\s]?(en|english)$/]),
        opt1Gu: findCol([/^(answer|option|opt)[_\s]?(1|a)[_\s]?(gu|gujarati)$/]),
        opt2Gu: findCol([/^(answer|option|opt)[_\s]?(2|b)[_\s]?(gu|gujarati)$/]),
        opt3Gu: findCol([/^(answer|option|opt)[_\s]?(3|c)[_\s]?(gu|gujarati)$/]),
        opt4Gu: findCol([/^(answer|option|opt)[_\s]?(4|d)[_\s]?(gu|gujarati)$/]),
        correct: findCol([/^correct answer\(s\)$/, /^correct[_\s]?answer(s)?$/, /^correct$/, /^answer[_\s]?key$/, /^ans$/, /^key$/]),
        questionImage: findCol([
          /^image$/,
          /^img$/,
          /^figure$/,
          /^fig$/,
          /^question[_\s]?(image|figure|img)$/,
          /^q[_\s]?(image|figure|img|fig)$/,
          /^figure[_\s]?(id|name|file)$/,
        ]),
        opt1Image: findCol([
          /^(answer|option|opt)[_\s]?(1|a)[_\s]?(image|img|figure|fig)$/,
          /^(image|img|fig)[_\s]?(1|a)$/,
        ]),
        opt2Image: findCol([
          /^(answer|option|opt)[_\s]?(2|b)[_\s]?(image|img|figure|fig)$/,
          /^(image|img|fig)[_\s]?(2|b)$/,
        ]),
        opt3Image: findCol([
          /^(answer|option|opt)[_\s]?(3|c)[_\s]?(image|img|figure|fig)$/,
          /^(image|img|fig)[_\s]?(3|c)$/,
        ]),
        opt4Image: findCol([
          /^(answer|option|opt)[_\s]?(4|d)[_\s]?(image|img|figure|fig)$/,
          /^(image|img|fig)[_\s]?(4|d)$/,
        ]),
        paperId: findCol([/^paper[_\s]?id$/, /^set$/, /^paper$/]),
        paperTitle: findCol([/^paper[_\s]?title$/, /^exam[_\s]?name$/]),
      };
      return { headerRowIndex: r, map };
    }
  }
  return null;
}

function parseSpreadsheetRows(
  rows: unknown[][],
  fileName: string,
  options: ImportOptions
): {
  questions: Question[];
  missing: number;
  rejected: number;
  errors: string[];
} {
  const detected = detectHeaderAndMap(rows);
  if (!detected) {
    return {
      questions: [],
      missing: 0,
      rejected: rows.length,
      errors: [`Could not detect Blooket or question headers in "${fileName}".`],
    };
  }

  const { headerRowIndex, map } = detected;
  const questions: Question[] = [];
  let missing = 0;
  let rejected = 0;
  const errors: string[] = [];
  const now = Date.now();

  for (let r = headerRowIndex + 1; r < rows.length; r++) {
    const row = rows[r];
    if (!Array.isArray(row)) continue;

    const getCell = (colIdx: number): string => {
      if (colIdx < 0 || colIdx >= row.length) return '';
      const v = row[colIdx];
      return v === null || v === undefined ? '' : String(v);
    };

    const hasAnyContent = row.some((cell) => String(cell ?? '').trim().length > 0);
    if (!hasAnyContent) continue;

    const rawQText = getCell(map.questionText);
    const rawQEn = getCell(map.questionEn);
    const rawQGu = getCell(map.questionGu);
    const qImg = getCell(map.questionImage).trim();

    if (
      rawQText.includes('(Max 95 characters)') ||
      getCell(map.qid).trim().toLowerCase() === 'required'
    ) {
      continue;
    }

    if (
      isMissingQuestionPlaceholder(rawQText) ||
      isMissingQuestionPlaceholder(rawQEn) ||
      isMissingQuestionPlaceholder(rawQGu)
    ) {
      missing++;
      continue;
    }

    let questionEn = rawQEn;
    let questionGu = rawQGu;
    if (!questionEn && !questionGu && rawQText) {
      const split = splitBilingualLinesVerbatim(rawQText, 'question');
      questionEn = split.en;
      questionGu = split.gu;
    }

    if (!questionEn && !questionGu && !qImg) {
      missing++;
      continue;
    }

    const buildOpt = (
      combinedIdx: number,
      enIdx: number,
      guIdx: number,
      imgIdx: number
    ): QuestionOption => {
      const rawCombined = getCell(combinedIdx);
      let textEn = getCell(enIdx);
      let textGu = getCell(guIdx);
      if (!textEn && !textGu && rawCombined) {
        const split = splitBilingualLinesVerbatim(rawCombined, 'option');
        textEn = split.en;
        textGu = split.gu;
      }
      const img = getCell(imgIdx).trim();
      return {
        textEn,
        textGu,
        ...(img ? { imageKey: img } : {}),
      };
    };

    const opt1 = buildOpt(map.opt1, map.opt1En, map.opt1Gu, map.opt1Image);
    const opt2 = buildOpt(map.opt2, map.opt2En, map.opt2Gu, map.opt2Image);
    const opt3 = buildOpt(map.opt3, map.opt3En, map.opt3Gu, map.opt3Image);
    const opt4 = buildOpt(map.opt4, map.opt4En, map.opt4Gu, map.opt4Image);

    const nonEmptyOpts = [opt1, opt2, opt3, opt4].filter(
      (o) => o.textEn.length > 0 || o.textGu.length > 0 || Boolean(o.imageKey)
    );
    if (nonEmptyOpts.length < 2) {
      rejected++;
      if (errors.length < 15) {
        errors.push(`Row ${r + 1}: Fewer than 2 answer options.`);
      }
      continue;
    }

    const correctIdx = parseCorrectAnswerIndex(getCell(map.correct));
    if (correctIdx === null) {
      rejected++;
      if (errors.length < 15) {
        errors.push(`Row ${r + 1}: Invalid or missing correct answer key.`);
      }
      continue;
    }

    const rawQid = getCell(map.qid).trim();
    const qid = rawQid || String(r - headerRowIndex);
    const subject = normalizeSubjectCode(getCell(map.subject), options.defaultSubject);
    const paperId = getCell(map.paperId).trim() || options.paperId;
    const paperTitle = getCell(map.paperTitle).trim() || options.paperTitle;

    questions.push({
      uid: `${subject}::${qid}`,
      subject,
      qid,
      questionEn,
      questionGu,
      options: [opt1, opt2, opt3, opt4],
      correctOptionIndex: correctIdx,
      ...(qImg ? { questionImageKey: qImg } : {}),
      ...(paperId ? { paperId } : {}),
      ...(paperTitle ? { paperTitle } : {}),
      sourceFile: fileName,
      importedAt: now,
    });
  }

  return { questions, missing, rejected, errors };
}

function normalizeIncomingQuestion(
  raw: Record<string, unknown>,
  index: number,
  fileName: string,
  options: ImportOptions
): { question?: Question; status: 'ok' | 'missing' | 'rejected'; error?: string } {
  const qEn =
    typeof raw.questionEn === 'string'
      ? raw.questionEn
      : typeof raw.question_en === 'string'
      ? raw.question_en
      : typeof raw.question === 'string'
      ? raw.question
      : '';
  const qGu =
    typeof raw.questionGu === 'string'
      ? raw.questionGu
      : typeof raw.question_gu === 'string'
      ? raw.question_gu
      : '';
  const qImg =
    typeof raw.questionImageKey === 'string'
      ? raw.questionImageKey
      : typeof raw.questionImage === 'string'
      ? raw.questionImage
      : typeof raw.figure === 'string'
      ? raw.figure
      : undefined;

  if (
    raw.missing === true ||
    raw.isMissingPlaceholder === true ||
    isMissingQuestionPlaceholder(qEn) ||
    isMissingQuestionPlaceholder(qGu)
  ) {
    return { status: 'missing' };
  }

  let finalEn = qEn;
  let finalGu = qGu;
  if (!finalGu && finalEn && GUJARATI_REGEX.test(finalEn)) {
    const split = splitBilingualLinesVerbatim(finalEn, 'question');
    finalEn = split.en;
    finalGu = split.gu;
  }

  if (!finalEn && !finalGu && !qImg) {
    return { status: 'missing' };
  }

  const rawOpts = Array.isArray(raw.options) ? raw.options : [];
  const normOpt = (entry: unknown): QuestionOption => {
    if (typeof entry === 'string') {
      const split = splitBilingualLinesVerbatim(entry, 'option');
      return { textEn: split.en, textGu: split.gu };
    }
    if (entry && typeof entry === 'object') {
      const obj = entry as Record<string, unknown>;
      const tEn =
        typeof obj.textEn === 'string'
          ? obj.textEn
          : typeof obj.en === 'string'
          ? obj.en
          : typeof obj.text === 'string'
          ? obj.text
          : '';
      const tGu =
        typeof obj.textGu === 'string'
          ? obj.textGu
          : typeof obj.gu === 'string'
          ? obj.gu
          : '';
      const img =
        typeof obj.imageKey === 'string'
          ? obj.imageKey
          : typeof obj.image === 'string'
          ? obj.image
          : undefined;
      return {
        textEn: tEn,
        textGu: tGu,
        ...(img ? { imageKey: img } : {}),
      };
    }
    return { textEn: '', textGu: '' };
  };

  const opts: [QuestionOption, QuestionOption, QuestionOption, QuestionOption] = [
    normOpt(rawOpts[0]),
    normOpt(rawOpts[1]),
    normOpt(rawOpts[2]),
    normOpt(rawOpts[3]),
  ];

  let correctIdx: 0 | 1 | 2 | 3 | null = null;
  if (
    typeof raw.correctOptionIndex === 'number' &&
    raw.correctOptionIndex >= 0 &&
    raw.correctOptionIndex <= 3
  ) {
    correctIdx = raw.correctOptionIndex as 0 | 1 | 2 | 3;
  } else {
    correctIdx = parseCorrectAnswerIndex(
      raw.correctAnswer ?? raw.correct ?? raw.answerKey
    );
  }

  if (correctIdx === null) {
    return {
      status: 'rejected',
      error: `Item ${index + 1}: Missing valid correct answer key.`,
    };
  }

  const subject = normalizeSubjectCode(raw.subject, options.defaultSubject);
  const qid =
    raw.qid !== undefined && raw.qid !== null && String(raw.qid).trim() !== ''
      ? String(raw.qid).trim()
      : raw.id !== undefined
      ? String(raw.id).trim()
      : String(index + 1);

  const paperId =
    (typeof raw.paperId === 'string' ? raw.paperId : options.paperId) || undefined;
  const paperTitle =
    (typeof raw.paperTitle === 'string' ? raw.paperTitle : options.paperTitle) || undefined;

  return {
    status: 'ok',
    question: {
      uid: `${subject}::${qid}`,
      subject,
      qid,
      questionEn: finalEn,
      questionGu: finalGu,
      options: opts,
      correctOptionIndex: correctIdx,
      ...(qImg ? { questionImageKey: qImg } : {}),
      ...(paperId ? { paperId } : {}),
      ...(paperTitle ? { paperTitle } : {}),
      sourceFile: fileName,
      importedAt: Date.now(),
    },
  };
}

function getMimeFromFilename(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  return 'image/png';
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

/**
 * Matches stored figures against existing questions & option images in IndexedDB
 * by exact filename, normalized stem, or QID pattern (e.g. Q12.png, TT_12.png, 12_opt1.png).
 */
export async function linkFiguresToExistingQuestions(
  figures: FigureAsset[],
  hintSubject?: SubjectCode
): Promise<number> {
  if (figures.length === 0) return 0;
  const questions = await getAllQuestions();
  if (questions.length === 0) return 0;

  const figByExact = new Map<string, FigureAsset>();
  const figByStem = new Map<string, FigureAsset>();

  for (const fig of figures) {
    figByExact.set(fig.key.toLowerCase(), fig);
    figByExact.set(fig.filename.toLowerCase(), fig);
    const stem = fig.filename.replace(/\.[^.]+$/, '').toLowerCase();
    figByStem.set(stem, fig);
  }

  const modified: Question[] = [];
  let linkedCount = 0;

  for (const q of questions) {
    let changed = false;
    const copy: Question = {
      ...q,
      options: [...q.options] as Question['options'],
    };

    if (copy.questionImageKey) {
      const k = copy.questionImageKey.toLowerCase();
      const base = k.split('/').pop() || k;
      const match =
        figByExact.get(k) ||
        figByExact.get(base) ||
        figByStem.get(base.replace(/\.[^.]+$/, ''));
      if (match && copy.questionImageKey !== match.key) {
        copy.questionImageKey = match.key;
        changed = true;
        linkedCount++;
      }
    } else if (!hintSubject || q.subject === hintSubject) {
      const qidLower = q.qid.toLowerCase();
      const subjLower = q.subject.toLowerCase();
      const candidates = [
        `${subjLower}_${qidLower}`,
        `${subjLower}-${qidLower}`,
        `${subjLower}_q${qidLower}`,
        `${subjLower}-q${qidLower}`,
        `q${qidLower}`,
        `q_${qidLower}`,
        `q-${qidLower}`,
        `fig_${qidLower}`,
        `fig-${qidLower}`,
        qidLower,
      ];
      for (const c of candidates) {
        const match = figByStem.get(c);
        if (match) {
          copy.questionImageKey = match.key;
          changed = true;
          linkedCount++;
          break;
        }
      }
    }

    for (let i = 0; i < 4; i++) {
      const opt = copy.options[i];
      if (opt.imageKey) {
        const k = opt.imageKey.toLowerCase();
        const base = k.split('/').pop() || k;
        const match =
          figByExact.get(k) ||
          figByExact.get(base) ||
          figByStem.get(base.replace(/\.[^.]+$/, ''));
        if (match && opt.imageKey !== match.key) {
          copy.options[i] = { ...opt, imageKey: match.key };
          changed = true;
          linkedCount++;
        }
      } else if (!hintSubject || q.subject === hintSubject) {
        const qidLower = q.qid.toLowerCase();
        const subjLower = q.subject.toLowerCase();
        const optLabels = [
          `opt${i + 1}`,
          `option${i + 1}`,
          `${i + 1}`,
          String.fromCharCode(97 + i),
        ];
        let matchedOpt = false;
        for (const lbl of optLabels) {
          const candidates = [
            `${subjLower}_${qidLower}_${lbl}`,
            `${subjLower}-${qidLower}-${lbl}`,
            `q${qidLower}_${lbl}`,
            `q${qidLower}-${lbl}`,
            `fig_${qidLower}_${lbl}`,
            `${qidLower}_${lbl}`,
            `${qidLower}-${lbl}`,
          ];
          for (const c of candidates) {
            const match = figByStem.get(c);
            if (match) {
              copy.options[i] = { ...opt, imageKey: match.key };
              changed = true;
              linkedCount++;
              matchedOpt = true;
              break;
            }
          }
          if (matchedOpt) break;
        }
      }
    }

    if (changed) {
      modified.push(copy);
    }
  }

  if (modified.length > 0) {
    await updateQuestionsBatch(modified);
  }
  return linkedCount;
}

export async function importQuestionBankBuffer(
  fileName: string,
  buffer: ArrayBuffer,
  options: ImportOptions
): Promise<ImportSummary> {
  const lowerName = fileName.toLowerCase();
  const summary: ImportSummary = {
    fileName,
    imported: 0,
    updated: 0,
    duplicate: 0,
    missing: 0,
    rejected: 0,
    figuresImported: 0,
    figuresLinked: 0,
    errors: [],
    timestamp: Date.now(),
  };

  try {
    let parsedQuestions: Question[] = [];
    const parsedFigures: FigureAsset[] = [];
    const parsedPapers: PreviousPaperMeta[] = [];
    let manifestVersion: string | null = null;

    if (lowerName.endsWith('.csv')) {
      const text = new TextDecoder('utf-8').decode(buffer);
      const rows = parseCSVRows(text);
      const res = parseSpreadsheetRows(rows, fileName, options);
      parsedQuestions = res.questions;
      summary.missing += res.missing;
      summary.rejected += res.rejected;
      summary.errors.push(...res.errors);
    } else if (lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls')) {
      const wb = XLSX.read(buffer, { type: 'array' });
      for (const sheetName of wb.SheetNames) {
        const sheet = wb.Sheets[sheetName];
        const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
        if (rows.length === 0) continue;
        const sheetSubject = detectSubjectFromFilename(sheetName) || options.defaultSubject;
        const res = parseSpreadsheetRows(rows, `${fileName} (${sheetName})`, {
          ...options,
          defaultSubject: sheetSubject,
        });
        parsedQuestions.push(...res.questions);
        summary.missing += res.missing;
        summary.rejected += res.rejected;
        summary.errors.push(...res.errors);
      }
    } else if (lowerName.endsWith('.json')) {
      const text = new TextDecoder('utf-8').decode(buffer);
      const data = JSON.parse(text);
      const res = parseJsonBankData(data, fileName, options);
      parsedQuestions.push(...res.questions);
      parsedFigures.push(...res.figures);
      parsedPapers.push(...res.papers);
      manifestVersion = res.manifestVersion;
      summary.missing += res.missing;
      summary.rejected += res.rejected;
      summary.errors.push(...res.errors);
    } else if (lowerName.endsWith('.zip')) {
      const zip = await JSZip.loadAsync(buffer);
      const entries = Object.values(zip.files).filter((f) => !f.dir);

      for (const entry of entries) {
        const entryName = entry.name;
        const baseName = entryName.split('/').pop() || entryName;
        if (baseName.startsWith('.') || entryName.includes('__MACOSX')) continue;

        const entryLower = baseName.toLowerCase();
        if (IMAGE_EXT_REGEX.test(entryLower)) {
          const imgBuf = await entry.async('arraybuffer');
          const mimeType = getMimeFromFilename(baseName);
          const dataUrl = `data:${mimeType};base64,${arrayBufferToBase64(imgBuf)}`;
          parsedFigures.push({
            key: baseName,
            subject: detectSubjectFromFilename(entryName) || options.defaultSubject,
            filename: baseName,
            mimeType,
            dataUrl,
            updatedAt: Date.now(),
          });
        } else if (entryLower === 'manifest.json') {
          const txt = await entry.async('string');
          try {
            const man = JSON.parse(txt) as Partial<QuestionBankManifest>;
            if (man.version) manifestVersion = man.version;
          } catch {
            // ignore bad manifest
          }
        } else if (entryLower === 'previouspapers.json') {
          const txt = await entry.async('string');
          try {
            const arr = JSON.parse(txt) as PreviousPaperMeta[];
            if (Array.isArray(arr)) parsedPapers.push(...arr);
          } catch {
            // ignore
          }
        } else if (entryLower.endsWith('.json')) {
          const txt = await entry.async('string');
          try {
            const json = JSON.parse(txt);
            const subjHint = detectSubjectFromFilename(entryName) || options.defaultSubject;
            const res = parseJsonBankData(json, baseName, {
              ...options,
              defaultSubject: subjHint,
            });
            parsedQuestions.push(...res.questions);
            parsedFigures.push(...res.figures);
            parsedPapers.push(...res.papers);
            if (res.manifestVersion) manifestVersion = res.manifestVersion;
            summary.missing += res.missing;
            summary.rejected += res.rejected;
            summary.errors.push(...res.errors);
          } catch (err) {
            summary.errors.push(`Invalid JSON in ${baseName}: ${String(err)}`);
          }
        } else if (entryLower.endsWith('.csv')) {
          const txt = await entry.async('string');
          const rows = parseCSVRows(txt);
          const subjHint = detectSubjectFromFilename(entryName) || options.defaultSubject;
          const res = parseSpreadsheetRows(rows, baseName, {
            ...options,
            defaultSubject: subjHint,
          });
          parsedQuestions.push(...res.questions);
          summary.missing += res.missing;
          summary.rejected += res.rejected;
          summary.errors.push(...res.errors);
        } else if (entryLower.endsWith('.xlsx') || entryLower.endsWith('.xls')) {
          const xBuf = await entry.async('arraybuffer');
          const wb = XLSX.read(xBuf, { type: 'array' });
          const subjHint = detectSubjectFromFilename(entryName) || options.defaultSubject;
          for (const sheetName of wb.SheetNames) {
            const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheetName], {
              header: 1,
              defval: '',
            });
            const res = parseSpreadsheetRows(rows, `${baseName} (${sheetName})`, {
              ...options,
              defaultSubject: detectSubjectFromFilename(sheetName) || subjHint,
            });
            parsedQuestions.push(...res.questions);
            summary.missing += res.missing;
            summary.rejected += res.rejected;
            summary.errors.push(...res.errors);
          }
        }
      }
    } else {
      summary.errors.push('Unsupported file type. Use .csv, .xlsx, .json, or .zip.');
      return summary;
    }

    if (parsedFigures.length > 0) {
      summary.figuresImported = await upsertFigures(parsedFigures);
    }

    if (parsedQuestions.length > 0) {
      const upsertRes = await upsertQuestions(
        parsedQuestions,
        Boolean(options.overwriteDuplicates)
      );
      summary.imported = upsertRes.imported;
      summary.updated = upsertRes.updated;
      summary.duplicate = upsertRes.duplicate;
    }

    const allFigs =
      parsedFigures.length > 0 || parsedQuestions.length > 0 ? await getAllFigures() : [];
    if (allFigs.length > 0) {
      summary.figuresLinked = await linkFiguresToExistingQuestions(
        allFigs,
        parsedQuestions.length === 0 ? options.defaultSubject : undefined
      );
    }

    if (options.paperId && options.paperTitle && parsedQuestions.length > 0) {
      const subjects = Array.from(new Set(parsedQuestions.map((q) => q.subject)));
      await upsertPreviousPaper({
        id: options.paperId,
        title: options.paperTitle,
        year: options.paperYear,
        shift: options.paperShift,
        subjects,
        questionCount: parsedQuestions.length,
        importedAt: Date.now(),
      });
    }
    for (const p of parsedPapers) {
      await upsertPreviousPaper(p);
    }

    if (manifestVersion) {
      const settings = await getSettings();
      await saveSettings({ ...settings, bankVersion: manifestVersion });
    } else if (summary.imported > 0 || summary.figuresImported > 0) {
      const settings = await getSettings();
      if (settings.bankVersion === '1.0.0-empty') {
        await saveSettings({
          ...settings,
          bankVersion: `local-${new Date().toISOString().slice(0, 10)}`,
        });
      }
    }
  } catch (err) {
    summary.errors.push(err instanceof Error ? err.message : String(err));
  }

  if (options.recordHistory !== false) {
    await addImportHistory(summary);
  }
  return summary;
}

export async function importQuestionBankFile(
  file: File,
  options: ImportOptions
): Promise<ImportSummary> {
  const buffer = await file.arrayBuffer();
  return importQuestionBankBuffer(file.name, buffer, options);
}

function parseJsonBankData(
  data: unknown,
  fileName: string,
  options: ImportOptions
): {
  questions: Question[];
  figures: FigureAsset[];
  papers: PreviousPaperMeta[];
  manifestVersion: string | null;
  missing: number;
  rejected: number;
  errors: string[];
} {
  const questions: Question[] = [];
  const figures: FigureAsset[] = [];
  const papers: PreviousPaperMeta[] = [];
  let manifestVersion: string | null = null;
  let missing = 0;
  let rejected = 0;
  const errors: string[] = [];

  const processArray = (arr: unknown[], subjOverride?: SubjectCode) => {
    arr.forEach((item, idx) => {
      if (!item || typeof item !== 'object') {
        rejected++;
        return;
      }
      const res = normalizeIncomingQuestion(
        item as Record<string, unknown>,
        idx,
        fileName,
        {
          ...options,
          defaultSubject: subjOverride || options.defaultSubject,
        }
      );
      if (res.status === 'ok' && res.question) {
        questions.push(res.question);
      } else if (res.status === 'missing') {
        missing++;
      } else {
        rejected++;
        if (res.error && errors.length < 15) errors.push(res.error);
      }
    });
  };

  if (Array.isArray(data)) {
    processArray(data);
  } else if (data && typeof data === 'object') {
    const obj = data as Record<string, unknown>;

    if (obj.manifest && typeof obj.manifest === 'object') {
      const m = obj.manifest as Partial<QuestionBankManifest>;
      if (m.version) manifestVersion = m.version;
    }
    if (typeof obj.version === 'string') {
      manifestVersion = obj.version;
    }

    if (Array.isArray(obj.questions)) {
      processArray(obj.questions);
    }

    for (const subj of SUBJECT_CODES) {
      if (Array.isArray(obj[subj])) {
        processArray(obj[subj] as unknown[], subj);
      }
      const lower = subj.toLowerCase();
      if (Array.isArray(obj[lower])) {
        processArray(obj[lower] as unknown[], subj);
      }
    }

    if (Array.isArray(obj.previousPapers)) {
      for (const p of obj.previousPapers) {
        if (
          p &&
          typeof p === 'object' &&
          typeof (p as PreviousPaperMeta).id === 'string'
        ) {
          papers.push(p as PreviousPaperMeta);
        }
      }
    }

    if (obj.figures && typeof obj.figures === 'object') {
      for (const [k, v] of Object.entries(obj.figures as Record<string, unknown>)) {
        if (typeof v === 'string' && v.startsWith('data:')) {
          figures.push({
            key: k,
            filename: k,
            mimeType: getMimeFromFilename(k),
            dataUrl: v,
            updatedAt: Date.now(),
          });
        } else if (v && typeof v === 'object') {
          const f = v as Partial<FigureAsset>;
          if (f.dataUrl) {
            figures.push({
              key: f.key || k,
              filename: f.filename || k,
              mimeType: f.mimeType || getMimeFromFilename(k),
              dataUrl: f.dataUrl,
              subject: f.subject,
              updatedAt: Date.now(),
            });
          }
        }
      }
    }
  }

  return {
    questions,
    figures,
    papers,
    manifestVersion,
    missing,
    rejected,
    errors,
  };
}

/**
 * Exports the entire local Question Bank + Figures + Previous Papers
 * as a single self-contained offline update ZIP package.
 */
export async function exportCompleteOfflineUpdateZip(): Promise<Blob> {
  const [questions, figures, papers, settings] = await Promise.all([
    getAllQuestions(),
    getAllFigures(),
    getPreviousPapers(),
    getSettings(),
  ]);

  const zip = new JSZip();
  const bySubject: Record<SubjectCode, Question[]> = {
    TT: [],
    ES: [],
    WCS: [],
    ED: [],
  };
  for (const q of questions) {
    bySubject[q.subject].push(q);
  }

  const manifest: QuestionBankManifest = {
    version: settings.bankVersion || `export-${new Date().toISOString().slice(0, 10)}`,
    updatedAt: new Date().toISOString(),
    notes: 'Gujarat ITI Welder Complete Offline Question Bank Package',
    expectedSourceFiles: [
      'tt.json',
      'es.json',
      'wcs.json',
      'ed.json',
      'previousPapers.json',
      'figures/',
    ],
  };

  zip.file('manifest.json', JSON.stringify(manifest, null, 2));
  zip.file('tt.json', JSON.stringify(bySubject.TT, null, 2));
  zip.file('es.json', JSON.stringify(bySubject.ES, null, 2));
  zip.file('wcs.json', JSON.stringify(bySubject.WCS, null, 2));
  zip.file('ed.json', JSON.stringify(bySubject.ED, null, 2));
  zip.file('previousPapers.json', JSON.stringify(papers, null, 2));

  const figFolder = zip.folder('figures');
  if (figFolder) {
    for (const fig of figures) {
      if (fig.dataUrl.startsWith('data:')) {
        const commaIdx = fig.dataUrl.indexOf(',');
        if (commaIdx !== -1) {
          const b64 = fig.dataUrl.slice(commaIdx + 1);
          figFolder.file(fig.filename || fig.key, b64, { base64: true });
        }
      } else {
        try {
          const res = await fetch(fig.dataUrl);
          if (res.ok) {
            const ab = await res.arrayBuffer();
            figFolder.file(fig.filename || fig.key, ab);
          }
        } catch {
          // ignore unfetchable local asset
        }
      }
    }
  }

  return zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
}
