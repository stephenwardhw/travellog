import React, { useCallback, useEffect, useState } from 'react';
import {
  Calendar,
  CalendarSync,
  Check,
  Copy,
  ExternalLink,
  RefreshCw,
  ShieldAlert,
  X,
} from 'lucide-react';
import { ConfirmDialog } from './ConfirmDialog';
import type { IcalSettings } from '../types/journal';

interface IcalSettingsModalProps {
  open: boolean;
  token: string;
  isOnline: boolean;
  onUnauthorized: () => void;
  onClose: () => void;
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
  const [savingScope, setSavingScope] = useState(false);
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

  if (!open) return null;

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const httpsFeedUrl = settings ? `${origin}${settings.feedPath}` : '';
  const webcalFeedUrl = httpsFeedUrl.replace(/^https?:\/\//i, 'webcal://');

  const handleToggleScope = async (includeArchived: boolean) => {
    if (!settings || savingScope || settings.includeArchived === includeArchived) return;
    setSavingScope(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/ical/settings', {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ includeArchived }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.feedPath) {
        throw new Error(data?.error || 'Failed to update calendar feed preference.');
      }
      setSettings(data as IcalSettings);
      setNotice(
        includeArchived
          ? 'Updated: feed now includes both active and archived trips.'
          : 'Updated: feed now includes active trips only.'
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to save calendar preference.');
    } finally {
      setSavingScope(false);
    }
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
      setNotice('Generated a new personal iCal link. Re-subscribe on your calendar apps with the new URL.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to reset calendar link.');
    } finally {
      setRegenerating(false);
    }
  };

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
              You appear offline. Connect to the internet to load or update your iCal subscription settings.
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
              {/* Trip Scope Setting */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-800">
                  Trips Included in Your Calendar Feed
                </label>
                <div className="grid sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={savingScope}
                    onClick={() => handleToggleScope(false)}
                    className={`rounded-xl border p-3.5 text-left transition-colors ${
                      !settings.includeArchived
                        ? 'border-teal-700 bg-teal-50/70 ring-1 ring-teal-700'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900">
                        Active trips only
                      </span>
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-teal-700">
                        Default
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">
                      Only current and upcoming active trips (owned or shared with you).
                    </p>
                  </button>

                  <button
                    type="button"
                    disabled={savingScope}
                    onClick={() => handleToggleScope(true)}
                    className={`rounded-xl border p-3.5 text-left transition-colors ${
                      settings.includeArchived
                        ? 'border-teal-700 bg-teal-50/70 ring-1 ring-teal-700'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900">
                        All trips
                      </span>
                      <span className="text-[10px] font-medium text-slate-500">
                        Includes archived
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">
                      Show every accessible trip, including trips you have archived.
                    </p>
                  </button>
                </div>
                <p className="text-[11px] text-slate-500">
                  Switching this option updates your existing subscription automatically—no need to re-add the link.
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
                <p className="font-semibold text-slate-800">
                  What syncs to your calendar
                </p>
                <ul className="list-disc pl-4 space-y-1 text-[11px] leading-relaxed">
                  <li>
                    <strong className="text-slate-800">Stays &amp; Accommodations:</strong> check-in to check-out span, confirmation number, confirmed/unconfirmed status, address, map links, and booking notes.
                  </li>
                  <li>
                    <strong className="text-slate-800">Itinerary Stops:</strong> date, scheduled time and stop duration, street address, Google Maps &amp; Apple Maps links, coordinates, logistics details, and journal notes.
                  </li>
                </ul>
                <div className="pt-2 border-t border-slate-200/80 text-[11px] text-slate-500 space-y-1">
                  <p>
                    <strong className="text-slate-700">iPhone / Mac:</strong> Tap “Subscribe in Calendar App” above, or copy the URL into Calendar → Add Subscription Calendar.
                  </p>
                  <p>
                    <strong className="text-slate-700">Google Calendar:</strong> On the web, click “+” next to Other calendars → From URL → paste your personal URL.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-2 text-[11px] text-slate-500">
                <ShieldAlert className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                <span>
                  This link is unique to your account and grants read-only calendar access to your trips. Treat it privately; reset the link anytime to revoke old URLs.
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
