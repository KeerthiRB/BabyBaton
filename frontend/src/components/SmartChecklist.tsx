import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Circle,
  FileText,
  Globe2,
  Plus,
  RefreshCw,
  Sparkles,
  Users,
} from 'lucide-react';
import type {
  AskContext,
  ChecklistStage,
  ChecklistTask,
  DoctorHubData,
  FamilyProfile,
  StageKey,
} from '../types';
import { formatShortDate, formatShortTime, getFirstName } from '../services/defaults';
import { LaborGoNowCard } from './LaborGoNowCard';
import { PostBirthPaperworkTracker } from './PostBirthPaperworkTracker';

interface SmartChecklistProps {
  profile: FamilyProfile;
  stages: ChecklistStage[];
  doctorHub?: DoctorHubData;
  onUpdateDoctorHub?: (
    updater: (current: DoctorHubData) => DoctorHubData,
    toastText?: string
  ) => Promise<void>;
  onToggleTask: (stageKey: StageKey, taskId: string) => Promise<void>;
  onAddTask: (stageKey: StageKey, title: string, category: string, timeline: string) => Promise<void>;
  onUpdateTaskNote: (stageKey: StageKey, taskId: string, notes: string) => Promise<void>;
  onOpenWizardToRegenerate: () => void;
  onAskContext: (ctx: AskContext) => void;
}

const PRIORITY_STYLE = {
  essential: 'bg-terracotta-soft text-terracotta-dark',
  recommended: 'bg-sage-soft text-sage-dark',
  optional: 'bg-oat text-ink-muted',
} as const;

export const SmartChecklist: React.FC<SmartChecklistProps> = ({
  profile,
  stages,
  doctorHub,
  onUpdateDoctorHub,
  onToggleTask,
  onAddTask,
  onUpdateTaskNote,
  onOpenWizardToRegenerate,
  onAskContext,
}) => {
  const [activeKey, setActiveKey] = useState<StageKey>(
    profile.is_baby_born ? 'post_birth_docs' : 'pre_delivery'
  );
  const [addingTask, setAddingTask] = useState(false);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskCategory, setNewTaskCategory] = useState('Family Custom');
  const [newTaskTimeline, setNewTaskTimeline] = useState('');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');

  const activeStage = useMemo(
    () => stages.find((s) => s.stage_key === activeKey) || stages[0],
    [stages, activeKey]
  );

  const totalTasks = stages.reduce((acc, s) => acc + s.tasks.length, 0);
  const completedTasks = stages.reduce(
    (acc, s) => acc + s.tasks.filter((t) => t.completed).length,
    0
  );

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeStage || !newTaskTitle.trim()) return;
    await onAddTask(
      activeStage.stage_key,
      newTaskTitle.trim(),
      newTaskCategory.trim() || 'Custom',
      newTaskTimeline.trim() || activeStage.timeframe
    );
    setNewTaskTitle('');
    setNewTaskTimeline('');
    setAddingTask(false);
  };

  const openNoteEditor = (task: ChecklistTask) => {
    setEditingNoteId(task.id);
    setNoteDraft(task.notes || '');
  };

  const saveNote = async (stageKey: StageKey, taskId: string) => {
    await onUpdateTaskNote(stageKey, taskId, noteDraft.trim());
    setEditingNoteId(null);
  };

  if (!activeStage) return null;

  return (
    <section aria-labelledby="planner-heading" className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="planner-heading" className="font-display text-2xl font-semibold text-ink sm:text-3xl">
              Smart Pre-Delivery &amp; Legal Planner
            </h2>
            {profile.ai_plan_source === 'gemini' ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-sage/30 bg-sage-soft px-2.5 py-0.5 text-[11px] font-semibold text-sage-dark">
                <Sparkles className="h-3 w-3" />
                AI-Tailored Plan
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full border border-honey/35 bg-honey-soft px-2.5 py-0.5 text-[11px] font-semibold text-honey">
                Built-in Template · Regenerate for AI
              </span>
            )}
          </div>
          <p className="mt-0.5 text-sm text-ink-muted">
            Tailored for {profile.delivery_city}, {profile.delivery_country}
            {profile.delivery_hospital ? ` · ${profile.delivery_hospital}` : ''} ·{' '}
            <span className="font-mono font-medium text-ink">
              {completedTasks}/{totalTasks} done
            </span>
            {profile.ai_generated_at && (
              <span>
                {' · '}Updated {formatShortDate(profile.ai_generated_at)} at{' '}
                {formatShortTime(profile.ai_generated_at)}
              </span>
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenWizardToRegenerate}
          className="inline-flex min-h-[42px] items-center gap-2 rounded-full border border-sand bg-white px-4 py-2 text-xs font-semibold text-ink shadow-card transition hover:bg-oat"
        >
          <RefreshCw className="h-3.5 w-3.5 text-terracotta" />
          Edit Situation / Regenerate
        </button>
      </div>

      {/* Labor Go-Now Emergency Card (Pre-Delivery) */}
      {!profile.is_baby_born && doctorHub && onUpdateDoctorHub && (
        <LaborGoNowCard
          profile={profile}
          doctorHub={doctorHub}
          onUpdateDoctorHub={onUpdateDoctorHub}
        />
      )}

      {/* Saved Situation Context Summary */}
      <div className="grid gap-3 rounded-2xl border border-sand/80 bg-white/90 p-4 text-xs shadow-xs sm:grid-cols-2">
        <div className="flex items-start gap-2.5">
          <Globe2 className="mt-0.5 h-4 w-4 shrink-0 text-terracotta" />
          <div className="min-w-0">
            <p className="font-semibold text-ink">Nationality, Passport &amp; Visa Context</p>
            <p className="mt-0.5 leading-relaxed text-ink-muted">
              {profile.citizenship_visa_context
                ? profile.citizenship_visa_context
                : 'Not specified yet — click Edit Situation / Regenerate (Step 3) to tailor cross-border documents.'}
            </p>
          </div>
        </div>
        <div className="flex items-start gap-2.5">
          <Users className="mt-0.5 h-4 w-4 shrink-0 text-sage" />
          <div className="min-w-0">
            <p className="font-semibold text-ink">Household Caregivers &amp; Feeding Plan</p>
            <p className="mt-0.5 leading-relaxed text-ink-muted">
              {profile.household_care_setup
                ? profile.household_care_setup
                : 'Parents managing care together'}
              {' · '}
              <span className="capitalize font-medium text-ink">
                {profile.feeding_preference} feeding
              </span>
            </p>
          </div>
        </div>
      </div>

      {/* Stage Selector Pills */}
      <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        {stages.map((stage, idx) => {
          const done = stage.tasks.filter((t) => t.completed).length;
          const total = stage.tasks.length;
          const pct = total > 0 ? Math.round((done / total) * 100) : 0;
          const isActive = stage.stage_key === activeStage.stage_key;

          return (
            <button
              key={stage.id}
              type="button"
              onClick={() => setActiveKey(stage.stage_key)}
              className={`rounded-2xl border p-4 text-left transition ${
                isActive
                  ? 'border-terracotta bg-white shadow-lifted'
                  : 'border-sand/80 bg-white/75 hover:bg-white'
              }`}
            >
              <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                <span>Stage {idx + 1}</span>
                <span className="font-mono">
                  {done}/{total}
                </span>
              </div>
              <p className="mt-1 font-display text-base font-semibold text-ink">{stage.title}</p>
              <p className="mt-0.5 text-[11px] text-ink-muted">{stage.timeframe}</p>
              <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-oat">
                <div
                  className={`h-full rounded-full transition-all ${
                    pct === 100 ? 'bg-sage' : 'bg-terracotta'
                  }`}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </button>
          );
        })}
      </div>

      {/* Cross-Border Post-Birth Paperwork Dependency Tracker */}
      <PostBirthPaperworkTracker
        profile={profile}
        stages={stages}
        activeStageKey={activeStage.stage_key}
        onSelectStage={setActiveKey}
      />

      {/* Active Stage Detail Card */}
      <div className="rounded-3xl border border-sand bg-white p-5 shadow-card sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-sand/70 pb-4">
          <div>
            <span className="font-mono text-xs font-medium text-terracotta">
              {activeStage.timeframe}
            </span>
            <h3 className="font-display text-2xl font-semibold text-ink">{activeStage.title}</h3>
            <p className="mt-0.5 text-sm text-ink-muted">{activeStage.subtitle}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                onAskContext({
                  contextType: 'checklist_stage',
                  contextTitle: activeStage.title,
                  contextDetails: activeStage.subtitle,
                  suggestedPrompts:
                    activeStage.stage_key === 'post_birth_docs'
                      ? [
                          'What documents do I need before leaving the hospital for a newborn passport?',
                          'What order should we file birth certificate, insurance, passport, and visa/OCI?',
                        ]
                      : [
                          `What are the most commonly forgotten items for ${activeStage.title}?`,
                          `How can grandparents or helpers best pitch in during ${activeStage.title}?`,
                        ],
                })
              }
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-terracotta-soft px-4 py-2 text-xs font-semibold text-terracotta-dark transition hover:bg-terracotta hover:text-white"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Ask BabyBaton about this stage
            </button>
            <button
              type="button"
              onClick={() => setAddingTask((v) => !v)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-sand bg-linen px-4 py-2 text-xs font-semibold text-ink hover:bg-oat"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Task
            </button>
          </div>
        </div>

        {addingTask && (
          <form
            onSubmit={handleCreateTask}
            className="mt-4 space-y-3 rounded-2xl border border-sand bg-linen p-4"
          >
            <input
              type="text"
              required
              value={newTaskTitle}
              onChange={(e) => setNewTaskTitle(e.target.value)}
              placeholder="New task title (e.g., Book baby passport photo studio)"
              className="w-full rounded-xl border border-sand bg-white px-3.5 py-2.5 text-sm outline-none focus:border-terracotta"
            />
            <div className="grid gap-2 sm:grid-cols-2">
              <input
                type="text"
                value={newTaskCategory}
                onChange={(e) => setNewTaskCategory(e.target.value)}
                placeholder="Category"
                className="rounded-xl border border-sand bg-white px-3.5 py-2 text-xs outline-none focus:border-terracotta"
              />
              <input
                type="text"
                value={newTaskTimeline}
                onChange={(e) => setNewTaskTimeline(e.target.value)}
                placeholder="Suggested timing (optional)"
                className="rounded-xl border border-sand bg-white px-3.5 py-2 text-xs outline-none focus:border-terracotta"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAddingTask(false)}
                className="rounded-xl px-3.5 py-2 text-xs font-semibold text-ink-muted hover:bg-oat"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-terracotta px-4 py-2 text-xs font-semibold text-white hover:bg-terracotta-dark"
              >
                Save Task
              </button>
            </div>
          </form>
        )}

        <div className="mt-4 divide-y divide-sand/60">
          {activeStage.tasks.map((task) => (
            <div key={task.id} className="flex items-start gap-3.5 py-4 first:pt-2 last:pb-1">
              <button
                type="button"
                onClick={() => onToggleTask(activeStage.stage_key, task.id)}
                aria-label={task.completed ? `Mark "${task.title}" incomplete` : `Mark "${task.title}" complete`}
                className="mt-0.5 shrink-0 text-terracotta transition hover:scale-110"
              >
                {task.completed ? (
                  <CheckCircle2 className="h-6 w-6 text-sage" />
                ) : (
                  <Circle className="h-6 w-6 text-sand hover:text-terracotta" />
                )}
              </button>

              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h4
                    className={`text-sm font-semibold sm:text-base ${
                      task.completed ? 'text-ink-muted line-through' : 'text-ink'
                    }`}
                  >
                    {task.title}
                  </h4>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold capitalize ${
                      PRIORITY_STYLE[task.priority]
                    }`}
                  >
                    {task.priority}
                  </span>
                  <span className="rounded-full bg-linen px-2.5 py-0.5 text-[11px] font-medium text-ink-muted">
                    {task.category}
                  </span>
                </div>

                {task.description && (
                  <p className="text-sm leading-relaxed text-ink-muted">{task.description}</p>
                )}

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted">
                  {task.suggested_timeline && (
                    <span className="font-mono text-[11px] text-ink">
                      Timing: {task.suggested_timeline}
                    </span>
                  )}
                  {task.completed && task.completed_by_name && (
                    <span className="text-sage-dark">
                      Completed by {getFirstName(task.completed_by_name)}
                      {task.completed_at
                        ? ` · ${formatShortDate(task.completed_at)} at ${formatShortTime(task.completed_at)}`
                        : ''}
                    </span>
                  )}
                </div>

                {task.required_documents.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-ink">
                      <FileText className="h-3 w-3 text-terracotta" />
                      Documents:
                    </span>
                    {task.required_documents.map((doc) => (
                      <span
                        key={doc}
                        className="rounded-lg border border-sand bg-linen px-2 py-0.5 text-[11px] font-medium text-ink"
                      >
                        {doc}
                      </span>
                    ))}
                  </div>
                )}

                {editingNoteId === task.id ? (
                  <div className="flex items-center gap-2 pt-1">
                    <input
                      type="text"
                      value={noteDraft}
                      onChange={(e) => setNoteDraft(e.target.value)}
                      placeholder="Add confirmation number, office address, or note…"
                      className="flex-1 rounded-xl border border-sand bg-linen px-3 py-1.5 text-xs outline-none focus:border-terracotta focus:bg-white"
                    />
                    <button
                      type="button"
                      onClick={() => saveNote(activeStage.stage_key, task.id)}
                      className="rounded-lg bg-sage px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingNoteId(null)}
                      className="rounded-lg px-2 py-1.5 text-xs text-ink-muted hover:bg-oat"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    {task.notes && (
                      <span className="rounded-lg bg-oat/80 px-2.5 py-1 text-xs text-ink">
                        Note: {task.notes}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => openNoteEditor(task)}
                      className="text-xs font-semibold text-ink-muted hover:text-ink hover:underline"
                    >
                      {task.notes ? 'Edit note' : '+ Add note'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onAskContext({
                          contextType: 'checklist_task',
                          contextTitle: task.title,
                          contextDetails: `${task.description} Required docs: ${task.required_documents.join(', ') || 'None specified'}.`,
                          suggestedPrompts: [
                            `Walk me step-by-step through "${task.title}"`,
                            'What common mistakes delay this step?',
                          ],
                        })
                      }
                      className="inline-flex items-center gap-1 text-xs font-semibold text-terracotta hover:underline"
                    >
                      <Sparkles className="h-3 w-3" />
                      Ask AI
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};
