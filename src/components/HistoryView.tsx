import React, { useState } from 'react';
import { Award, Eye, RotateCcw, Trash2 } from 'lucide-react';
import { formatTimeHMS } from '@/src/services/examEngine';
import type { AppScreen, ExamResult } from '@/src/types/cbt';

interface HistoryViewProps {
  results: ExamResult[];
  onNavigate: (screen: AppScreen) => void;
  onRetryWrong: (result: ExamResult) => void;
  onDeleteResult: (id: string) => void;
  onClearAllResults: () => void;
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  results,
  onNavigate,
  onRetryWrong,
  onDeleteResult,
  onClearAllResults,
}) => {
  const [confirmClear, setConfirmClear] = useState(false);

  return (
    <div className="max-w-4xl mx-auto px-4 pt-6 pb-24 md:pb-12 space-y-6">
      <div className="rounded-2xl bg-white dark:bg-[#101B2D] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="text-xs font-semibold text-orange-600 dark:text-orange-400">
            Device-Local Examination History
          </div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white mt-1">
            My Exam Results
          </h1>
          <p className="text-sm font-gujarati text-slate-600 dark:text-slate-300 mt-1">
            તમારા ઉપકરણ પર સંગ્રહિત તમામ પરીક્ષા પરિણામો
          </p>
        </div>

        {results.length > 0 && (
          <div className="shrink-0">
            {!confirmClear ? (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="min-h-[44px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Trash2 className="w-4 h-4" />
                <span>Clear All History</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  onClearAllResults();
                  setConfirmClear(false);
                }}
                className="min-h-[44px] px-4 rounded-xl bg-red-600 hover:bg-red-500 text-white text-sm font-semibold"
              >
                Confirm Delete All
              </button>
            )}
          </div>
        )}
      </div>

      {results.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-[#101B2D] border border-slate-200 dark:border-slate-800 p-8 text-center space-y-3">
          <Award className="w-10 h-10 text-slate-400 mx-auto" />
          <p className="text-base font-bold text-slate-900 dark:text-white">
            No Exam Results Saved Yet
          </p>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
            Complete a Mock Test, Subject Practice, or Custom Exam to view your detailed scorecard and answer review here.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {results.map((res) => (
            <div
              key={res.id}
              className="rounded-2xl bg-white dark:bg-[#101B2D] border border-slate-200 dark:border-slate-800 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="space-y-1 min-w-0">
                <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-nums">
                  {new Date(res.completedAt).toLocaleString()} ·{' '}
                  {res.examMode === 'practice' ? 'Practice' : 'Exam'} ·{' '}
                  {formatTimeHMS(res.timeTakenSeconds)}
                </div>
                <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate">
                  {res.title}
                </h2>
                <div className="text-sm font-mono-nums text-slate-700 dark:text-slate-300">
                  Score:{' '}
                  <strong className="text-[#0F294A] dark:text-orange-400">
                    {res.obtainedMarks}/{res.totalMarks} ({res.percentage}%)
                  </strong>{' '}
                  · Correct: <span className="text-emerald-600 dark:text-emerald-400">{res.correct}</span>{' '}
                  · Wrong: <span className="text-red-600 dark:text-red-400">{res.wrong}</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onNavigate({ name: 'result', resultId: res.id })}
                  className="min-h-[42px] px-3.5 rounded-xl bg-[#0F294A] hover:bg-blue-900 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Eye className="w-4 h-4" />
                  <span>Details</span>
                </button>

                {res.wrong > 0 && (
                  <button
                    type="button"
                    onClick={() => onRetryWrong(res)}
                    className="min-h-[42px] px-3.5 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>Retry Wrong</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onDeleteResult(res.id)}
                  aria-label="Delete result"
                  className="min-h-[42px] min-w-[42px] rounded-xl border border-slate-300 dark:border-slate-700 text-slate-500 hover:text-red-600 dark:text-slate-400 flex items-center justify-center"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
