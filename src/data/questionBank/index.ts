import manifest from './manifest.json';
import ttQuestions from './tt.json';
import esQuestions from './es.json';
import wcsQuestions from './wcs.json';
import edQuestions from './ed.json';
import previousPapers from './previousPapers.json';
import bundledFigures from './figures.json';
import type {
  FigureAsset,
  PreviousPaperMeta,
  Question,
  QuestionBankManifest,
} from '@/src/types/cbt';

export const BUNDLED_BANK_MANIFEST: QuestionBankManifest = manifest as QuestionBankManifest;

// Automatically discover locally bundled image files inside src/data/questionBank/figures/
const bundledFigureUrls =
  typeof import.meta.glob === 'function'
    ? (import.meta.glob('./figures/*.{png,jpg,jpeg,webp,gif,svg,PNG,JPG,JPEG,WEBP,SVG}', {
        eager: true,
        query: '?url',
        import: 'default',
      }) as Record<string, string>)
    : {};

// Automatically discover locally bundled raw source files (CSV, XLSX, ZIP, JSON) inside src/data/questionBank/sources/
const bundledSourceUrls =
  typeof import.meta.glob === 'function'
    ? (import.meta.glob('./sources/*.{csv,xlsx,xls,zip,json,CSV,XLSX,ZIP,JSON}', {
        eager: true,
        query: '?url',
        import: 'default',
      }) as Record<string, string>)
    : {};

export interface BundledSourceFile {
  filename: string;
  url: string;
}

export function getBundledSourceFiles(): BundledSourceFile[] {
  return Object.entries(bundledSourceUrls).map(([pathKey, url]) => ({
    filename: pathKey.split('/').pop() || pathKey,
    url,
  }));
}

export function getBundledQuestions(): Question[] {
  const all = [
    ...(ttQuestions as Question[]),
    ...(esQuestions as Question[]),
    ...(wcsQuestions as Question[]),
    ...(edQuestions as Question[]),
  ];
  return all;
}

export function getBundledPreviousPapers(): PreviousPaperMeta[] {
  return previousPapers as PreviousPaperMeta[];
}

function getMimeFromName(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  return 'image/png';
}

export function getBundledFigures(): FigureAsset[] {
  const map = bundledFigures as Record<string, Omit<FigureAsset, 'key'> | string>;
  const fromJson: FigureAsset[] = Object.entries(map).map(([key, val]) => {
    if (typeof val === 'string') {
      return {
        key,
        filename: key,
        mimeType: val.startsWith('data:image/jpeg') ? 'image/jpeg' : getMimeFromName(key),
        dataUrl: val,
        updatedAt: Date.now(),
      };
    }
    return {
      key,
      ...val,
    };
  });

  const fromFolder: FigureAsset[] = Object.entries(bundledFigureUrls).map(([pathKey, url]) => {
    const filename = pathKey.split('/').pop() || pathKey;
    return {
      key: filename,
      filename,
      mimeType: getMimeFromName(filename),
      dataUrl: url,
      updatedAt: Date.now(),
    };
  });

  return [...fromJson, ...fromFolder];
}

export function getBundledFingerprint(): string {
  const sources = getBundledSourceFiles()
    .map((s) => s.filename)
    .sort()
    .join(',');
  const figs = Object.keys(bundledFigureUrls).length + Object.keys(bundledFigures).length;
  const qCount =
    (ttQuestions as unknown[]).length +
    (esQuestions as unknown[]).length +
    (wcsQuestions as unknown[]).length +
    (edQuestions as unknown[]).length;
  return `${BUNDLED_BANK_MANIFEST.version}|q:${qCount}|f:${figs}|s:${sources}`;
}
