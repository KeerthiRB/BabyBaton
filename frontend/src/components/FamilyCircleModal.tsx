import React, { useState } from 'react';
import { Check, Copy, Link2, Trash2, UserPlus, Users, X } from 'lucide-react';
import type { AllowedUser, CaregiverRole, DriveHubMeta } from '../types';
import { ConfirmDialog } from './ConfirmDialog';

interface FamilyCircleModalProps {
  open: boolean;
  hubMeta: DriveHubMeta;
  allowedUsers: AllowedUser[];
  currentUserEmail: string;
  onInviteCaregiver: (email: string, name: string, role: CaregiverRole) => Promise<void>;
  onRemoveCaregiver: (member: AllowedUser) => Promise<void>;
  onClose: () => void;
}

const ROLE_LABEL: Record<CaregiverRole, string> = {
  primary_parent: 'Primary Parent',
  partner: 'Partner',
  grandparent: 'Grandparent',
  helper: 'Care Helper',
};

export const FamilyCircleModal: React.FC<FamilyCircleModalProps> = ({
  open,
  hubMeta,
  allowedUsers,
  currentUserEmail,
  onInviteCaregiver,
  onRemoveCaregiver,
  onClose,
}) => {
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState<CaregiverRole>('partner');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [pendingInvite, setPendingInvite] = useState<{
    email: string;
    name: string;
    role: CaregiverRole;
  } | null>(null);
  const [pendingRemoval, setPendingRemoval] = useState<AllowedUser | null>(null);

  if (!open) return null;

  const inviteLink = `${window.location.origin}/?hub=${encodeURIComponent(hubMeta.hubFolderId)}`;

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(inviteLink);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setError('Could not copy automatically — select the invite link manually.');
    }
  };

  const requestInvite = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanedEmail = email.trim().toLowerCase();
    if (!cleanedEmail || !cleanedEmail.includes('@')) {
      setError('Please enter a valid Gmail or Google account address.');
      return;
    }
    if (allowedUsers.some((u) => u.email.toLowerCase() === cleanedEmail)) {
      setError('That caregiver is already part of your Family Circle.');
      return;
    }
    setPendingInvite({
      email: cleanedEmail,
      name: name.trim() || cleanedEmail.split('@')[0],
      role,
    });
  };

  const confirmInvite = async () => {
    if (!pendingInvite) return;
    setBusy(true);
    setError(null);
    try {
      await onInviteCaregiver(pendingInvite.email, pendingInvite.name, pendingInvite.role);
      setEmail('');
      setName('');
      setPendingInvite(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to share Family Hub.');
      setPendingInvite(null);
    } finally {
      setBusy(false);
    }
  };

  const confirmRemove = async () => {
    if (!pendingRemoval) return;
    setBusy(true);
    setError(null);
    try {
      await onRemoveCaregiver(pendingRemoval);
      setPendingRemoval(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove caregiver.');
      setPendingRemoval(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div
        className="fixed inset-0 z-40 flex items-end justify-center bg-ink/45 p-0 backdrop-blur-xs sm:items-center sm:p-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="family-circle-title"
      >
        <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-sand bg-white p-6 shadow-lifted sm:rounded-3xl">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-sage-soft text-sage">
                <Users className="h-5 w-5" />
              </div>
              <div>
                <h2 id="family-circle-title" className="font-display text-2xl font-semibold text-ink">
                  Family Circle
                </h2>
                <p className="text-xs text-ink-muted">
                  Share <span className="font-mono">{hubMeta.hubName}</span> directly via Google Drive.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Family Circle"
              className="rounded-full p-2 text-ink-muted hover:bg-oat"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {error && (
            <div
              role="alert"
              className="mt-4 rounded-2xl border border-red-200 bg-red-50 p-3 text-xs text-red-800"
            >
              {error}
            </div>
          )}

          {/* Shareable Invite Link */}
          <div className="mt-5 rounded-2xl border border-sand bg-linen p-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-ink">
              <Link2 className="h-3.5 w-3.5 text-terracotta" />
              <span>Family Invite Link</span>
            </div>
            <p className="mt-1 text-xs text-ink-muted">
              After adding a caregiver&apos;s Gmail below, send them this link so their phone loads your
              hub automatically.
            </p>
            <div className="mt-2.5 flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={inviteLink}
                className="flex-1 truncate rounded-xl border border-sand bg-white px-3 py-2 font-mono text-[11px] text-ink"
              />
              <button
                type="button"
                onClick={handleCopyLink}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-ink px-3.5 py-2 text-xs font-semibold text-white hover:bg-ink/90"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-sage-soft" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>

          {/* Current Caregivers */}
          <div className="mt-5 space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
              Authorized Caregivers ({allowedUsers.length})
            </h3>
            {allowedUsers.map((member) => {
              const isSelf = member.email.toLowerCase() === currentUserEmail.toLowerCase();
              const isOwner = member.role === 'primary_parent' || member.drive_permission_id === 'owner';
              return (
                <div
                  key={member.email}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-sand/80 bg-linen/70 p-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-ink">
                      {member.name} {isSelf ? '(You)' : ''}
                    </p>
                    <p className="truncate text-xs text-ink-muted">
                      {member.email} · {ROLE_LABEL[member.role]}
                    </p>
                  </div>
                  {!isOwner && !isSelf && (
                    <button
                      type="button"
                      onClick={() => setPendingRemoval(member)}
                      aria-label={`Remove ${member.name}`}
                      className="rounded-xl p-2 text-ink-muted transition hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {/* Invite Caregiver Form */}
          <form
            onSubmit={requestInvite}
            className="mt-5 space-y-3 rounded-2xl border border-sand bg-oat/40 p-4"
          >
            <p className="flex items-center gap-1.5 text-sm font-semibold text-ink">
              <UserPlus className="h-4 w-4 text-terracotta" />
              Invite Partner, Grandparent, or Helper
            </p>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Display name (e.g., Nani)"
                className="rounded-xl border border-sand bg-white px-3.5 py-2.5 text-sm outline-none focus:border-terracotta"
              />
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as CaregiverRole)}
                className="rounded-xl border border-sand bg-white px-3.5 py-2.5 text-sm outline-none focus:border-terracotta"
              >
                <option value="partner">Partner</option>
                <option value="grandparent">Grandparent</option>
                <option value="helper">Care Helper</option>
              </select>
            </div>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="caregiver@gmail.com"
              className="w-full rounded-xl border border-sand bg-white px-3.5 py-2.5 text-sm outline-none focus:border-terracotta"
            />
            <button
              type="submit"
              className="min-h-[46px] w-full rounded-xl bg-terracotta px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-terracotta-dark"
            >
              Share Hub Folder &amp; Add Caregiver
            </button>
          </form>
        </div>
      </div>

      {/* Mandatory Confirmation Modal before Drive Permissions API write */}
      <ConfirmDialog
        open={Boolean(pendingInvite)}
        title="Share Family Hub on Google Drive?"
        actionLabel="Grant Editor Access (Drive Permissions API)"
        targetLabel={
          pendingInvite
            ? `${pendingInvite.email} → ${hubMeta.hubName}`
            : ''
        }
        affectedCount={1}
        description="Google Drive will send an invite email and grant editor access to your BabyBaton_Family_Hub folder (including babybaton_data.json and care card photos) so they can log activities and check off tasks."
        confirmText="Share Folder"
        busy={busy}
        onConfirm={confirmInvite}
        onCancel={() => setPendingInvite(null)}
      />

      <ConfirmDialog
        open={Boolean(pendingRemoval)}
        title="Remove Caregiver Access?"
        actionLabel="Revoke Google Drive Folder Permission"
        targetLabel={
          pendingRemoval
            ? `${pendingRemoval.email} from ${hubMeta.hubName}`
            : ''
        }
        affectedCount={1}
        description="This removes the caregiver from allowed_users and revokes their Google Drive permission on BabyBaton_Family_Hub."
        confirmText="Remove Access"
        destructive
        busy={busy}
        onConfirm={confirmRemove}
        onCancel={() => setPendingRemoval(null)}
      />
    </>
  );
};
