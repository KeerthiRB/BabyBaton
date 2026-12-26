import React from 'react';
import { AlertTriangle, ShieldCheck, X } from 'lucide-react';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  actionLabel: string;
  targetLabel: string;
  affectedCount: number;
  description: string;
  confirmText?: string;
  cancelText?: string;
  destructive?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  actionLabel,
  targetLabel,
  affectedCount,
  description,
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  destructive = false,
  busy = false,
  onConfirm,
  onCancel,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/45 p-4 backdrop-blur-xs sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div className="w-full max-w-md rounded-3xl border border-sand bg-white p-6 shadow-lifted">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${
                destructive ? 'bg-red-50 text-red-600' : 'bg-sage-soft text-sage'
              }`}
            >
              {destructive ? <AlertTriangle className="h-5 w-5" /> : <ShieldCheck className="h-5 w-5" />}
            </div>
            <h2 id="confirm-dialog-title" className="font-display text-xl font-semibold text-ink">
              {title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            aria-label="Close confirmation dialog"
            className="rounded-full p-2 text-ink-muted transition hover:bg-oat hover:text-ink"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <p className="mt-3 text-sm leading-relaxed text-ink-muted">{description}</p>

        <dl className="mt-4 space-y-2 rounded-2xl border border-sand/80 bg-linen p-4 text-sm">
          <div className="flex justify-between gap-3">
            <dt className="text-ink-muted">Action</dt>
            <dd className="text-right font-semibold text-ink">{actionLabel}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-ink-muted">Target</dt>
            <dd className="truncate text-right font-medium text-ink">{targetLabel}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-ink-muted">Affected items</dt>
            <dd className="font-mono font-medium text-ink">{affectedCount}</dd>
          </div>
        </dl>

        <div className="mt-6 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="min-h-[48px] rounded-2xl border border-sand bg-white px-5 py-2.5 text-sm font-semibold text-ink transition hover:bg-oat disabled:opacity-50"
          >
            {cancelText}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={`min-h-[48px] rounded-2xl px-5 py-2.5 text-sm font-semibold text-white transition disabled:opacity-60 ${
              destructive
                ? 'bg-red-600 hover:bg-red-700'
                : 'bg-terracotta hover:bg-terracotta-dark'
            }`}
          >
            {busy ? 'Applying…' : confirmText}
          </button>
        </div>
      </div>
    </div>
  );
};
