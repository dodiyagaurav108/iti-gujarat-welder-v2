import { BUNDLED_BANK_MANIFEST } from '@/src/data/questionBank';
import {
  DEFAULT_SETTINGS,
  type AppSettings,
  type ExamResult,
  type ExamSession,
  type FigureAsset,
  type ImportSummary,
  type PreviousPaperMeta,
  type Question,
  type SubjectCode,
  type WrongQuestionRecord,
} from '@/src/types/cbt';

const DB_NAME = 'gujarat_iti_welder_cbt_db';
const DB_VERSION = 1;

const STORES = {
  QUESTIONS: 'questions',
  FIGURES: 'figures',
  SESSIONS: 'sessions',
  RESULTS: 'results',
  WRONG_BANK: 'wrongBank',
  PAPERS: 'papers',
  META: 'meta',
} as const;

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;

      if (!db.objectStoreNames.contains(STORES.QUESTIONS)) {
        const qStore = db.createObjectStore(STORES.QUESTIONS, { keyPath: 'uid' });
        qStore.createIndex('subject', 'subject', { unique: false });
        qStore.createIndex('paperId', 'paperId', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORES.FIGURES)) {
        db.createObjectStore(STORES.FIGURES, { keyPath: 'key' });
      }

      if (!db.objectStoreNames.contains(STORES.SESSIONS)) {
        db.createObjectStore(STORES.SESSIONS, { keyPath: 'id' });
      }

      if (!db.objectStoreNames.contains(STORES.RESULTS)) {
        const rStore = db.createObjectStore(STORES.RESULTS, { keyPath: 'id' });
        rStore.createIndex('completedAt', 'completedAt', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORES.WRONG_BANK)) {
        const wStore = db.createObjectStore(STORES.WRONG_BANK, { keyPath: 'uid' });
        wStore.createIndex('subject', 'subject', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORES.PAPERS)) {
        db.createObjectStore(STORES.PAPERS, { keyPath: 'id' });
      }

      if (!db.objectStoreNames.contains(STORES.META)) {
        db.createObjectStore(STORES.META, { keyPath: 'key' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  return dbPromise;
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function getMetaValue<T>(key: string): Promise<T | undefined> {
  const db = await openDB();
  const tx = db.transaction([STORES.META], 'readonly');
  const rec = await reqToPromise<{ key: string; value: T } | undefined>(
    tx.objectStore(STORES.META).get(key)
  );
  return rec?.value;
}

export async function setMetaValue<T>(key: string, value: T): Promise<void> {
  const db = await openDB();
  const tx = db.transaction([STORES.META], 'readwrite');
  tx.objectStore(STORES.META).put({ key, value });
  await txDone(tx);
}

export async function initializeDatabase(): Promise<void> {
  await openDB();
  const settings = await getSettings();
  if (!settings.bankVersion) {
    await saveSettings({ ...settings, bankVersion: BUNDLED_BANK_MANIFEST.version });
  }
}

export async function getSettings(): Promise<AppSettings> {
  const db = await openDB();
  const tx = db.transaction([STORES.META], 'readonly');
  const record = await reqToPromise<{ key: string; value: AppSettings } | undefined>(
    tx.objectStore(STORES.META).get('settings')
  );
  if (!record?.value) return { ...DEFAULT_SETTINGS };
  return {
    ...DEFAULT_SETTINGS,
    ...record.value,
    mockPattern: {
      ...DEFAULT_SETTINGS.mockPattern,
      ...(record.value.mockPattern || {}),
      counts: {
        ...DEFAULT_SETTINGS.mockPattern.counts,
        ...(record.value.mockPattern?.counts || {}),
      },
    },
  };
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  const db = await openDB();
  const tx = db.transaction([STORES.META], 'readwrite');
  tx.objectStore(STORES.META).put({ key: 'settings', value: settings });
  await txDone(tx);
}

export async function getSubjectCounts(): Promise<Record<SubjectCode | 'total', number>> {
  const db = await openDB();
  const tx = db.transaction([STORES.QUESTIONS], 'readonly');
  const store = tx.objectStore(STORES.QUESTIONS);
  const index = store.index('subject');

  const [tt, es, wcs, ed] = await Promise.all([
    reqToPromise(index.count('TT')),
    reqToPromise(index.count('ES')),
    reqToPromise(index.count('WCS')),
    reqToPromise(index.count('ED')),
  ]);

  return {
    TT: tt,
    ES: es,
    WCS: wcs,
    ED: ed,
    total: tt + es + wcs + ed,
  };
}

export async function getAllQuestions(): Promise<Question[]> {
  const db = await openDB();
  const tx = db.transaction([STORES.QUESTIONS], 'readonly');
  return reqToPromise(tx.objectStore(STORES.QUESTIONS).getAll());
}

export async function getQuestionsBySubjects(subjects: SubjectCode[]): Promise<Question[]> {
  const db = await openDB();
  const tx = db.transaction([STORES.QUESTIONS], 'readonly');
  const index = tx.objectStore(STORES.QUESTIONS).index('subject');
  const arrays = await Promise.all(
    subjects.map((subj) => reqToPromise<Question[]>(index.getAll(subj)))
  );
  return arrays.flat();
}

export async function getQuestionsByPaper(paperId: string): Promise<Question[]> {
  const db = await openDB();
  const tx = db.transaction([STORES.QUESTIONS], 'readonly');
  const index = tx.objectStore(STORES.QUESTIONS).index('paperId');
  return reqToPromise(index.getAll(paperId));
}

export async function getQuestionsByUids(uids: string[]): Promise<Question[]> {
  const db = await openDB();
  const tx = db.transaction([STORES.QUESTIONS], 'readonly');
  const store = tx.objectStore(STORES.QUESTIONS);
  const results = await Promise.all(
    uids.map((uid) => reqToPromise<Question | undefined>(store.get(uid)))
  );
  return results.filter((q): q is Question => Boolean(q));
}

export async function upsertQuestions(
  incoming: Question[],
  overwriteDuplicates = false
): Promise<{ imported: number; updated: number; duplicate: number }> {
  if (incoming.length === 0) {
    return { imported: 0, updated: 0, duplicate: 0 };
  }

  const db = await openDB();
  const tx = db.transaction([STORES.QUESTIONS], 'readwrite');
  const store = tx.objectStore(STORES.QUESTIONS);

  let imported = 0;
  let updated = 0;
  let duplicate = 0;

  if (overwriteDuplicates) {
    const existingAll = await reqToPromise<Question[]>(store.getAll());
    const existingMap = new Map(existingAll.map((q) => [q.uid, q]));
    for (const q of incoming) {
      const existing = existingMap.get(q.uid);
      if (existing) {
        const merged: Question = {
          ...q,
          questionImageKey: q.questionImageKey || existing.questionImageKey,
          options: q.options.map((opt, idx) => ({
            ...opt,
            imageKey: opt.imageKey || existing.options[idx]?.imageKey,
          })) as Question['options'],
        };
        store.put(merged);
        existingMap.set(q.uid, merged);
        updated++;
      } else {
        store.put(q);
        existingMap.set(q.uid, q);
        imported++;
      }
    }
  } else {
    const existingKeys = new Set(
      (await reqToPromise<IDBValidKey[]>(store.getAllKeys())).map((k) => String(k))
    );
    for (const q of incoming) {
      if (existingKeys.has(q.uid)) {
        duplicate++;
      } else {
        store.put(q);
        existingKeys.add(q.uid);
        imported++;
      }
    }
  }

  await txDone(tx);
  return { imported, updated, duplicate };
}

export async function updateQuestionsBatch(questions: Question[]): Promise<void> {
  if (questions.length === 0) return;
  const db = await openDB();
  const tx = db.transaction([STORES.QUESTIONS], 'readwrite');
  const store = tx.objectStore(STORES.QUESTIONS);
  for (const q of questions) {
    store.put(q);
  }
  await txDone(tx);
}

export async function upsertFigures(figures: FigureAsset[]): Promise<number> {
  if (figures.length === 0) return 0;
  const db = await openDB();
  const tx = db.transaction([STORES.FIGURES], 'readwrite');
  const store = tx.objectStore(STORES.FIGURES);
  for (const fig of figures) {
    store.put(fig);
  }
  await txDone(tx);
  return figures.length;
}

export async function getFigure(key: string): Promise<FigureAsset | undefined> {
  const db = await openDB();
  const tx = db.transaction([STORES.FIGURES], 'readonly');
  return reqToPromise(tx.objectStore(STORES.FIGURES).get(key));
}

export async function getAllFigures(): Promise<FigureAsset[]> {
  const db = await openDB();
  const tx = db.transaction([STORES.FIGURES], 'readonly');
  return reqToPromise(tx.objectStore(STORES.FIGURES).getAll());
}

export async function getFiguresCount(): Promise<number> {
  const db = await openDB();
  const tx = db.transaction([STORES.FIGURES], 'readonly');
  return reqToPromise(tx.objectStore(STORES.FIGURES).count());
}

export async function upsertPreviousPaper(paper: PreviousPaperMeta): Promise<void> {
  const db = await openDB();
  const tx = db.transaction([STORES.PAPERS], 'readwrite');
  tx.objectStore(STORES.PAPERS).put(paper);
  await txDone(tx);
}

export async function getPreviousPapers(): Promise<PreviousPaperMeta[]> {
  const db = await openDB();
  const tx = db.transaction([STORES.PAPERS], 'readonly');
  const all = await reqToPromise<PreviousPaperMeta[]>(tx.objectStore(STORES.PAPERS).getAll());
  return all.sort((a, b) => b.importedAt - a.importedAt);
}

export async function saveExamSession(session: ExamSession): Promise<void> {
  const db = await openDB();
  const tx = db.transaction([STORES.SESSIONS], 'readwrite');
  tx.objectStore(STORES.SESSIONS).put(session);
  await txDone(tx);
}

export async function getExamSession(id: string): Promise<ExamSession | undefined> {
  const db = await openDB();
  const tx = db.transaction([STORES.SESSIONS], 'readonly');
  return reqToPromise(tx.objectStore(STORES.SESSIONS).get(id));
}

export async function getActiveExamSession(): Promise<ExamSession | undefined> {
  const db = await openDB();
  const tx = db.transaction([STORES.SESSIONS], 'readonly');
  const all = await reqToPromise<ExamSession[]>(tx.objectStore(STORES.SESSIONS).getAll());
  const active = all.filter((s) => s.status === 'in_progress');
  active.sort((a, b) => b.lastSavedAt - a.lastSavedAt);
  return active[0];
}

export async function deleteExamSession(id: string): Promise<void> {
  const db = await openDB();
  const tx = db.transaction([STORES.SESSIONS], 'readwrite');
  tx.objectStore(STORES.SESSIONS).delete(id);
  await txDone(tx);
}

export async function saveExamResult(result: ExamResult): Promise<void> {
  const db = await openDB();
  const tx = db.transaction([STORES.RESULTS], 'readwrite');
  tx.objectStore(STORES.RESULTS).put(result);
  await txDone(tx);
}

export async function getExamResults(): Promise<ExamResult[]> {
  const db = await openDB();
  const tx = db.transaction([STORES.RESULTS], 'readonly');
  const all = await reqToPromise<ExamResult[]>(tx.objectStore(STORES.RESULTS).getAll());
  return all.sort((a, b) => b.completedAt - a.completedAt);
}

export async function getExamResultById(id: string): Promise<ExamResult | undefined> {
  const db = await openDB();
  const tx = db.transaction([STORES.RESULTS], 'readonly');
  return reqToPromise(tx.objectStore(STORES.RESULTS).get(id));
}

export async function deleteExamResult(id: string): Promise<void> {
  const db = await openDB();
  const tx = db.transaction([STORES.RESULTS], 'readwrite');
  tx.objectStore(STORES.RESULTS).delete(id);
  await txDone(tx);
}

export async function clearExamResults(): Promise<void> {
  const db = await openDB();
  const tx = db.transaction([STORES.RESULTS], 'readwrite');
  tx.objectStore(STORES.RESULTS).clear();
  await txDone(tx);
}

export async function recordWrongQuestions(
  wrongItems: Array<{ uid: string; subject: SubjectCode; qid: string }>
): Promise<void> {
  if (wrongItems.length === 0) return;
  const db = await openDB();
  const tx = db.transaction([STORES.WRONG_BANK], 'readwrite');
  const store = tx.objectStore(STORES.WRONG_BANK);
  const now = Date.now();

  for (const item of wrongItems) {
    const existing = await reqToPromise<WrongQuestionRecord | undefined>(store.get(item.uid));
    store.put({
      uid: item.uid,
      subject: item.subject,
      qid: item.qid,
      wrongCount: (existing?.wrongCount || 0) + 1,
      lastWrongAt: now,
    });
  }

  await txDone(tx);
}

export async function removeWrongQuestion(uid: string): Promise<void> {
  const db = await openDB();
  const tx = db.transaction([STORES.WRONG_BANK], 'readwrite');
  tx.objectStore(STORES.WRONG_BANK).delete(uid);
  await txDone(tx);
}

export async function getWrongQuestions(): Promise<WrongQuestionRecord[]> {
  const db = await openDB();
  const tx = db.transaction([STORES.WRONG_BANK], 'readonly');
  const all = await reqToPromise<WrongQuestionRecord[]>(
    tx.objectStore(STORES.WRONG_BANK).getAll()
  );
  return all.sort((a, b) => b.lastWrongAt - a.lastWrongAt);
}

export async function clearWrongBank(): Promise<void> {
  const db = await openDB();
  const tx = db.transaction([STORES.WRONG_BANK], 'readwrite');
  tx.objectStore(STORES.WRONG_BANK).clear();
  await txDone(tx);
}

export async function getImportHistory(): Promise<ImportSummary[]> {
  const db = await openDB();
  const tx = db.transaction([STORES.META], 'readonly');
  const rec = await reqToPromise<{ key: string; value: ImportSummary[] } | undefined>(
    tx.objectStore(STORES.META).get('importHistory')
  );
  return rec?.value || [];
}

export async function addImportHistory(summary: ImportSummary): Promise<ImportSummary[]> {
  const history = await getImportHistory();
  const next = [summary, ...history].slice(0, 25);
  const db = await openDB();
  const tx = db.transaction([STORES.META], 'readwrite');
  tx.objectStore(STORES.META).put({ key: 'importHistory', value: next });
  await txDone(tx);
  return next;
}

export async function clearQuestionBankOnly(): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(
    [STORES.QUESTIONS, STORES.FIGURES, STORES.PAPERS, STORES.WRONG_BANK, STORES.SESSIONS],
    'readwrite'
  );
  tx.objectStore(STORES.QUESTIONS).clear();
  tx.objectStore(STORES.FIGURES).clear();
  tx.objectStore(STORES.PAPERS).clear();
  tx.objectStore(STORES.WRONG_BANK).clear();
  tx.objectStore(STORES.SESSIONS).clear();
  await txDone(tx);
}
