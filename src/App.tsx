import { useCallback, useEffect, useState } from 'react';
import { BottomNav } from '@/src/components/BottomNav';
import { CustomExamView } from '@/src/components/CustomExamView';
import { ExamScreen } from '@/src/components/ExamScreen';
import { clearFigureMemoryCache } from '@/src/components/FigureImage';
import { HistoryView } from '@/src/components/HistoryView';
import { HomeView } from '@/src/components/HomeView';
import { MockTestIntroView } from '@/src/components/MockTestIntroView';
import { PreviousPapersView } from '@/src/components/PreviousPapersView';
import { ResultScreen } from '@/src/components/ResultScreen';
import { ReviewScreen } from '@/src/components/ReviewScreen';
import { SettingsView } from '@/src/components/SettingsView';
import { SubjectQuickStartView } from '@/src/components/SubjectQuickStartView';
import { TopHeader } from '@/src/components/TopHeader';
import { WrongPracticeView } from '@/src/components/WrongPracticeView';
import { syncBuiltInQuestionBank } from '@/src/services/bundledLoader';
import {
  clearExamResults,
  clearQuestionBankOnly,
  clearWrongBank,
  deleteExamResult,
  deleteExamSession,
  getActiveExamSession,
  getExamResultById,
  getExamResults,
  getExamSession,
  getFiguresCount,
  getImportHistory,
  getPreviousPapers,
  getQuestionsByPaper,
  getQuestionsBySubjects,
  getQuestionsByUids,
  getSettings,
  getSubjectCounts,
  getWrongQuestions,
  initializeDatabase,
  recordWrongQuestions,
  removeWrongQuestion,
  saveExamResult,
  saveExamSession,
  saveSettings,
  setMetaValue,
} from '@/src/services/db';
import { createExamSession, evaluateExamSession } from '@/src/services/examEngine';
import type {
  AppScreen,
  AppSettings,
  ExamConfig,
  ExamResult,
  ExamSession,
  ImportSummary,
  LanguageMode,
  PreviousPaperMeta,
  Question,
  SubjectCode,
  WrongQuestionRecord,
} from '@/src/types/cbt';
import { DEFAULT_SETTINGS } from '@/src/types/cbt';

export default function App() {
  const [ready, setReady] = useState(false);
  const [screen, setScreen] = useState<AppScreen>({ name: 'home' });
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [counts, setCounts] = useState<Record<SubjectCode | 'total', number>>({
    TT: 0,
    ES: 0,
    WCS: 0,
    ED: 0,
    total: 0,
  });
  const [figuresCount, setFiguresCount] = useState(0);
  const [papers, setPapers] = useState<PreviousPaperMeta[]>([]);
  const [wrongRecords, setWrongRecords] = useState<WrongQuestionRecord[]>([]);
  const [results, setResults] = useState<ExamResult[]>([]);
  const [importHistory, setImportHistory] = useState<ImportSummary[]>([]);
  const [activeSession, setActiveSession] = useState<ExamSession | null>(null);

  // Active loaded session / result & question lookup map
  const [examSession, setExamSession] = useState<ExamSession | null>(null);
  const [currentResult, setCurrentResult] = useState<ExamResult | null>(null);
  const [questionsMap, setQuestionsMap] = useState<Map<string, Question>>(new Map());
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((curr) => (curr === msg ? null : curr));
    }, 3500);
  }, []);

  const refreshData = useCallback(async () => {
    const [
      loadedSettings,
      loadedCounts,
      loadedFiguresCount,
      loadedPapers,
      loadedWrong,
      loadedResults,
      loadedSession,
      loadedImports,
    ] = await Promise.all([
      getSettings(),
      getSubjectCounts(),
      getFiguresCount(),
      getPreviousPapers(),
      getWrongQuestions(),
      getExamResults(),
      getActiveExamSession(),
      getImportHistory(),
    ]);

    setSettings(loadedSettings);
    setCounts(loadedCounts);
    setFiguresCount(loadedFiguresCount);
    setPapers(loadedPapers);
    setWrongRecords(loadedWrong);
    setResults(loadedResults);
    setActiveSession(loadedSession || null);
    setImportHistory(loadedImports);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await initializeDatabase();
        await syncBuiltInQuestionBank();
        await refreshData();
      } catch {
        try {
          await refreshData();
        } catch {
          // Ignore secondary refresh error
        }
      } finally {
        if (!cancelled) {
          setReady(true);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [refreshData]);

  // Sync Tailwind dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [settings.theme]);

  const handleUpdateSettings = async (next: AppSettings) => {
    setSettings(next);
    await saveSettings(next);
  };

  const handleToggleTheme = () => {
    const nextTheme = settings.theme === 'dark' ? 'light' : 'dark';
    handleUpdateSettings({ ...settings, theme: nextTheme });
  };

  const handleChangeLanguage = (lang: LanguageMode) => {
    handleUpdateSettings({ ...settings, defaultLanguage: lang });
  };

  const launchExamWithPool = async (pool: Question[], config: ExamConfig) => {
    if (pool.length === 0) {
      showToast('No questions available for the selected configuration.');
      return;
    }

    const session = createExamSession(
      pool,
      config,
      config.type === 'mock' ? settings.mockPattern : undefined
    );

    if (session.items.length === 0) {
      showToast('No questions matched the selected criteria.');
      return;
    }

    const qMap = new Map<string, Question>();
    for (const q of pool) {
      qMap.set(q.uid, q);
    }

    await saveExamSession(session);
    setQuestionsMap(qMap);
    setExamSession(session);
    setActiveSession(session);
    setScreen({ name: 'exam', sessionId: session.id });
    window.scrollTo({ top: 0 });
  };

  const handleStartExam = async (config: ExamConfig) => {
    const pool = config.paperId
      ? await getQuestionsByPaper(config.paperId)
      : await getQuestionsBySubjects(config.subjects);
    await launchExamWithPool(pool, config);
  };

  const handleStartWrongPractice = async (config: ExamConfig, uids: string[]) => {
    const pool = await getQuestionsByUids(uids);
    await launchExamWithPool(pool, config);
  };

  const handleResumeSession = async (sessionId: string) => {
    const sess = await getExamSession(sessionId);
    if (!sess) {
      showToast('Saved exam session not found.');
      await refreshData();
      return;
    }

    const pool = await getQuestionsByUids(sess.items.map((i) => i.uid));
    const qMap = new Map<string, Question>();
    for (const q of pool) {
      qMap.set(q.uid, q);
    }

    setQuestionsMap(qMap);
    setExamSession(sess);
    setScreen({ name: 'exam', sessionId: sess.id });
    window.scrollTo({ top: 0 });
  };

  const handleDiscardSession = async (sessionId: string) => {
    await deleteExamSession(sessionId);
    setActiveSession(null);
    showToast('Saved exam session discarded.');
  };

  const handlePauseAndExit = async () => {
    await refreshData();
    setScreen({ name: 'home' });
    window.scrollTo({ top: 0 });
  };

  const handleSubmitSession = async (finalSession: ExamSession) => {
    const { result, wrongItems, correctUids } = evaluateExamSession(
      finalSession,
      questionsMap
    );

    await saveExamResult(result);
    await deleteExamSession(finalSession.id);

    if (wrongItems.length > 0) {
      await recordWrongQuestions(wrongItems);
    }
    if (
      finalSession.config.type === 'wrong' &&
      finalSession.config.removeWrongOnCorrect &&
      correctUids.length > 0
    ) {
      for (const uid of correctUids) {
        await removeWrongQuestion(uid);
      }
    }

    setCurrentResult(result);
    setExamSession(null);
    await refreshData();
    setScreen({ name: 'result', resultId: result.id });
    window.scrollTo({ top: 0 });
  };

  const handleNavigate = async (target: AppScreen) => {
    if (target.name === 'result') {
      const res =
        currentResult?.id === target.resultId
          ? currentResult
          : await getExamResultById(target.resultId);
      if (res) {
        setCurrentResult(res);
      }
    } else if (target.name === 'review') {
      const res =
        currentResult?.id === target.resultId
          ? currentResult
          : await getExamResultById(target.resultId);
      if (res) {
        setCurrentResult(res);
        const uids = res.items.map((i) => i.uid);
        const pool = await getQuestionsByUids(uids);
        const qMap = new Map<string, Question>();
        for (const q of pool) qMap.set(q.uid, q);
        setQuestionsMap(qMap);
      }
    }

    setScreen(target);
    window.scrollTo({ top: 0 });
  };

  const handleRetryWrongFromResult = async (result: ExamResult) => {
    const uids = result.items.map((i) => i.uid);
    const pool = await getQuestionsByUids(uids);
    const qMap = new Map(pool.map((q) => [q.uid, q]));

    const wrongPool: Question[] = [];
    for (const item of result.items) {
      const q = qMap.get(item.uid);
      if (q && item.selectedOriginalIndex !== null && item.selectedOriginalIndex !== q.correctOptionIndex) {
        wrongPool.push(q);
      }
    }

    if (wrongPool.length === 0) {
      showToast('No wrong questions available to retry.');
      return;
    }

    const subjects = Array.from(new Set(wrongPool.map((q) => q.subject)));
    await launchExamWithPool(wrongPool, {
      title: `Retry Wrong (${result.title})`,
      type: 'wrong',
      subjects,
      questionCount: wrongPool.length,
      order: 'random',
      shuffleOptions: true,
      timerMode: 'unlimited',
      durationSeconds: 0,
      languageMode: result.languageMode || settings.defaultLanguage,
      examMode: 'practice',
      marksPerCorrect: result.marksPerCorrect || 2,
      removeWrongOnCorrect: true,
    });
  };

  const handleStartNewExamFromResult = (result: ExamResult) => {
    if (result.type === 'mock') {
      handleNavigate({ name: 'mock' });
    } else if (result.type === 'custom') {
      handleNavigate({ name: 'custom' });
    } else if (result.type === 'paper') {
      handleNavigate({ name: 'papers' });
    } else if (result.type === 'wrong') {
      handleNavigate({ name: 'wrong' });
    } else if (result.subjectPerformance.length === 1) {
      handleNavigate({ name: 'subject', subject: result.subjectPerformance[0].subject });
    } else {
      handleNavigate({ name: 'home' });
    }
  };

  const handleClearQuestionBank = async () => {
    await clearQuestionBankOnly();
    await setMetaValue('bundledSyncedFingerprint', '');
    clearFigureMemoryCache();
    await handleUpdateSettings({ ...settings, bankVersion: '1.0.0-empty' });
    await refreshData();
    showToast('Question bank cleared. Exam results history preserved.');
  };

  if (!ready) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#09111E] text-slate-900 dark:text-white p-6">
        <div className="text-center space-y-2">
          <div className="text-base font-bold">GUJARAT ITI WELDER</div>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Loading offline CBT database...
          </div>
        </div>
      </div>
    );
  }

  const isExamScreen = screen.name === 'exam';
  const isReviewScreen = screen.name === 'review';

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#09111E] text-slate-900 dark:text-slate-100">
      {!isExamScreen && (
        <TopHeader
          screen={screen}
          theme={settings.theme}
          onToggleTheme={handleToggleTheme}
          onNavigate={handleNavigate}
        />
      )}

      {toastMsg && (
        <div className="fixed top-16 right-4 z-50 max-w-sm rounded-xl bg-[#0F294A] text-white px-4 py-3 text-xs sm:text-sm font-medium shadow-xl border border-blue-800">
          {toastMsg}
        </div>
      )}

      {screen.name === 'home' && (
        <HomeView
          counts={counts}
          papersCount={papers.length}
          wrongCount={wrongRecords.length}
          resultsCount={results.length}
          activeSession={activeSession}
          settings={settings}
          onChangeLanguage={handleChangeLanguage}
          onNavigate={handleNavigate}
          onResumeSession={handleResumeSession}
          onDiscardSession={handleDiscardSession}
        />
      )}

      {screen.name === 'subject' && (
        <SubjectQuickStartView
          subject={screen.subject}
          availableCount={counts[screen.subject]}
          settings={settings}
          onStartExam={handleStartExam}
          onNavigate={handleNavigate}
        />
      )}

      {screen.name === 'mock' && (
        <MockTestIntroView
          counts={counts}
          settings={settings}
          onStartExam={handleStartExam}
          onNavigate={handleNavigate}
        />
      )}

      {screen.name === 'custom' && (
        <CustomExamView
          counts={counts}
          settings={settings}
          onStartExam={handleStartExam}
          onNavigate={handleNavigate}
        />
      )}

      {screen.name === 'papers' && (
        <PreviousPapersView
          papers={papers}
          settings={settings}
          onStartExam={handleStartExam}
          onNavigate={handleNavigate}
        />
      )}

      {screen.name === 'wrong' && (
        <WrongPracticeView
          wrongRecords={wrongRecords}
          settings={settings}
          onStartWrongPractice={handleStartWrongPractice}
          onClearWrongBank={async () => {
            await clearWrongBank();
            await refreshData();
          }}
        />
      )}

      {screen.name === 'history' && (
        <HistoryView
          results={results}
          onNavigate={handleNavigate}
          onRetryWrong={handleRetryWrongFromResult}
          onDeleteResult={async (id) => {
            await deleteExamResult(id);
            await refreshData();
          }}
          onClearAllResults={async () => {
            await clearExamResults();
            await refreshData();
          }}
        />
      )}

      {screen.name === 'settings' && (
        <SettingsView
          settings={settings}
          counts={counts}
          figuresCount={figuresCount}
          importHistory={importHistory}
          onUpdateSettings={handleUpdateSettings}
          onRefreshData={refreshData}
          onClearQuestionBank={handleClearQuestionBank}
        />
      )}

      {screen.name === 'exam' && examSession && (
        <ExamScreen
          initialSession={examSession}
          questionsMap={questionsMap}
          settings={settings}
          onSubmitSession={handleSubmitSession}
          onPauseAndExit={handlePauseAndExit}
        />
      )}

      {screen.name === 'result' && currentResult && (
        <ResultScreen
          result={currentResult}
          onNavigate={handleNavigate}
          onRetryWrong={handleRetryWrongFromResult}
          onStartNewExam={handleStartNewExamFromResult}
        />
      )}

      {screen.name === 'review' && currentResult && (
        <ReviewScreen
          result={currentResult}
          initialFilter={screen.filter}
          questionsMap={questionsMap}
          settings={settings}
          onNavigate={handleNavigate}
        />
      )}

      {!isExamScreen && !isReviewScreen && (
        <BottomNav screen={screen} onNavigate={handleNavigate} />
      )}
    </div>
  );
}
