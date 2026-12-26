import React, { useState } from 'react';
import { ArrowLeft, ArrowRight, Baby, Globe2, Hospital, Sparkles, Users } from 'lucide-react';
import type { FamilyProfile, FeedingPreference } from '../types';

interface SetupWizardProps {
  initialProfile?: FamilyProfile;
  busy: boolean;
  error: string | null;
  onComplete: (profile: FamilyProfile) => void;
  onCancel?: () => void;
}

const CITIZENSHIP_PRESETS = [
  'Indian citizens in USA on H-1B needing newborn US birth certificate, SSN, US passport & Indian OCI',
  'Delivering in India, planning international travel abroad in 3–6 months',
  'Local citizens delivering domestically (standard birth registration & insurance)',
  'Expat family in Europe/UK needing local birth registration & consular passport',
];

const HOUSEHOLD_PRESETS = [
  'Both parents at home + visiting grandparents helping with daytime feeds & meals',
  'Parents alternating night & day shifts together',
  'Parents + postpartum helper / nanny assisting during weekdays',
];

export const SetupWizard: React.FC<SetupWizardProps> = ({
  initialProfile,
  busy,
  error,
  onComplete,
  onCancel,
}) => {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [familyName, setFamilyName] = useState(initialProfile?.family_name || '');
  const [babyName, setBabyName] = useState(initialProfile?.baby_name || '');
  const [isBabyBorn, setIsBabyBorn] = useState(initialProfile?.is_baby_born ?? false);
  const [dueOrBirthDate, setDueOrBirthDate] = useState(
    initialProfile?.due_or_birth_date ||
      new Date(Date.now() + 21 * 86400 * 1000).toISOString().slice(0, 10)
  );
  const [feedingPreference, setFeedingPreference] = useState<FeedingPreference>(
    initialProfile?.feeding_preference || 'undecided'
  );
  const [deliveryCity, setDeliveryCity] = useState(initialProfile?.delivery_city || '');
  const [deliveryCountry, setDeliveryCountry] = useState(initialProfile?.delivery_country || '');
  const [deliveryHospital, setDeliveryHospital] = useState(initialProfile?.delivery_hospital || '');
  const [citizenshipContext, setCitizenshipContext] = useState(
    initialProfile?.citizenship_visa_context || ''
  );
  const [householdSetup, setHouseholdSetup] = useState(
    initialProfile?.household_care_setup || ''
  );

  const canStep1 = familyName.trim().length > 0 && dueOrBirthDate.length >= 8;
  const canStep2 = deliveryCity.trim().length > 0 && deliveryCountry.trim().length > 0;

  const submitProfile = () => {
    if (!canStep1 || !canStep2 || busy) return;
    onComplete({
      family_name: familyName.trim(),
      baby_name: babyName.trim(),
      due_or_birth_date: dueOrBirthDate,
      is_baby_born: isBabyBorn,
      delivery_hospital: deliveryHospital.trim(),
      delivery_city: deliveryCity.trim(),
      delivery_country: deliveryCountry.trim(),
      citizenship_visa_context: citizenshipContext.trim(),
      household_care_setup: householdSetup.trim(),
      feeding_preference: feedingPreference,
      ai_plan_source: 'gemini',
      ai_generated_at: null,
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (step === 1) {
      if (canStep1) setStep(2);
      return;
    }
    if (step === 2) {
      if (canStep2) setStep(3);
      return;
    }
    submitProfile();
  };

  const handleGoToStep = (target: 1 | 2 | 3) => {
    if (busy) return;
    if (target === 1) {
      setStep(1);
    } else if (target === 2 && canStep1) {
      setStep(2);
    } else if (target === 3 && canStep1 && canStep2) {
      setStep(3);
    }
  };

  return (
    <div className="mx-auto max-w-2xl px-4 py-8 sm:py-12">
      <div className="rounded-3xl border border-sand bg-white p-6 shadow-lifted sm:p-8">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <img src="/icons/icon-192.png" alt="" className="h-9 w-9 rounded-xl" />
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-terracotta">
                60-Second Setup · Step {step} of 3
              </p>
              <h1 className="font-display text-2xl font-semibold text-ink">
                Tailor your BabyBaton plan
              </h1>
            </div>
          </div>
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="rounded-full px-3 py-1.5 text-xs font-semibold text-ink-muted hover:bg-oat"
            >
              Cancel
            </button>
          )}
        </div>

        {/* Clickable Step Progress Bar */}
        <div className="mt-5 grid grid-cols-3 gap-2">
          {(
            [
              [1, '1. Family'],
              [2, '2. Location'],
              [3, '3. Context'],
            ] as const
          ).map(([n, label]) => {
            const enabled = n === 1 || (n === 2 && canStep1) || (n === 3 && canStep1 && canStep2);
            return (
              <button
                key={n}
                type="button"
                disabled={!enabled || busy}
                onClick={() => handleGoToStep(n)}
                className="group space-y-1.5 text-left disabled:cursor-not-allowed"
              >
                <div
                  className={`h-1.5 rounded-full transition-colors ${
                    n <= step ? 'bg-terracotta' : 'bg-sand group-hover:bg-terracotta/40'
                  }`}
                />
                <span
                  className={`block text-[11px] font-semibold ${
                    n === step ? 'text-terracotta' : 'text-ink-muted'
                  }`}
                >
                  {label}
                </span>
              </button>
            );
          })}
        </div>

        {error && (
          <div
            role="alert"
            className="mt-5 rounded-2xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-800"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-5">
          {step === 1 && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                <Baby className="h-4 w-4 text-terracotta" />
                <span>Family &amp; Milestone Details</span>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="family-name" className="block text-xs font-semibold text-ink-muted">
                    Family Hub Name *
                  </label>
                  <input
                    id="family-name"
                    type="text"
                    required
                    value={familyName}
                    onChange={(e) => setFamilyName(e.target.value)}
                    placeholder="e.g., Sharma Family"
                    className="mt-1.5 w-full rounded-xl border border-sand bg-linen px-3.5 py-3 text-sm text-ink outline-none focus:border-terracotta focus:bg-white"
                  />
                </div>
                <div>
                  <label htmlFor="baby-name" className="block text-xs font-semibold text-ink-muted">
                    Baby Name / Nickname (Optional)
                  </label>
                  <input
                    id="baby-name"
                    type="text"
                    value={babyName}
                    onChange={(e) => setBabyName(e.target.value)}
                    placeholder="e.g., Aarav or Baby Bean"
                    className="mt-1.5 w-full rounded-xl border border-sand bg-linen px-3.5 py-3 text-sm text-ink outline-none focus:border-terracotta focus:bg-white"
                  />
                </div>
              </div>

              <div>
                <span className="block text-xs font-semibold text-ink-muted">Current Stage</span>
                <div className="mt-1.5 grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setIsBabyBorn(false)}
                    className={`min-h-[46px] rounded-xl border px-4 py-2.5 text-sm font-semibold transition ${
                      !isBabyBorn
                        ? 'border-terracotta bg-terracotta-soft text-terracotta-dark'
                        : 'border-sand bg-linen text-ink-muted hover:bg-oat'
                    }`}
                  >
                    Expecting (Pre-Delivery)
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsBabyBorn(true)}
                    className={`min-h-[46px] rounded-xl border px-4 py-2.5 text-sm font-semibold transition ${
                      isBabyBorn
                        ? 'border-sage bg-sage-soft text-sage-dark'
                        : 'border-sand bg-linen text-ink-muted hover:bg-oat'
                    }`}
                  >
                    Baby Has Arrived
                  </button>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="due-date" className="block text-xs font-semibold text-ink-muted">
                    {isBabyBorn ? 'Date of Birth *' : 'Expected Due Date *'}
                  </label>
                  <input
                    id="due-date"
                    type="date"
                    required
                    value={dueOrBirthDate}
                    onChange={(e) => setDueOrBirthDate(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-sand bg-linen px-3.5 py-3 font-mono text-sm text-ink outline-none focus:border-terracotta focus:bg-white"
                  />
                </div>
                <div>
                  <label htmlFor="feeding-pref" className="block text-xs font-semibold text-ink-muted">
                    Feeding Plan
                  </label>
                  <select
                    id="feeding-pref"
                    value={feedingPreference}
                    onChange={(e) => setFeedingPreference(e.target.value as FeedingPreference)}
                    className="mt-1.5 w-full rounded-xl border border-sand bg-linen px-3.5 py-3 text-sm text-ink outline-none focus:border-terracotta focus:bg-white"
                  >
                    <option value="undecided">Deciding as we go</option>
                    <option value="breastfeeding">Breastfeeding / Pumping</option>
                    <option value="combo">Combination (Breast + Formula)</option>
                    <option value="formula">Formula Feeding</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                <Hospital className="h-4 w-4 text-terracotta" />
                <span>Delivery Location &amp; Hospital</span>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="delivery-city" className="block text-xs font-semibold text-ink-muted">
                    City / State *
                  </label>
                  <input
                    id="delivery-city"
                    type="text"
                    required
                    value={deliveryCity}
                    onChange={(e) => setDeliveryCity(e.target.value)}
                    placeholder="e.g., Mountain View, CA or Bengaluru"
                    className="mt-1.5 w-full rounded-xl border border-sand bg-linen px-3.5 py-3 text-sm text-ink outline-none focus:border-terracotta focus:bg-white"
                  />
                </div>
                <div>
                  <label htmlFor="delivery-country" className="block text-xs font-semibold text-ink-muted">
                    Country *
                  </label>
                  <input
                    id="delivery-country"
                    type="text"
                    required
                    value={deliveryCountry}
                    onChange={(e) => setDeliveryCountry(e.target.value)}
                    placeholder="e.g., United States or India"
                    className="mt-1.5 w-full rounded-xl border border-sand bg-linen px-3.5 py-3 text-sm text-ink outline-none focus:border-terracotta focus:bg-white"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="delivery-hospital" className="block text-xs font-semibold text-ink-muted">
                  Delivery Hospital / Birth Center (Optional)
                </label>
                <input
                  id="delivery-hospital"
                  type="text"
                  value={deliveryHospital}
                  onChange={(e) => setDeliveryHospital(e.target.value)}
                  placeholder="e.g., El Camino Health, Cloudnine Hospital"
                  className="mt-1.5 w-full rounded-xl border border-sand bg-linen px-3.5 py-3 text-sm text-ink outline-none focus:border-terracotta focus:bg-white"
                />
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-5">
              <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                  <Globe2 className="h-4 w-4 text-terracotta" />
                  <span>Nationality, Passport &amp; Visa Context (Optional)</span>
                </div>
                <p className="mt-1 text-xs text-ink-muted">
                  Helps BabyBaton build an exact post-birth legal &amp; travel document roadmap.
                </p>
                <textarea
                  rows={3}
                  value={citizenshipContext}
                  onChange={(e) => setCitizenshipContext(e.target.value)}
                  placeholder="e.g., Indian citizens in USA on H-1B needing newborn US passport & Indian OCI"
                  className="mt-2 w-full rounded-xl border border-sand bg-linen px-3.5 py-3 text-sm text-ink outline-none focus:border-terracotta focus:bg-white"
                />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {CITIZENSHIP_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setCitizenshipContext(preset)}
                      className="rounded-full border border-sand bg-oat/70 px-3 py-1 text-left text-[11px] font-medium text-ink transition hover:border-terracotta hover:bg-terracotta-soft"
                    >
                      {preset.length > 56 ? `${preset.slice(0, 56)}…` : preset}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                  <Users className="h-4 w-4 text-sage" />
                  <span>Household Caregivers &amp; Support (Optional)</span>
                </div>
                <textarea
                  rows={2}
                  value={householdSetup}
                  onChange={(e) => setHouseholdSetup(e.target.value)}
                  placeholder="e.g., Partner + maternal grandparents helping with daytime feeds & postpartum care"
                  className="mt-2 w-full rounded-xl border border-sand bg-linen px-3.5 py-3 text-sm text-ink outline-none focus:border-terracotta focus:bg-white"
                />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {HOUSEHOLD_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setHouseholdSetup(preset)}
                      className="rounded-full border border-sand bg-oat/70 px-3 py-1 text-left text-[11px] font-medium text-ink transition hover:border-sage hover:bg-sage-soft"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          <div className="flex items-center justify-between border-t border-sand/70 pt-5">
            {step > 1 ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-full border border-sand bg-white px-5 py-2.5 text-sm font-semibold text-ink transition hover:bg-oat"
              >
                <ArrowLeft className="h-4 w-4" />
                Back
              </button>
            ) : (
              <span />
            )}

            {step < 3 ? (
              <button
                key="wizard-next-btn"
                type="button"
                disabled={(step === 1 && !canStep1) || (step === 2 && !canStep2)}
                onClick={(e) => {
                  e.preventDefault();
                  setStep((s) => (s === 1 ? 2 : 3));
                }}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-full bg-terracotta px-6 py-2.5 text-sm font-semibold text-white transition hover:bg-terracotta-dark disabled:opacity-45"
              >
                Next
                <ArrowRight className="h-4 w-4" />
              </button>
            ) : (
              <button
                key="wizard-submit-btn"
                type="button"
                disabled={busy}
                onClick={submitProfile}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-full bg-terracotta px-6 py-2.5 text-sm font-semibold text-white shadow-card transition hover:bg-terracotta-dark disabled:opacity-60"
              >
                <Sparkles className="h-4 w-4" />
                {busy ? 'Generating your 4-stage plan…' : 'Generate Tailored Plan'}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};
