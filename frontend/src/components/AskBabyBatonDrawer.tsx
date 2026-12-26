import React, { useEffect, useState } from 'react';
import { FileCheck2, Info, Send, Sparkles, X } from 'lucide-react';
import type { AskApiResponse, AskContext, FamilyProfile } from '../types';
import { askBabyBatonApi } from '../services/apiClient';

interface AskBabyBatonDrawerProps {
  open: boolean;
  profile: FamilyProfile;
  context: AskContext;
  onClose: () => void;
}

const DEFAULT_PROMPTS = [
  'What documents do I need before leaving the hospital for a newborn passport?',
  'What should we pack in our delivery day hospital bags?',
  'How should parents and grandparents split night & daytime newborn care?',
];

export const AskBabyBatonDrawer: React.FC<AskBabyBatonDrawerProps> = ({
  open,
  profile,
  context,
  onClose,
}) => {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<Array<{ q: string; res: AskApiResponse }>>([]);

  useEffect(() => {
    setError(null);
  }, [context, open]);

  if (!open) return null;

  const prompts =
    context.suggestedPrompts && context.suggestedPrompts.length > 0
      ? context.suggestedPrompts
      : DEFAULT_PROMPTS;

  const submitQuestion = async (qText: string) => {
    const trimmed = qText.trim();
    if (!trimmed || loading) return;
    setLoading(true);
    setError(null);
    setQuestion('');
    try {
      const res = await askBabyBatonApi(trimmed, profile, context);
      setHistory((prev) => [{ q: trimmed, res }, ...prev]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach Ask BabyBaton right now.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-ink/45 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ask-drawer-title"
    >
      <div className="flex h-full w-full max-w-lg flex-col bg-linen shadow-lifted">
        <header className="flex items-start justify-between gap-3 border-b border-sand bg-white px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-terracotta-soft text-terracotta">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h2 id="ask-drawer-title" className="font-display text-xl font-semibold text-ink">
                Ask BabyBaton
              </h2>
              <p className="text-xs text-ink-muted">
                Grounded in {profile.delivery_city}, {profile.delivery_country}
                {context.contextTitle ? ` · ${context.contextTitle}` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Ask BabyBaton"
            className="rounded-full p-2 text-ink-muted hover:bg-oat"
          >
            <X className="h-5 w-5" />
          </button>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* Medical & Legal Disclaimer Banner */}
          <div className="flex items-start gap-2.5 rounded-2xl border border-honey/30 bg-honey-soft p-3.5 text-xs leading-relaxed text-ink">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-honey" />
            <p>
              <strong>Informational guidance only:</strong> Medical tips are not a substitute for
              your pediatrician or OB-GYN. Always verify official passport, visa, and vital record
              requirements with local authorities.
            </p>
          </div>

          {/* Suggested Prompt Chips */}
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
              Quick Questions
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {prompts.map((p) => (
                <button
                  key={p}
                  type="button"
                  disabled={loading}
                  onClick={() => submitQuestion(p)}
                  className="rounded-2xl border border-sand bg-white px-3.5 py-2 text-left text-xs font-medium text-ink shadow-xs transition hover:border-terracotta hover:bg-terracotta-soft disabled:opacity-50"
                >
                  {p}
                </button>
              ))}
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-2xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-800"
            >
              {error}
            </div>
          )}

          {loading && (
            <div className="rounded-2xl border border-sand bg-white p-4 text-sm text-ink-muted">
              Thinking through your {profile.delivery_city} profile…
            </div>
          )}

          {/* Conversation Answers */}
          <div className="space-y-4">
            {history.map((item, idx) => (
              <article
                key={idx}
                className="space-y-3 rounded-3xl border border-sand bg-white p-5 shadow-card"
              >
                <p className="text-xs font-semibold uppercase tracking-wider text-terracotta">
                  You asked
                </p>
                <p className="text-sm font-semibold text-ink">{item.q}</p>
                <div className="border-t border-sand/60 pt-3">
                  <p className="whitespace-pre-line text-sm leading-relaxed text-ink">
                    {item.res.answer}
                  </p>
                </div>

                {item.res.key_takeaways.length > 0 && (
                  <div className="rounded-2xl bg-linen p-3.5">
                    <p className="text-xs font-semibold text-ink">Key Next Steps</p>
                    <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs leading-relaxed text-ink-muted">
                      {item.res.key_takeaways.map((tip) => (
                        <li key={tip}>{tip}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {item.res.suggested_documents.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-sage-dark">
                      <FileCheck2 className="h-3.5 w-3.5" />
                      Suggested Documents:
                    </span>
                    {item.res.suggested_documents.map((doc) => (
                      <span
                        key={doc}
                        className="rounded-lg bg-sage-soft px-2.5 py-1 text-[11px] font-medium text-sage-dark"
                      >
                        {doc}
                      </span>
                    ))}
                  </div>
                )}

                <p className="text-[11px] text-ink-muted">{item.res.disclaimer}</p>
              </article>
            ))}
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitQuestion(question);
          }}
          className="border-t border-sand bg-white p-4 pb-safe"
        >
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask about hospital prep, passports, or newborn care…"
              className="min-h-[48px] flex-1 rounded-2xl border border-sand bg-linen px-4 py-2.5 text-sm text-ink outline-none focus:border-terracotta focus:bg-white"
            />
            <button
              type="submit"
              disabled={loading || question.trim().length < 3}
              aria-label="Send question"
              className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-terracotta text-white transition hover:bg-terracotta-dark disabled:opacity-45"
            >
              <Send className="h-4 w-4" />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
