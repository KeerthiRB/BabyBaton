import React, { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Circle,
  Plane,
  ShieldCheck,
} from 'lucide-react';
import type { ChecklistStage, FamilyProfile, StageKey } from '../types';

interface PostBirthPaperworkTrackerProps {
  profile: FamilyProfile;
  stages: ChecklistStage[];
  activeStageKey: StageKey;
  onSelectStage: (stageKey: StageKey) => void;
}

interface PipelineStep {
  id: string;
  stepNum: number;
  label: string;
  timing: string;
  stageKey: StageKey;
  done: boolean;
  hint: string;
}

export const PostBirthPaperworkTracker: React.FC<PostBirthPaperworkTrackerProps> = ({
  profile,
  stages,
  activeStageKey,
  onSelectStage,
}) => {
  const ctxLower = (profile.citizenship_visa_context || '').toLowerCase();
  const isCrossBorder =
    ctxLower.includes('visa') ||
    ctxLower.includes('passport') ||
    ctxLower.includes('h1b') ||
    ctxLower.includes('h4') ||
    ctxLower.includes('oci') ||
    ctxLower.includes('usa') ||
    ctxLower.includes('return') ||
    activeStageKey === 'post_birth_docs';

  const steps: PipelineStep[] = useMemo(() => {
    const allTasks = stages.flatMap((s) =>
      s.tasks.map((t) => ({ ...t, stageKey: s.stage_key }))
    );

    const isDoneMatching = (keywords: string[]) => {
      const matched = allTasks.filter((t) =>
        keywords.some((k) => `${t.title} ${t.category}`.toLowerCase().includes(k))
      );
      return matched.length > 0 && matched.every((t) => t.completed);
    };

    return [
      {
        id: 'proof_of_birth',
        stepNum: 1,
        label: 'Hospital Proof & Spelling',
        timing: 'Days 0–3',
        stageKey: 'delivery_hospital',
        done: isDoneMatching(['birth registration', 'proof of birth', 'discharge summary']),
        hint: 'Match parent names letter-for-letter to passports before discharge',
      },
      {
        id: 'birth_cert',
        stepNum: 2,
        label: 'Municipal Birth Certificate',
        timing: 'Weeks 1–2',
        stageKey: 'post_birth_docs',
        done: isDoneMatching(['birth certificate', 'vital records']),
        hint: `Confirm ${profile.delivery_city || 'municipal'} CRS upload & collect attested copies`,
      },
      {
        id: 'passport',
        stepNum: 3,
        label: 'Newborn Passport',
        timing: 'Weeks 2–4',
        stageKey: 'post_birth_docs',
        done: isDoneMatching(['passport']),
        hint: 'Requires certified birth certificate + baby white-bg photo + both parents',
      },
      {
        id: 'visa',
        stepNum: 4,
        label: 'Dependent Visa / OCI',
        timing: 'Weeks 4–8',
        stageKey: 'post_birth_docs',
        done: isDoneMatching(['visa', 'oci', 'consular']),
        hint: 'Needs issued passport + marriage certificate + parents’ status docs',
      },
    ];
  }, [stages, profile.delivery_city]);

  if (!isCrossBorder) return null;

  const doneCount = steps.filter((s) => s.done).length;

  return (
    <section className="rounded-3xl border border-indigo-200/70 bg-gradient-to-br from-white via-indigo-50/35 to-linen p-4 shadow-card sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-100 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-indigo-800">
            <Plane className="h-3 w-3" />
            Post-Birth Paperwork Dependency Chain
          </span>
          <h3 className="mt-1.5 font-display text-lg font-semibold text-ink">
            Birth Certificate → Passport → Visa / Travel Sequence
          </h3>
        </div>
        <span className="rounded-full border border-indigo-200 bg-white px-2.5 py-1 font-mono text-xs font-semibold text-indigo-800">
          {doneCount}/{steps.length} milestones
        </span>
      </div>

      {/* 4-Step Sequential Pipeline */}
      <div className="mt-3.5 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {steps.map((step, idx) => (
          <button
            key={step.id}
            type="button"
            onClick={() => onSelectStage(step.stageKey)}
            className={`relative flex flex-col justify-between rounded-2xl border p-3 text-left transition ${
              step.done
                ? 'border-sage/40 bg-sage-soft/40'
                : activeStageKey === step.stageKey
                  ? 'border-indigo-300 bg-white shadow-xs'
                  : 'border-sand/80 bg-white/80 hover:border-indigo-200 hover:bg-white'
            }`}
          >
            <div>
              <div className="flex items-center justify-between gap-1">
                <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-indigo-700">
                  Step {step.stepNum} · {step.timing}
                </span>
                {step.done ? (
                  <CheckCircle2 className="h-4 w-4 text-sage" />
                ) : (
                  <Circle className="h-4 w-4 text-sand" />
                )}
              </div>
              <p className="mt-1 text-xs font-bold text-ink">{step.label}</p>
              <p className="mt-1 text-[11px] leading-snug text-ink-muted">{step.hint}</p>
            </div>
            {idx < steps.length - 1 && (
              <span className="mt-2 inline-flex items-center gap-0.5 text-[10px] font-semibold text-indigo-600 lg:hidden">
                Unlocks Step {step.stepNum + 1} <ArrowRight className="h-2.5 w-2.5" />
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Exact Spelling Verification Guard */}
      <div className="mt-3 flex flex-wrap items-start gap-2 rounded-2xl border border-amber-200/80 bg-amber-50/70 px-3.5 py-2.5 text-[11px] text-amber-950">
        {doneCount === steps.length ? (
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-sage" />
        ) : (
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
        )}
        <p className="leading-relaxed">
          <strong>Exact Name-Spelling Guard:</strong> Before signing the hospital birth worksheet,
          verify that <strong>Mother&apos;s name, Father&apos;s name, and Baby&apos;s full name</strong>{' '}
          match your passports letter-for-letter (including middle names / initials) to prevent
          multi-week passport or dependent visa delays.
        </p>
      </div>
    </section>
  );
};
