import {
  BUNDLED_BANK_MANIFEST,
  getBundledFigures,
  getBundledFingerprint,
  getBundledPreviousPapers,
  getBundledQuestions,
  getBundledSourceFiles,
} from '@/src/data/questionBank';
import {
  getAllFigures,
  getMetaValue,
  getSettings,
  getSubjectCounts,
  saveSettings,
  setMetaValue,
  upsertFigures,
  upsertPreviousPaper,
  upsertQuestions,
} from '@/src/services/db';
import {
  detectSubjectFromFilename,
  importQuestionBankBuffer,
  linkFiguresToExistingQuestions,
} from '@/src/services/importer';

const FINGERPRINT_KEY = 'bundledSyncedFingerprint';

/**
 * Automatically loads the built-in local question bank (structured JSONs,
 * local figures/, and bundled source files in sources/) on first launch,
 * whenever IndexedDB has 0 questions, or whenever the bundled bank
 * version/fingerprint changes — without touching exam history or results.
 */
export async function syncBuiltInQuestionBank(): Promise<void> {
  const currentFingerprint = getBundledFingerprint();
  const [savedFingerprint, existingCounts] = await Promise.all([
    getMetaValue<string>(FINGERPRINT_KEY),
    getSubjectCounts(),
  ]);

  const bundledQuestions = getBundledQuestions();
  const bundledPapers = getBundledPreviousPapers();
  const bundledFigures = getBundledFigures();
  const bundledSources = getBundledSourceFiles();

  const hasBundledQuestions = bundledQuestions.length > 0 || bundledSources.length > 0;
  const needsEmptyDbHydration = existingCounts.total === 0 && hasBundledQuestions;
  const fingerprintChanged = savedFingerprint !== currentFingerprint;

  if (!fingerprintChanged && !needsEmptyDbHydration) {
    const settings = await getSettings();
    if (
      BUNDLED_BANK_MANIFEST.version &&
      settings.bankVersion === '1.0.0-empty' &&
      BUNDLED_BANK_MANIFEST.version !== '1.0.0-empty'
    ) {
      await saveSettings({
        ...settings,
        bankVersion: BUNDLED_BANK_MANIFEST.version,
      });
    }
    return;
  }

  // 1. Store bundled figures from figures.json and figures/ directory
  if (bundledFigures.length > 0) {
    await upsertFigures(bundledFigures);
  }

  // 2. Store bundled previous year paper metadata
  for (const paper of bundledPapers) {
    await upsertPreviousPaper(paper);
  }

  // 3. Store bundled structured JSON questions (excluding missing placeholders)
  if (bundledQuestions.length > 0) {
    const valid = bundledQuestions.filter((q) => {
      const en = (q.questionEn || '').trim().toLowerCase();
      const gu = (q.questionGu || '').trim().toLowerCase();
      const hasContent = Boolean(en || gu || q.questionImageKey);
      const isMissing =
        /^\[?\s*missing\s*question\b/.test(en) ||
        /^\[?\s*missing\s*question\b/.test(gu);
      return hasContent && !isMissing;
    });
    if (valid.length > 0) {
      await upsertQuestions(valid, false);
    }
  }

  // 4. Parse & load any bundled raw source files (CSV / XLSX / JSON first, then ZIP figures)
  if (bundledSources.length > 0) {
    const orderedSources = [...bundledSources].sort((a, b) => {
      const aZip = a.filename.toLowerCase().endsWith('.zip') ? 1 : 0;
      const bZip = b.filename.toLowerCase().endsWith('.zip') ? 1 : 0;
      return aZip - bZip;
    });

    for (const src of orderedSources) {
      try {
        const res = await fetch(src.url);
        if (!res.ok) continue;
        const buf = await res.arrayBuffer();
        const subj = detectSubjectFromFilename(src.filename) || 'TT';
        await importQuestionBankBuffer(src.filename, buf, {
          defaultSubject: subj,
          overwriteDuplicates: false,
          recordHistory: false,
        });
      } catch {
        // Ignore individual source error so other files continue loading
      }
    }
  }

  // 5. Link all figures in IndexedDB to loaded questions
  const allFigs = await getAllFigures();
  if (allFigs.length > 0) {
    await linkFiguresToExistingQuestions(allFigs);
  }

  // 6. Update bankVersion & record fingerprint
  const settings = await getSettings();
  await saveSettings({
    ...settings,
    bankVersion: BUNDLED_BANK_MANIFEST.version,
  });
  await setMetaValue(FINGERPRINT_KEY, currentFingerprint);
}
