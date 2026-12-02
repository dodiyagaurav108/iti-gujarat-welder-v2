import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileArchive,
  Moon,
  PackageCheck,
  RotateCcw,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import { usePWAInstall } from '@/src/hooks/usePWAInstall';
import { syncBuiltInQuestionBank } from '@/src/services/bundledLoader';
import { setMetaValue } from '@/src/services/db';
import {
  detectSubjectFromFilename,
  exportCompleteOfflineUpdateZip,
  importQuestionBankFile,
} from '@/src/services/importer';
import type {
  AppSettings,
  ImportSummary,
  LanguageMode,
  MockPatternConfig,
  SubjectCode,
} from '@/src/types/cbt';
import { DEFAULT_MOCK_PATTERN, SUBJECT_CODES, SUBJECT_META } from '@/src/types/cbt';

interface SettingsViewProps {
  settings: AppSettings;
  counts: Record<SubjectCode | 'total', number>;
  figuresCount: number;
  importHistory: ImportSummary[];
  onUpdateSettings: (next: AppSettings) => Promise<void>;
  onRefreshData: () => Promise<void>;
  onClearQuestionBank: () => Promise<void>;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  counts,
  figuresCount,
  importHistory,
  onUpdateSettings,
  onRefreshData,
  onClearQuestionBank,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  const [defaultSubject, setDefaultSubject] = useState<SubjectCode>('TT');
  const [overwriteDuplicates, setOverwriteDuplicates] = useState(false);
  const [tagAsPaper, setTagAsPaper] = useState(false);
  const [paperTitle, setPaperTitle] = useState('');
  const [paperYear, setPaperYear] = useState('');

  const [importing, setImporting] = useState(false);
  const [reloadingBuiltIn, setReloadingBuiltIn] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [lastSummaries, setLastSummaries] = useState<ImportSummary[]>([]);
  const [confirmClearBank, setConfirmClearBank] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  const [patternDraft, setPatternDraft] = useState<MockPatternConfig>(settings.mockPattern);
  const [patternSavedMsg, setPatternSavedMsg] = useState(false);

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setImporting(true);
    const summaries: ImportSummary[] = [];

    try {
      for (const file of Array.from(files)) {
        const autoSubj = detectSubjectFromFilename(file.name) || defaultSubject;
        const cleanPaperId =
          tagAsPaper && paperTitle.trim()
            ? `paper_${paperTitle
                .trim()
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, '_')}`
            : undefined;

        const sum = await importQuestionBankFile(file, {
          defaultSubject: autoSubj,
          overwriteDuplicates,
          paperId: cleanPaperId,
          paperTitle: tagAsPaper ? paperTitle.trim() || file.name : undefined,
          paperYear: tagAsPaper ? paperYear.trim() || undefined : undefined,
        });
        summaries.push(sum);
      }

      setLastSummaries(summaries);
      await onRefreshData();
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleExportZip = async () => {
    setExporting(true);
    try {
      const blob = await exportCompleteOfflineUpdateZip();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `gujarat_iti_welder_bank_${settings.bankVersion || 'export'}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(false);
    }
  };

  const handleReloadBuiltIn = async () => {
    setReloadingBuiltIn(true);
    try {
      await setMetaValue('bundledSyncedFingerprint', '');
      await syncBuiltInQuestionBank();
      await onRefreshData();
    } finally {
      setReloadingBuiltIn(false);
    }
  };

  const handleSavePattern = async () => {
    await onUpdateSettings({
      ...settings,
      mockPattern: patternDraft,
    });
    setPatternSavedMsg(true);
    window.setTimeout(() => setPatternSavedMsg(false), 2500);
  };

  const handleResetPattern = async () => {
    setPatternDraft(DEFAULT_MOCK_PATTERN);
    await onUpdateSettings({
      ...settings,
      mockPattern: DEFAULT_MOCK_PATTERN,
    });
  };

  return (
    <div className="max-w-4xl mx-auto px-4 pt-6 pb-24 md:pb-12 space-y-6">
      <div className="rounded-2xl bg-white dark:bg-[#101B2D] border border-slate-200 dark:border-slate-800 p-5 sm:p-6">
        <div className="text-xs font-semibold text-orange-600 dark:text-orange-400">
          Offline Configuration & Question Bank
        </div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white mt-1">
          Settings
        </h1>
        <p className="text-sm font-gujarati text-slate-600 dark:text-slate-300 mt-1">
          એપ્લિકેશન સેટિંગ્સ, થીમ, મોક ટેસ્ટ પેટર્ન અને ઓફલાઈન પ્રશ્ન બેંક અપડેટ
        </p>
      </div>

      {/* 1. Question Bank Status & Offline Import Module */}
      <section className="rounded-2xl bg-white dark:bg-[#101B2D] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Question Bank & Offline Update System
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono-nums mt-0.5">
              Bank Version: <strong className="text-slate-900 dark:text-white">{settings.bankVersion}</strong> ·{' '}
              Figures Stored: <strong className="text-slate-900 dark:text-white">{figuresCount}</strong>
            </p>
          </div>
          <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
            Strict Verbatim Preservation Active
          </span>
        </div>

        {/* Live Subject Counts */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
          {SUBJECT_CODES.map((code) => (
            <div
              key={code}
              className="rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 p-3"
            >
              <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                {code}
              </div>
              <div className="text-xl font-bold font-mono-nums text-slate-900 dark:text-white mt-0.5">
                {counts[code]}
              </div>
            </div>
          ))}
          <div className="col-span-2 sm:col-span-1 rounded-xl bg-[#0F294A] text-white p-3">
            <div className="text-xs text-blue-200">Total</div>
            <div className="text-xl font-bold font-mono-nums mt-0.5">{counts.total}</div>
          </div>
        </div>

        {/* Import Options */}
        <div className="space-y-4 pt-1">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                Default Subject (if not in file/filename)
              </label>
              <div className="grid grid-cols-4 gap-1.5">
                {SUBJECT_CODES.map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => setDefaultSubject(code)}
                    className={`min-h-[42px] rounded-xl text-xs font-bold border transition-colors ${
                      defaultSubject === code
                        ? 'bg-[#0F294A] text-white border-[#0F294A] dark:bg-orange-600 dark:border-orange-600'
                        : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {code}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                Duplicate Handling (Subject + Original QID)
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setOverwriteDuplicates(false)}
                  className={`min-h-[42px] px-2 rounded-xl text-xs font-semibold border transition-colors ${
                    !overwriteDuplicates
                      ? 'bg-[#0F294A] text-white border-[#0F294A] dark:bg-orange-600 dark:border-orange-600'
                      : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  Skip Duplicates
                </button>
                <button
                  type="button"
                  onClick={() => setOverwriteDuplicates(true)}
                  className={`min-h-[42px] px-2 rounded-xl text-xs font-semibold border transition-colors ${
                    overwriteDuplicates
                      ? 'bg-[#0F294A] text-white border-[#0F294A] dark:bg-orange-600 dark:border-orange-600'
                      : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  Update Existing
                </button>
              </div>
            </div>
          </div>

          {/* Optional Previous Paper Tagging */}
          <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 p-3.5 space-y-3">
            <button
              type="button"
              onClick={() => setTagAsPaper((v) => !v)}
              className="w-full flex items-center justify-between text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-200"
            >
              <span>Tag imported questions as a Previous Year Paper</span>
              <span className="text-orange-600 dark:text-orange-400 font-bold">
                {tagAsPaper ? 'YES' : 'NO'}
              </span>
            </button>
            {tagAsPaper && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={paperTitle}
                  onChange={(e) => setPaperTitle(e.target.value)}
                  placeholder="Paper Title (e.g. AITT 2025 Set A)"
                  className="min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-white"
                />
                <input
                  type="text"
                  value={paperYear}
                  onChange={(e) => setPaperYear(e.target.value)}
                  placeholder="Year (e.g. 2025)"
                  className="min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-white"
                />
              </div>
            )}
          </div>

          {/* Upload Trigger & Export Package */}
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".csv,.xlsx,.xls,.json,.zip"
            onChange={handleFilesSelected}
            className="hidden"
          />

          <div className="flex flex-col sm:flex-row gap-3">
            <button
              type="button"
              disabled={importing}
              onClick={() => fileInputRef.current?.click()}
              className="flex-1 min-h-[48px] px-4 rounded-xl bg-orange-600 hover:bg-orange-500 disabled:opacity-50 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors"
            >
              <Upload className="w-4 h-4" />
              <span>
                {importing
                  ? 'Importing Offline Files...'
                  : 'Import CSV / XLSX / JSON / Figures ZIP / Update ZIP'}
              </span>
            </button>

            <button
              type="button"
              disabled={exporting || counts.total === 0}
              onClick={handleExportZip}
              className="min-h-[48px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 disabled:opacity-40 text-sm font-semibold flex items-center justify-center gap-2 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              <FileArchive className="w-4 h-4" />
              <span>{exporting ? 'Packaging...' : 'Export Update ZIP'}</span>
            </button>

            <button
              type="button"
              disabled={reloadingBuiltIn}
              onClick={handleReloadBuiltIn}
              className="min-h-[48px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 disabled:opacity-40 text-sm font-semibold flex items-center justify-center gap-2 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              <span>{reloadingBuiltIn ? 'Syncing...' : 'Sync Built-in Bank'}</span>
            </button>
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Supported: Blooket CSV (e.g. Welder_TT_2026_Blooket_Fixed.csv), Blooket XLSX (e.g. Welder_ES_Blooket_2026.xlsx), JSON question banks, Figures ZIPs (e.g. Welder_TT_Figures.zip, Welder_WCS_ED_Figures.zip), and Complete Offline Update ZIPs. Missing Question placeholders are excluded automatically. Existing exam history is always preserved.
          </p>
        </div>

        {/* Latest Import Summary */}
        {lastSummaries.length > 0 && (
          <div className="space-y-3 pt-2">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Import Summary
            </h3>
            {lastSummaries.map((sum, i) => (
              <div
                key={`${sum.fileName}_${i}`}
                className="rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 p-4 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-slate-900 dark:text-white truncate flex items-center gap-1.5">
                    <PackageCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span className="truncate">{sum.fileName}</span>
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-xs font-mono-nums">
                  <div className="p-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                    <div className="text-slate-500">Imported</div>
                    <div className="text-base font-bold text-emerald-600 dark:text-emerald-400">
                      {sum.imported}
                    </div>
                  </div>
                  <div className="p-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                    <div className="text-slate-500">Updated</div>
                    <div className="text-base font-bold text-blue-600 dark:text-blue-400">
                      {sum.updated}
                    </div>
                  </div>
                  <div className="p-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                    <div className="text-slate-500">Duplicate</div>
                    <div className="text-base font-bold text-slate-700 dark:text-slate-300">
                      {sum.duplicate}
                    </div>
                  </div>
                  <div className="p-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                    <div className="text-slate-500">Missing</div>
                    <div className="text-base font-bold text-orange-600 dark:text-orange-400">
                      {sum.missing}
                    </div>
                  </div>
                  <div className="p-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                    <div className="text-slate-500">Rejected</div>
                    <div className="text-base font-bold text-red-600 dark:text-red-400">
                      {sum.rejected}
                    </div>
                  </div>
                  <div className="p-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                    <div className="text-slate-500">Figures</div>
                    <div className="text-base font-bold text-[#0F294A] dark:text-blue-300">
                      {sum.figuresImported} ({sum.figuresLinked} linked)
                    </div>
                  </div>
                </div>
                {sum.errors.length > 0 && (
                  <div className="text-xs text-red-600 dark:text-red-400 space-y-0.5 pt-1">
                    {sum.errors.map((err, idx) => (
                      <div key={idx} className="flex items-start gap-1">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>{err}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Recent Imports Log */}
        {importHistory.length > 0 && (
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
            <div className="text-xs font-bold text-slate-600 dark:text-slate-400">
              Recent Import History
            </div>
            <div className="space-y-1.5 max-h-40 overflow-y-auto">
              {importHistory.slice(0, 6).map((h, idx) => (
                <div
                  key={`${h.timestamp}_${idx}`}
                  className="text-xs flex flex-wrap items-center justify-between gap-2 py-1.5 px-3 rounded-lg bg-slate-50 dark:bg-slate-900/50 text-slate-600 dark:text-slate-300"
                >
                  <span className="font-medium truncate max-w-[240px]">{h.fileName}</span>
                  <span className="font-mono-nums">
                    +{h.imported} Qs · {h.duplicate} dup · {h.missing} missing · {h.figuresImported} figs
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Clear Question Bank Only */}
        {counts.total > 0 && (
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Clearing the question bank keeps your exam results history safe.
            </span>
            {!confirmClearBank ? (
              <button
                type="button"
                onClick={() => setConfirmClearBank(true)}
                className="min-h-[40px] px-3.5 rounded-xl border border-red-300 dark:border-red-800 text-red-600 dark:text-red-400 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear Bank</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={async () => {
                  await onClearQuestionBank();
                  setConfirmClearBank(false);
                  setLastSummaries([]);
                }}
                className="min-h-[40px] px-3.5 rounded-xl bg-red-600 text-white text-xs font-bold shrink-0"
              >
                Confirm Clear Questions
              </button>
            )}
          </div>
        )}
      </section>

      {/* 2. Display & Language Preferences */}
      <section className="rounded-2xl bg-white dark:bg-[#101B2D] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-5">
        <h2 className="text-lg font-bold text-slate-900 dark:text-white">
          Display & Language Preferences
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {/* Theme */}
          <div className="space-y-2">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
              Color Theme
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onUpdateSettings({ ...settings, theme: 'light' })}
                className={`min-h-[44px] px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 ${
                  settings.theme === 'light'
                    ? 'bg-[#0F294A] text-white border-[#0F294A]'
                    : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                }`}
              >
                <Sun className="w-4 h-4" />
                <span>Light</span>
              </button>
              <button
                type="button"
                onClick={() => onUpdateSettings({ ...settings, theme: 'dark' })}
                className={`min-h-[44px] px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 ${
                  settings.theme === 'dark'
                    ? 'bg-orange-600 text-white border-orange-600'
                    : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                }`}
              >
                <Moon className="w-4 h-4" />
                <span>Dark</span>
              </button>
            </div>
          </div>

          {/* Default Language */}
          <div className="space-y-2">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
              Default Exam Language
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { v: 'both', l: 'GU+EN' },
                  { v: 'gu', l: 'ગુજરાતી' },
                  { v: 'en', l: 'English' },
                ] as Array<{ v: LanguageMode; l: string }>
              ).map((opt) => (
                <button
                  key={opt.v}
                  type="button"
                  onClick={() => onUpdateSettings({ ...settings, defaultLanguage: opt.v })}
                  className={`min-h-[44px] px-2 rounded-xl border text-xs font-semibold ${
                    settings.defaultLanguage === opt.v
                      ? 'bg-[#0F294A] text-white border-[#0F294A] dark:bg-orange-600 dark:border-orange-600'
                      : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {opt.l}
                </button>
              ))}
            </div>
          </div>

          {/* Gujarati Text Size */}
          <div className="space-y-2">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
              Gujarati Text Size
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { v: 'normal', l: 'Normal' },
                  { v: 'large', l: 'Large' },
                  { v: 'xlarge', l: 'XL' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.v}
                  type="button"
                  onClick={() => onUpdateSettings({ ...settings, gujaratiFontSize: opt.v })}
                  className={`min-h-[44px] px-2 rounded-xl border text-xs font-semibold ${
                    settings.gujaratiFontSize === opt.v
                      ? 'bg-[#0F294A] text-white border-[#0F294A] dark:bg-orange-600 dark:border-orange-600'
                      : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {opt.l}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 3. Configurable Full CBT Mock Test Pattern */}
      <section className="rounded-2xl bg-white dark:bg-[#101B2D] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Full CBT Mock Test Pattern
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Default: TT 38 · WCS 6 · ED 6 · ES 25 (75 Qs · 150 Marks · 120 Min · No Negative)
            </p>
          </div>
          <button
            type="button"
            onClick={handleResetPattern}
            className="min-h-[38px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 inline-flex items-center gap-1"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Default</span>
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {(['TT', 'WCS', 'ED', 'ES'] as SubjectCode[]).map((code) => (
            <div key={code} className="space-y-1">
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400">
                {SUBJECT_META[code].code} Qs
              </label>
              <input
                type="number"
                min={0}
                max={300}
                value={patternDraft.counts[code]}
                onChange={(e) =>
                  setPatternDraft((p) => ({
                    ...p,
                    counts: {
                      ...p.counts,
                      [code]: Math.max(0, parseInt(e.target.value, 10) || 0),
                    },
                  }))
                }
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono-nums text-sm text-slate-900 dark:text-white"
              />
            </div>
          ))}

          <div className="space-y-1">
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400">
              Duration (Min)
            </label>
            <input
              type="number"
              min={5}
              max={600}
              value={patternDraft.durationMinutes}
              onChange={(e) =>
                setPatternDraft((p) => ({
                  ...p,
                  durationMinutes: Math.max(5, parseInt(e.target.value, 10) || 120),
                }))
              }
              className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono-nums text-sm text-slate-900 dark:text-white"
            />
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400">
              Marks / Correct
            </label>
            <input
              type="number"
              min={1}
              max={10}
              value={patternDraft.marksPerCorrect}
              onChange={(e) =>
                setPatternDraft((p) => ({
                  ...p,
                  marksPerCorrect: Math.max(1, parseInt(e.target.value, 10) || 2),
                }))
              }
              className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono-nums text-sm text-slate-900 dark:text-white"
            />
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 pt-1">
          <span className="text-xs font-mono-nums text-slate-600 dark:text-slate-300">
            Total:{' '}
            {patternDraft.counts.TT +
              patternDraft.counts.WCS +
              patternDraft.counts.ED +
              patternDraft.counts.ES}{' '}
            Qs ·{' '}
            {(patternDraft.counts.TT +
              patternDraft.counts.WCS +
              patternDraft.counts.ED +
              patternDraft.counts.ES) *
              patternDraft.marksPerCorrect}{' '}
            Marks
          </span>
          <button
            type="button"
            onClick={handleSavePattern}
            className="min-h-[42px] px-5 rounded-xl bg-[#0F294A] hover:bg-blue-900 dark:bg-orange-600 dark:hover:bg-orange-500 text-white text-sm font-semibold inline-flex items-center gap-1.5"
          >
            {patternSavedMsg && <CheckCircle2 className="w-4 h-4" />}
            <span>{patternSavedMsg ? 'Saved' : 'Save Pattern'}</span>
          </button>
        </div>
      </section>

      {/* 4. Install Offline PWA */}
      {!isInstalled && (isInstallable || isIOS) && (
        <section className="rounded-2xl bg-white dark:bg-[#101B2D] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Install Offline App on Device
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              Install on your Android phone, iOS device, or desktop for instant offline launch without a browser bar.
            </p>
          </div>
          {isInstallable ? (
            <button
              type="button"
              onClick={install}
              className="min-h-[44px] px-5 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-sm font-semibold inline-flex items-center gap-2 shrink-0"
            >
              <Download className="w-4 h-4" />
              <span>Install App</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setShowIOSGuide(true)}
              className="min-h-[44px] px-5 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-sm font-semibold inline-flex items-center gap-2 shrink-0"
            >
              <Download className="w-4 h-4" />
              <span>How to Install on iOS</span>
            </button>
          )}
        </section>
      )}

      {/* Developer Info */}
      <section className="rounded-2xl bg-slate-100 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 p-5 text-center space-y-1">
        <p className="text-xs font-bold text-[#0F294A] dark:text-blue-300">
          100% FREE | 100% OFFLINE | NO ADS
        </p>
        <p className="text-sm font-semibold text-slate-900 dark:text-white">
          App Developer: Gaurav Dodiya (ITI PORBANDAR)
        </p>
      </section>

      {showIOSGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Install on iPhone / iPad
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Tap the <strong>Share</strong> icon in Safari and choose <strong>Add to Home Screen</strong>.
            </p>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="w-full min-h-[44px] rounded-xl bg-[#0F294A] text-white text-sm font-semibold"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
