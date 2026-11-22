import React, { useMemo, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  ArrowUpRight,
  Calendar,
  FileArchive,
  FileDown,
  FileSpreadsheet,
  FileText,
  MapPin,
  Search,
} from 'lucide-react';
import { ConfirmDialog } from './ConfirmDialog';
import type {
  BookingRecord,
  EventRecord,
  ExpenseRecord,
  PdfRecord,
  PhotoRecord,
  TripRecord,
} from '../types/journal';

interface ArchivedTripsViewProps {
  archivedTrips: TripRecord[];
  activeTripClientId?: string | null;
  events: EventRecord[];
  bookings: BookingRecord[];
  expenses: ExpenseRecord[];
  photos: PhotoRecord[];
  pdfs: PdfRecord[];
  isAdmin: boolean;
  isOnline: boolean;
  onSelectTrip: (trip: TripRecord) => void;
  onOpenReport: (trip: TripRecord) => void;
  onExportCsv: (trip: TripRecord) => void;
  onExportPdf: (trip: TripRecord) => Promise<void> | void;
  onRestoreTrip: (trip: TripRecord) => Promise<void> | void;
  onDownloadBackupZip?: (tripClientId: string, title: string) => Promise<void> | void;
}

export const ArchivedTripsView: React.FC<ArchivedTripsViewProps> = ({
  archivedTrips,
  activeTripClientId = null,
  events,
  bookings,
  expenses,
  photos,
  pdfs,
  isAdmin,
  isOnline,
  onSelectTrip,
  onOpenReport,
  onExportCsv,
  onExportPdf,
  onRestoreTrip,
  onDownloadBackupZip,
}) => {
  const [query, setQuery] = useState('');
  const [busyClientId, setBusyClientId] = useState<string | null>(null);
  const [pendingRestoreTrip, setPendingRestoreTrip] = useState<TripRecord | null>(null);
  const [restoringBusy, setRestoringBusy] = useState(false);

  const statsByTripId = useMemo(() => {
    const map = new Map<
      string,
      { stops: number; stays: number; expenses: number; photos: number; pdfs: number }
    >();

    const eventTripMap = new Map<string, string>();
    const bookingTripMap = new Map<string, string>();

    for (const tr of archivedTrips) {
      map.set(tr.clientId, { stops: 0, stays: 0, expenses: 0, photos: 0, pdfs: 0 });
    }

    for (const ev of events) {
      eventTripMap.set(ev.clientId, ev.tripClientId);
      const entry = map.get(ev.tripClientId);
      if (entry) entry.stops += 1;
    }

    for (const bk of bookings) {
      bookingTripMap.set(bk.clientId, bk.tripClientId);
      const entry = map.get(bk.tripClientId);
      if (entry) entry.stays += 1;
    }

    for (const ex of expenses) {
      const entry = map.get(ex.tripClientId);
      if (entry) entry.expenses += 1;
    }

    for (const ph of photos) {
      const tripId =
        (ph.bookingClientId && bookingTripMap.get(ph.bookingClientId)) ||
        (ph.eventClientId && eventTripMap.get(ph.eventClientId)) ||
        '';
      const entry = tripId ? map.get(tripId) : undefined;
      if (entry) entry.photos += 1;
    }

    for (const pd of pdfs) {
      const tripId =
        (pd.bookingClientId && bookingTripMap.get(pd.bookingClientId)) ||
        (pd.eventClientId && eventTripMap.get(pd.eventClientId)) ||
        '';
      const entry = tripId ? map.get(tripId) : undefined;
      if (entry) entry.pdfs += 1;
    }

    return map;
  }, [archivedTrips, events, bookings, expenses, photos, pdfs]);

  const sortedAndFiltered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const sorted = [...archivedTrips].sort((a, b) => {
      const archivedCmp = (b.archivedAt || '').localeCompare(a.archivedAt || '');
      if (archivedCmp !== 0) return archivedCmp;
      return b.startDate.localeCompare(a.startDate);
    });
    if (!needle) return sorted;
    return sorted.filter((t) => {
      const haystack = [
        t.title,
        t.destination,
        t.description,
        t.ownerName || '',
        t.ownerEmail || '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(needle);
    });
  }, [archivedTrips, query]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-semibold text-slate-900">Archived Trips</h2>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            {archivedTrips.length}{' '}
            {archivedTrips.length === 1 ? 'archived trip' : 'archived trips'} · Hidden from the
            active trip dropdown. View full reports, export itineraries, or restore any trip you
            own back to active.
          </p>
        </div>

        {archivedTrips.length > 0 && (
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter archived trips..."
              aria-label="Filter archived trips"
              className="w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 py-2 text-xs text-slate-900 focus:border-teal-700 focus:outline-none min-h-[38px]"
            />
          </div>
        )}
      </div>

      {archivedTrips.length === 0 ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-10 text-center space-y-2.5">
          <div className="w-11 h-11 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center mx-auto">
            <Archive className="w-5 h-5" />
          </div>
          <h3 className="text-base font-semibold text-slate-900">No archived trips</h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
            When you archive a trip from the toolbar, it is tucked away here to keep your active
            trip dropdown focused while preserving every stop, stay, photo, PDF, and expense.
          </p>
        </section>
      ) : sortedAndFiltered.length === 0 ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          No archived trips match "{query}".
        </section>
      ) : (
        <div className="space-y-4">
          {sortedAndFiltered.map((trip) => {
            const stats = statsByTripId.get(trip.clientId) || {
              stops: 0,
              stays: 0,
              expenses: 0,
              photos: 0,
              pdfs: 0,
            };
            const isOwner = !trip.accessRole || trip.accessRole === 'owner';
            const busy = busyClientId === trip.clientId;
            const archivedLabel = trip.archivedAt
              ? new Date(trip.archivedAt).toLocaleDateString()
              : '';

            const isSelected = activeTripClientId === trip.clientId;

            return (
              <article
                key={trip.clientId}
                className={`rounded-2xl border bg-white p-5 sm:p-6 space-y-4 transition-colors ${
                  isSelected ? 'border-teal-600 ring-1 ring-teal-600/20' : 'border-slate-200'
                }`}
              >
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 tabular-nums">
                      <span className="font-semibold text-amber-700">
                        Archived{archivedLabel ? ` ${archivedLabel}` : ''}
                      </span>
                      {isSelected && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-teal-700">Selected</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5 text-slate-400" />
                        {trip.startDate} – {trip.endDate}
                      </span>
                      {trip.destination && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 text-slate-700 font-medium">
                            <MapPin className="w-3.5 h-3.5 text-teal-700" />
                            {trip.destination}
                          </span>
                        </>
                      )}
                      {!isOwner && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-teal-800 font-medium">
                            Shared by {trip.ownerName || trip.ownerEmail || 'Owner'}
                          </span>
                        </>
                      )}
                    </div>

                    <h3 className="font-display text-xl font-semibold text-slate-900">
                      {trip.title}
                    </h3>

                    {trip.description.trim() && (
                      <p className="text-xs sm:text-sm text-slate-600 leading-relaxed line-clamp-2">
                        {trip.description}
                      </p>
                    )}

                    <p className="text-xs text-slate-500 tabular-nums pt-1">
                      {stats.stops} {stats.stops === 1 ? 'stop' : 'stops'} · {stats.stays}{' '}
                      {stats.stays === 1 ? 'stay' : 'stays'} · {stats.photos}{' '}
                      {stats.photos === 1 ? 'photo' : 'photos'} · {stats.pdfs}{' '}
                      {stats.pdfs === 1 ? 'PDF' : 'PDFs'} · {stats.expenses}{' '}
                      {stats.expenses === 1 ? 'expense' : 'expenses'}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap shrink-0">
                    <button
                      type="button"
                      onClick={() => onSelectTrip(trip)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold min-h-[38px] whitespace-nowrap transition-colors ${
                        isSelected
                          ? 'border-teal-700 bg-teal-50 text-teal-800 hover:bg-teal-100'
                          : 'border-teal-700/30 bg-white text-teal-800 hover:bg-teal-50'
                      }`}
                    >
                      <ArrowUpRight className="w-3.5 h-3.5" />
                      {isSelected ? 'Open Trip (Selected)' : 'Select & Open'}
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenReport(trip)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 min-h-[38px] whitespace-nowrap"
                    >
                      <FileText className="w-3.5 h-3.5 text-teal-700" />
                      View Report
                    </button>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setBusyClientId(trip.clientId);
                        try {
                          await onExportPdf(trip);
                        } finally {
                          setBusyClientId(null);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 min-h-[38px] whitespace-nowrap"
                    >
                      <FileDown className="w-3.5 h-3.5 text-teal-700" />
                      PDF
                    </button>

                    <button
                      type="button"
                      onClick={() => onExportCsv(trip)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 min-h-[38px] whitespace-nowrap"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5 text-teal-700" />
                      CSV
                    </button>

                    {isAdmin && onDownloadBackupZip && (
                      <button
                        type="button"
                        disabled={!isOnline || busy}
                        onClick={async () => {
                          setBusyClientId(trip.clientId);
                          try {
                            await onDownloadBackupZip(trip.clientId, trip.title);
                          } finally {
                            setBusyClientId(null);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50 min-h-[38px] whitespace-nowrap"
                        title="Admin only: download full backup ZIP archive"
                      >
                        <FileArchive className="w-3.5 h-3.5 text-amber-700" />
                        Backup ZIP
                      </button>
                    )}

                    {isOwner && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setPendingRestoreTrip(trip)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 min-h-[38px] whitespace-nowrap"
                      >
                        <ArchiveRestore className="w-3.5 h-3.5" />
                        Restore Trip
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingRestoreTrip)}
        title="Restore Trip to Active?"
        message={
          pendingRestoreTrip
            ? `Restore "${pendingRestoreTrip.title}" back to your active trips dropdown? You can archive it again at any time.`
            : ''
        }
        confirmLabel="Restore Trip"
        busy={restoringBusy}
        onCancel={() => {
          if (!restoringBusy) setPendingRestoreTrip(null);
        }}
        onConfirm={async () => {
          if (!pendingRestoreTrip) return;
          setRestoringBusy(true);
          try {
            await onRestoreTrip(pendingRestoreTrip);
            setPendingRestoreTrip(null);
          } finally {
            setRestoringBusy(false);
          }
        }}
      />
    </div>
  );
};
