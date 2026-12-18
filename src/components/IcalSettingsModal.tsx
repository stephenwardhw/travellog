import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CalendarSync,
  Check,
  CheckSquare,
  Copy,
  ExternalLink,
  RefreshCw,
  ShieldAlert,
  X,
} from 'lucide-react';
import { ConfirmDialog } from './ConfirmDialog';
import type { IcalAvailableTrip, IcalSettings } from '../types/journal';

interface IcalSettingsModalProps {
  open: boolean;
  token: string;
  isOnline: boolean;
  onUnauthorized: () => void;
  onClose: () => void;
}

function getEffectiveSelectedIds(settings: IcalSettings): string[] {
  if (settings.selectionMode === 'custom' && settings.selectedTripIds !== null) {
    const validIds = new Set(settings.availableTrips.map((t) => t.clientId));
    return settings.selectedTripIds.filter((id) => validIds.has(id));
  }
  if (settings.selectionMode === 'all' || settings.includeArchived) {
    return settings.availableTrips.map((t) => t.clientId);
  }
  return settings.availableTrips.filter((t) => !t.archivedAt).map((t) => t.clientId);
}

export const IcalSettingsModal: React.FC<IcalSettingsModalProps> = ({
  open,
  token,
  isOnline,
  onUnauthorized,
  onClose,
}) => {
  const [settings, setSettings] = useState<IcalSettings | null>(null);
  const [loading, setLoading] = useState(false);
  const [savingSelection, setSavingSelection] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [confirmRegenOpen, setConfirmRegenOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadSettings = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/ical/settings', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.feedPath) {
        throw new Error(data?.error || 'Unable to load calendar feed settings.');
      }
      setSettings(data as IcalSettings);
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load iCal subscription settings while offline.'
      );
    } finally {
      setLoading(false);
    }
  }, [token, onUnauthorized]);

  useEffect(() => {
    if (!open) return;
    setCopied(false);
    setNotice(null);
    setError(null);
    setConfirmRegenOpen(false);
    loadSettings();
  }, [open, loadSettings]);

  const effectiveSelectedIds = useMemo(
    () => (settings ? new Set(getEffectiveSelectedIds(settings)) : new Set<string>()),
    [settings]
  );

  const activeTrips = useMemo(
    () => (settings ? settings.availableTrips.filter((t) => !t.archivedAt) : []),
    [settings]
  );

  const archivedTrips = useMemo(
    () => (settings ? settings.availableTrips.filter((t) => Boolean(t.archivedAt)) : []),
    [settings]
  );

  if (!open) return null;

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const httpsFeedUrl = settings ? `${origin}${settings.feedPath}` : '';
  const webcalFeedUrl = httpsFeedUrl.replace(/^https?:\/\//i, 'webcal://');

  const patchSelection = async (
    payload: { mode: 'active' } | { mode: 'all' } | { selectedTripIds: string[] },
    successMessage: string
  ) => {
    if (!settings || savingSelection) return;
    setSavingSelection(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/ical/settings', {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.feedPath) {
        throw new Error(data?.error || 'Failed to update calendar feed selection.');
      }
      setSettings(data as IcalSettings);
      setNotice(successMessage);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to save calendar trip selection.');
    } finally {
      setSavingSelection(false);
    }
  };

  const handleToggleTrip = (trip: IcalAvailableTrip) => {
    if (!settings || savingSelection) return;
    const next = new Set(effectiveSelectedIds);
    if (next.has(trip.clientId)) {
      next.delete(trip.clientId);
    } else {
      next.add(trip.clientId);
    }
    const nextList = settings.availableTrips
      .map((t) => t.clientId)
      .filter((id) => next.has(id));

    patchSelection(
      { selectedTripIds: nextList },
      nextList.length === 0
        ? 'Updated: no trips selected for your calendar feed.'
        : `Updated: ${nextList.length} ${nextList.length === 1 ? 'trip' : 'trips'} selected for your calendar feed.`
    );
  };

  const handleSelectAllActive = () => {
    patchSelection(
      { mode: 'active' },
      activeTrips.length > 0
        ? `Selected all ${activeTrips.length} active ${activeTrips.length === 1 ? 'trip' : 'trips'}. New active trips will be included automatically.`
        : 'Set to active trips mode. New active trips will be included automatically.'
    );
  };

  const handleSelectAllTrips = () => {
    patchSelection(
      { mode: 'all' },
      `Selected all ${settings?.availableTrips.length || 0} trips (including archived).`
    );
  };

  const handleClearSelection = () => {
    patchSelection(
      { selectedTripIds: [] },
      'Cleared all trips from your calendar feed.'
    );
  };

  const handleCopyLink = async () => {
    if (!httpsFeedUrl) return;
    try {
      await navigator.clipboard.writeText(httpsFeedUrl);
      setCopied(true);
      setNotice('Copied personal iCal subscription link to clipboard.');
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setNotice('Select and copy the URL above manually.');
    }
  };

  const handleConfirmRegenerate = async () => {
    setRegenerating(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/ical/regenerate', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.feedPath) {
        throw new Error(data?.error || 'Failed to reset calendar subscription link.');
      }
      setSettings(data as IcalSettings);
      setConfirmRegenOpen(false);
      setCopied(false);
      setNotice(
        'Generated a new personal iCal link. Re-subscribe on your calendar apps with the new URL.'
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to reset calendar link.');
    } finally {
      setRegenerating(false);
    }
  };

  const renderTripRow = (trip: IcalAvailableTrip) => {
    const checked = effectiveSelectedIds.has(trip.clientId);
    const isArchived = Boolean(trip.archivedAt);
    const isShared = trip.accessRole !== 'owner';

    return (
      <label
        key={trip.clientId}
        className={`flex items-start gap-3 px-3.5 py-2.5 cursor-pointer transition-colors ${
          checked ? 'bg-teal-50/45 hover:bg-teal-50/75' : 'bg-white hover:bg-slate-50'
        } ${savingSelection ? 'opacity-70 pointer-events-none' : ''}`}
      >
        <input
          type="checkbox"
          checked={checked}
          disabled={savingSelection}
          onChange={() => handleToggleTrip(trip)}
          className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-700 accent-teal-700 focus:ring-teal-700 shrink-0"
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-semibold text-slate-900 truncate">
              {trip.title}
            </span>
            {isArchived && (
              <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 leading-none">
                Archived
              </span>
            )}
            {isShared && (
              <span className="rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 leading-none">
                Shared · {trip.accessRole === 'edit' ? 'Edit' : 'View'}
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-500 mt-0.5 truncate tabular-nums">
            {[trip.destination, `${trip.startDate} – ${trip.endDate}`]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
      </label>
    );
  };

  const totalTrips = settings?.availableTrips.length || 0;
  const selectedCount = effectiveSelectedIds.size;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="ical-modal-title"
        className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white shadow-xl overflow-hidden flex flex-col max-h-[90vh]"
      >
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-teal-50 border border-teal-100 flex items-center justify-center text-teal-700 shrink-0">
              <CalendarSync className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <h2
                id="ical-modal-title"
                className="font-display text-lg font-semibold text-slate-900 truncate"
              >
                Calendar Subscription (iCal)
              </h2>
              <p className="text-xs text-slate-500">
                Subscribe on iPhone, Android, Apple Calendar, or Google Calendar
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center shrink-0"
            aria-label="Close calendar subscription dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5 overflow-y-auto">
          {!isOnline && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
              You appear offline. Connect to the internet to load or update your iCal subscription
              settings.
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
              {error}
            </div>
          )}

          {notice && (
            <div className="rounded-xl border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs text-teal-900">
              {notice}
            </div>
          )}

          {loading ? (
            <div className="py-10 text-center text-xs text-slate-500">
              Loading your personal iCal feed...
            </div>
          ) : settings ? (
            <>
              {/* Trip Selection Checklist */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <label className="block text-xs font-semibold text-slate-800">
                    Trips Included in Your Calendar Feed
                  </label>
                  <span className="text-[11px] font-medium text-slate-500 tabular-nums">
                    {selectedCount} of {totalTrips} selected
                    {settings.selectionMode === 'active'
                      ? ' · Active trips (auto)'
                      : settings.selectionMode === 'all'
                      ? ' · All trips (auto)'
                      : ' · Custom'}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={savingSelection}
                    onClick={handleSelectAllActive}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors min-h-[34px] ${
                      settings.selectionMode === 'active'
                        ? 'border-teal-700 bg-teal-700 text-white'
                        : 'border-teal-200 bg-teal-50 text-teal-900 hover:bg-teal-100'
                    } disabled:opacity-60`}
                  >
                    <CheckSquare className="w-3.5 h-3.5 shrink-0" />
                    Select All Active Trips
                  </button>

                  {totalTrips > 0 && (
                    <button
                      type="button"
                      disabled={savingSelection}
                      onClick={handleSelectAllTrips}
                      className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors min-h-[34px] ${
                        settings.selectionMode === 'all'
                          ? 'border-slate-700 bg-slate-800 text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      } disabled:opacity-60`}
                    >
                      All Trips
                    </button>
                  )}

                  {selectedCount > 0 && (
                    <button
                      type="button"
                      disabled={savingSelection}
                      onClick={handleClearSelection}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-50 min-h-[34px] disabled:opacity-60"
                    >
                      Clear
                    </button>
                  )}
                </div>

                {totalTrips === 0 ? (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-5 text-center text-xs text-slate-500">
                    No trips available yet. Create or accept a shared trip to include it in your
                    calendar feed.
                  </div>
                ) : (
                  <div className="max-h-60 overflow-y-auto rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
                    {activeTrips.length > 0 && (
                      <>
                        {archivedTrips.length > 0 && (
                          <div className="bg-slate-50 px-3.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                            Active Trips ({activeTrips.length})
                          </div>
                        )}
                        {activeTrips.map(renderTripRow)}
                      </>
                    )}

                    {archivedTrips.length > 0 && (
                      <>
                        <div className="bg-slate-50 px-3.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                          Archived Trips ({archivedTrips.length})
                        </div>
                        {archivedTrips.map(renderTripRow)}
                      </>
                    )}
                  </div>
                )}

                <p className="text-[11px] text-slate-500">
                  Changes update your existing subscription link automatically—no need to re-add it
                  to your calendar app.
                  {settings.selectionMode === 'active'
                    ? ' Newly created active trips are included automatically.'
                    : settings.selectionMode === 'all'
                    ? ' All current and future accessible trips are included automatically.'
                    : ' Only the checked trips above will appear in your calendar feed.'}
                </p>
              </div>

              {/* Personal Subscription Link */}
              <div className="space-y-2.5 pt-2 border-t border-slate-100">
                <label
                  htmlFor="ical-feed-url"
                  className="block text-xs font-semibold text-slate-800"
                >
                  Your Personal Subscription URL
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    id="ical-feed-url"
                    type="text"
                    readOnly
                    value={httpsFeedUrl}
                    onFocus={(e) => e.currentTarget.select()}
                    className="flex-1 min-w-0 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2.5 font-mono text-xs text-slate-800 focus:border-teal-700 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleCopyLink}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap min-h-[42px]"
                  >
                    {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    {copied ? 'Copied' : 'Copy Link'}
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <a
                    href={webcalFeedUrl}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 min-h-[38px]"
                  >
                    <Calendar className="w-3.5 h-3.5 text-teal-700" />
                    Subscribe in Calendar App (webcal)
                    <ExternalLink className="w-3 h-3 text-slate-400" />
                  </a>

                  <button
                    type="button"
                    disabled={regenerating}
                    onClick={() => setConfirmRegenOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 hover:text-amber-700 hover:border-amber-200 hover:bg-amber-50 min-h-[38px]"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${regenerating ? 'animate-spin' : ''}`} />
                    Reset Secret Link
                  </button>
                </div>
              </div>

              {/* Included details + setup guide */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2.5 text-xs text-slate-600">
                <p className="font-semibold text-slate-800">What syncs to your calendar</p>
                <ul className="list-disc pl-4 space-y-1 text-[11px] leading-relaxed">
                  <li>
                    <strong className="text-slate-800">Stays &amp; Accommodations:</strong> check-in
                    to check-out span, confirmation number, confirmed/unconfirmed status, address,
                    map links, and booking notes.
                  </li>
                  <li>
                    <strong className="text-slate-800">Itinerary Stops:</strong> date, scheduled
                    time and stop duration, street address, Google Maps &amp; Apple Maps links,
                    coordinates, logistics details, and journal notes.
                  </li>
                </ul>
                <div className="pt-2 border-t border-slate-200/80 text-[11px] text-slate-500 space-y-1">
                  <p>
                    <strong className="text-slate-700">iPhone / Mac:</strong> Tap “Subscribe in
                    Calendar App” above, or copy the URL into Calendar → Add Subscription Calendar.
                  </p>
                  <p>
                    <strong className="text-slate-700">Google Calendar:</strong> On the web, click
                    “+” next to Other calendars → From URL → paste your personal URL.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-2 text-[11px] text-slate-500">
                <ShieldAlert className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                <span>
                  This link is unique to your account and grants read-only calendar access to your
                  selected trips. Treat it privately; reset the link anytime to revoke old URLs.
                </span>
              </div>
            </>
          ) : null}
        </div>

        <div className="px-6 py-3.5 border-t border-slate-100 bg-slate-50 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 min-h-[38px]"
          >
            Done
          </button>
        </div>
      </div>

      <ConfirmDialog
        open={confirmRegenOpen}
        title="Reset Personal Calendar Link?"
        message="Resetting generates a brand-new subscription URL and immediately disables your old link. Any calendar apps currently subscribed will stop updating until you re-add the new URL."
        confirmLabel="Reset Link"
        tone="amber"
        busy={regenerating}
        onCancel={() => {
          if (!regenerating) setConfirmRegenOpen(false);
        }}
        onConfirm={handleConfirmRegenerate}
      />
    </div>
  );
};
