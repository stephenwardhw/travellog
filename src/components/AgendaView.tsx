import React, { useEffect, useMemo, useState } from 'react';
import {
  BedDouble,
  CalendarPlus,
  CheckCircle2,
  CheckSquare,
  ChevronRight,
  Clock,
  FileText,
  Image as ImageIcon,
  MapPin,
  Minus,
  Navigation,
  Plus,
  X,
} from 'lucide-react';
import { formatDayShiftLabel, shiftIsoDate } from '../lib/dateShift';
import { ensureDisplayHtml, sanitizeHtml } from '../lib/htmlSanitizer';
import { computeEndTimeHHMM, formatDuration } from '../lib/timeUtils';
import { WeatherForecastStrip } from './WeatherForecastStrip';
import type {
  BookingRecord,
  EventRecord,
  PdfRecord,
  PhotoRecord,
  TripRecord,
  WeatherForecastResponse,
} from '../types/journal';

interface AgendaViewProps {
  trip: TripRecord | null;
  events: EventRecord[];
  bookings?: BookingRecord[];
  photosByEvent: Map<string, PhotoRecord[]>;
  photosByBooking?: Map<string, PhotoRecord[]>;
  pdfsByEvent: Map<string, PdfRecord[]>;
  pdfsByBooking?: Map<string, PdfRecord[]>;
  weather?: WeatherForecastResponse | null;
  weatherLoading?: boolean;
  weatherError?: string | null;
  isOnline?: boolean;
  canEdit: boolean;
  onRefreshWeather?: () => void;
  onEditTrip?: () => void;
  onSelectEvent: (event: EventRecord) => void;
  onSelectBooking?: (booking: BookingRecord) => void;
  onOpenPhoto: (photos: PhotoRecord[], index: number, title?: string) => void;
  onAddStop: (defaultDate?: string) => void;
  onAddBooking?: (defaultDate?: string) => void;
  onOpenCsvImport: () => void;
  onBulkShiftEvents?: (clientIds: string[], deltaDays: number) => Promise<void>;
}

const LocalThumb: React.FC<{
  photo: PhotoRecord;
  onClick?: (e: React.MouseEvent) => void;
}> = ({ photo, onClick }) => {
  const [url, setUrl] = useState<string | null>(null);
  const sourceBlob = photo.thumbBlob || photo.blob;

  useEffect(() => {
    if (!sourceBlob) {
      setUrl(null);
      return;
    }
    const objectUrl = URL.createObjectURL(sourceBlob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [sourceBlob]);

  if (!url) {
    return (
      <div className="w-12 h-12 rounded-lg border border-slate-200 bg-slate-100 flex items-center justify-center text-slate-400 shrink-0">
        <ImageIcon className="w-4 h-4" />
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`View full photo ${photo.filename}`}
      className="w-12 h-12 rounded-lg overflow-hidden border border-slate-200 shrink-0 cursor-zoom-in hover:ring-2 hover:ring-teal-700/40 transition-all"
    >
      <img
        src={url}
        alt={photo.caption || photo.filename}
        className="w-full h-full object-cover"
      />
    </button>
  );
};

function formatHeadingDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export const AgendaView: React.FC<AgendaViewProps> = ({
  trip,
  events,
  bookings = [],
  photosByEvent,
  photosByBooking = new Map<string, PhotoRecord[]>(),
  pdfsByEvent,
  pdfsByBooking = new Map<string, PdfRecord[]>(),
  weather = null,
  weatherLoading = false,
  weatherError = null,
  isOnline = true,
  canEdit,
  onRefreshWeather,
  onEditTrip,
  onSelectEvent,
  onSelectBooking,
  onOpenPhoto,
  onAddStop,
  onAddBooking,
  onOpenCsvImport,
  onBulkShiftEvents,
}) => {
  const [filter, setFilter] = useState<'upcoming' | 'all' | 'journaled'>('upcoming');
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [dayOffsetInput, setDayOffsetInput] = useState('0');
  const [isMovingSelected, setIsMovingSelected] = useState(false);
  const [moveError, setMoveError] = useState<string | null>(null);
  const todayIso = new Date().toISOString().slice(0, 10);

  // Reset bulk selection (always defaults to off) when switching trips or losing edit access
  useEffect(() => {
    setSelectionMode(false);
    setSelectedIds(new Set());
    setDayOffsetInput('0');
    setMoveError(null);
  }, [trip?.clientId, canEdit]);

  // Prune any selected IDs that no longer exist in this trip
  useEffect(() => {
    if (selectedIds.size === 0) return;
    const validIds = new Set(events.map((e) => e.clientId));
    let changed = false;
    const next = new Set<string>();
    for (const id of selectedIds) {
      if (validIds.has(id)) {
        next.add(id);
      } else {
        changed = true;
      }
    }
    if (changed) {
      setSelectedIds(next);
    }
  }, [events, selectedIds]);

  const parsedDayOffset = useMemo(() => {
    const trimmed = dayOffsetInput.trim();
    if (!/^[+-]?\d+$/.test(trimmed)) return null;
    const num = Number(trimmed);
    if (!Number.isSafeInteger(num) || Math.abs(num) > 3650) return null;
    return num;
  }, [dayOffsetInput]);

  const sortedEvents = useMemo(() => {
    const copy = [...events].sort((a, b) => {
      const d = a.eventDate.localeCompare(b.eventDate);
      if (d !== 0) return d;
      return (a.eventTime || '').localeCompare(b.eventTime || '');
    });
    if (filter === 'upcoming') {
      const upcoming = copy.filter((e) => e.eventDate >= todayIso);
      return upcoming.length > 0 ? upcoming : copy;
    }
    if (filter === 'journaled') {
      return copy.filter(
        (e) =>
          e.journalEntry.trim().length > 0 ||
          (photosByEvent.get(e.clientId)?.length || 0) > 0 ||
          (pdfsByEvent.get(e.clientId)?.length || 0) > 0
      );
    }
    return copy;
  }, [events, filter, todayIso, photosByEvent, pdfsByEvent]);

  const upcomingCount = useMemo(
    () => events.filter((e) => e.eventDate >= todayIso).length,
    [events, todayIso]
  );

  const sortedBookings = useMemo(
    () => [...bookings].sort((a, b) => a.checkInDate.localeCompare(b.checkInDate)),
    [bookings]
  );

  const grouped = useMemo(() => {
    const map = new Map<string, EventRecord[]>();
    for (const ev of sortedEvents) {
      const list = map.get(ev.eventDate) || [];
      list.push(ev);
      map.set(ev.eventDate, list);
    }
    return Array.from(map.entries());
  }, [sortedEvents]);

  const exitSelectionMode = () => {
    setSelectionMode(false);
    setSelectedIds(new Set());
    setDayOffsetInput('0');
    setMoveError(null);
  };

  const toggleEventSelection = (clientId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(clientId)) {
        next.delete(clientId);
      } else {
        next.add(clientId);
      }
      return next;
    });
    setMoveError(null);
  };

  const toggleDaySelection = (dayEvents: EventRecord[]) => {
    const allSelected = dayEvents.length > 0 && dayEvents.every((ev) => selectedIds.has(ev.clientId));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const ev of dayEvents) {
        if (allSelected) {
          next.delete(ev.clientId);
        } else {
          next.add(ev.clientId);
        }
      }
      return next;
    });
    setMoveError(null);
  };

  const selectAllVisible = () => {
    setSelectedIds(new Set(sortedEvents.map((ev) => ev.clientId)));
    setMoveError(null);
  };

  const stepDayOffset = (delta: number) => {
    const current = parsedDayOffset ?? 0;
    const next = Math.max(-3650, Math.min(3650, current + delta));
    setDayOffsetInput(String(next));
    setMoveError(null);
  };

  const handleConfirmBulkMove = async () => {
    if (!onBulkShiftEvents) return;
    if (selectedIds.size === 0) {
      setMoveError('Select at least one stop to move.');
      return;
    }
    if (parsedDayOffset === null || parsedDayOffset === 0) {
      setMoveError('Enter a non-zero number of days (e.g., 2 or -1).');
      return;
    }
    setIsMovingSelected(true);
    setMoveError(null);
    try {
      await onBulkShiftEvents(Array.from(selectedIds), parsedDayOffset);
      exitSelectionMode();
    } catch (err: unknown) {
      setMoveError(err instanceof Error ? err.message : 'Unable to move selected stops.');
    } finally {
      setIsMovingSelected(false);
    }
  };

  if (!trip) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center max-w-xl mx-auto mt-8">
        <h2 className="font-display text-2xl font-semibold text-slate-900">
          Start your first trip
        </h2>
        <p className="mt-2 text-sm text-slate-600">
          Create a trip or import an itinerary CSV to map stops, write daily journals, and attach
          offline photos and PDFs.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => onAddStop()}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 min-h-[44px]"
          >
            <Plus className="w-4 h-4" />
            New Trip & Stop
          </button>
          <button
            type="button"
            onClick={onOpenCsvImport}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 min-h-[44px]"
          >
            Import CSV Itinerary
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-semibold text-slate-900">
            Agenda
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            {events.length} total stops · {upcomingCount} upcoming
          </p>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setFilter('upcoming')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                filter === 'upcoming'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Upcoming
            </button>
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                filter === 'all'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All Stops
            </button>
            <button
              type="button"
              onClick={() => setFilter('journaled')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                filter === 'journaled'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              With Journal
            </button>
          </div>

          {canEdit && events.length > 0 && onBulkShiftEvents && (
            <button
              type="button"
              onClick={() => {
                if (selectionMode) {
                  exitSelectionMode();
                } else {
                  setSelectionMode(true);
                  setMoveError(null);
                }
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold whitespace-nowrap shrink-0 min-h-[40px] transition-colors ${
                selectionMode
                  ? 'border-teal-700 bg-teal-50 text-teal-800 hover:bg-teal-100'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <CheckSquare className="w-3.5 h-3.5" />
              {selectionMode ? 'Cancel Select' : 'Select Stops'}
            </button>
          )}

          {canEdit && onAddBooking && (
            <button
              type="button"
              onClick={() => onAddBooking(trip.startDate)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 whitespace-nowrap shrink-0 min-h-[40px]"
            >
              <BedDouble className="w-3.5 h-3.5" />
              Add Stay
            </button>
          )}

          {canEdit && (
            <button
              type="button"
              onClick={() => onAddStop(trip.startDate)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap shrink-0 min-h-[40px]"
            >
              <CalendarPlus className="w-3.5 h-3.5" />
              Add Stop
            </button>
          )}
        </div>
      </div>

      {selectionMode && canEdit && onBulkShiftEvents && (
        <div className="rounded-xl border border-teal-200 bg-teal-50/70 px-4 py-3.5 space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              <span className="font-semibold text-slate-900 tabular-nums">
                {selectedIds.size} {selectedIds.size === 1 ? 'stop' : 'stops'} selected
              </span>
              <span aria-hidden="true" className="text-slate-300">|</span>
              <button
                type="button"
                onClick={selectAllVisible}
                disabled={sortedEvents.length === 0}
                className="font-medium text-teal-800 hover:underline disabled:opacity-40"
              >
                Select shown ({sortedEvents.length})
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                disabled={selectedIds.size === 0}
                className="font-medium text-slate-600 hover:underline disabled:opacity-40"
              >
                Clear
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label
                htmlFor="bulk-shift-days-input"
                className="text-xs font-medium text-slate-700 whitespace-nowrap"
              >
                Move by
              </label>
              <div className="inline-flex items-center rounded-lg border border-slate-300 bg-white overflow-hidden">
                <button
                  type="button"
                  onClick={() => stepDayOffset(-1)}
                  aria-label="Decrease days by 1"
                  className="px-2.5 py-2 text-slate-600 hover:bg-slate-100 border-r border-slate-200"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <input
                  id="bulk-shift-days-input"
                  type="number"
                  step={1}
                  min={-3650}
                  max={3650}
                  value={dayOffsetInput}
                  onChange={(e) => {
                    setDayOffsetInput(e.target.value);
                    setMoveError(null);
                  }}
                  className="w-20 px-2 py-1.5 text-center text-xs font-semibold text-slate-900 tabular-nums focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => stepDayOffset(1)}
                  aria-label="Increase days by 1"
                  className="px-2.5 py-2 text-slate-600 hover:bg-slate-100 border-l border-slate-200"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
              <span className="text-xs text-slate-600">
                {parsedDayOffset !== null && Math.abs(parsedDayOffset) === 1 ? 'day' : 'days'}
              </span>

              <button
                type="button"
                onClick={handleConfirmBulkMove}
                disabled={
                  isMovingSelected ||
                  selectedIds.size === 0 ||
                  parsedDayOffset === null ||
                  parsedDayOffset === 0
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap min-h-[36px]"
              >
                {isMovingSelected
                  ? 'Moving...'
                  : parsedDayOffset && selectedIds.size > 0
                  ? `Move ${formatDayShiftLabel(parsedDayOffset)}`
                  : 'Move Selected'}
              </button>

              <button
                type="button"
                onClick={exitSelectionMode}
                aria-label="Exit selection mode"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 min-h-[36px]"
              >
                <X className="w-3.5 h-3.5" />
                Done
              </button>
            </div>
          </div>

          <p className="text-[11px] text-slate-600">
            Select stops below (or use a day&apos;s checkbox), enter a positive or negative number of days, and apply. You can undo the last move immediately afterward.
          </p>

          {moveError && (
            <p className="text-xs font-medium text-red-700">{moveError}</p>
          )}
        </div>
      )}

      <WeatherForecastStrip
        trip={trip}
        weather={weather}
        loading={weatherLoading}
        error={weatherError}
        canEdit={canEdit}
        isOnline={isOnline}
        onRefresh={() => onRefreshWeather?.()}
        onEditTrip={onEditTrip}
      />

      {(trip.startLocationName || trip.endLocationName) && (
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-slate-700">
            {trip.startLocationName && (
              <span className="inline-flex items-center gap-1.5">
                <span className="font-semibold text-emerald-700 uppercase text-[10px]">Start</span>
                <span className="font-medium text-slate-900">{trip.startLocationName}</span>
                {trip.startLatitude != null && trip.startLongitude != null && (
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                    ({trip.startLatitude.toFixed(3)}, {trip.startLongitude.toFixed(3)})
                  </span>
                )}
              </span>
            )}
            {trip.endLocationName && (
              <span className="inline-flex items-center gap-1.5">
                <span className="font-semibold text-red-700 uppercase text-[10px]">End</span>
                <span className="font-medium text-slate-900">{trip.endLocationName}</span>
                {trip.endLatitude != null && trip.endLongitude != null && (
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                    ({trip.endLatitude.toFixed(3)}, {trip.endLongitude.toFixed(3)})
                  </span>
                )}
              </span>
            )}
          </div>
          {canEdit && onEditTrip && (
            <button
              type="button"
              onClick={onEditTrip}
              className="text-xs font-medium text-teal-700 hover:underline inline-flex items-center gap-1"
            >
              <Navigation className="w-3 h-3" />
              Edit route
            </button>
          )}
        </div>
      )}

      {sortedBookings.length > 0 && (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between border-b border-slate-200 pb-2">
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
              <BedDouble className="w-4 h-4 text-indigo-700" />
              Accommodations &amp; Stays ({sortedBookings.length})
            </h3>
            {canEdit && onAddBooking && (
              <button
                type="button"
                onClick={() => onAddBooking(trip.startDate)}
                className="text-xs font-medium text-indigo-700 hover:text-indigo-800 whitespace-nowrap"
              >
                + Add Stay
              </button>
            )}
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {sortedBookings.map((bk) => {
              const isConfirmed = bk.status === 'confirmed';
              const bkPhotos = photosByBooking.get(bk.clientId) || [];
              const bkPdfs = pdfsByBooking.get(bk.clientId) || [];
              const sanitizedNotesHtml = sanitizeHtml(ensureDisplayHtml(bk.notes));
              return (
                <div
                  key={bk.clientId}
                  role="button"
                  tabIndex={0}
                  onClick={(e) => {
                    if ((e.target as HTMLElement).closest('a')) return;
                    onSelectBooking?.(bk);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectBooking?.(bk);
                    }
                  }}
                  className={`text-left rounded-xl border p-4 transition-colors space-y-1.5 cursor-pointer ${
                    isConfirmed
                      ? 'border-indigo-200 bg-white hover:bg-indigo-50/40'
                      : 'border-amber-200 border-dashed bg-amber-50/30 hover:bg-amber-50/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
                    <span className="font-medium text-slate-600">
                      {bk.checkInDate} – {bk.checkOutDate}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 font-semibold shrink-0 ${
                        isConfirmed ? 'text-indigo-700' : 'text-amber-700'
                      }`}
                    >
                      {isConfirmed ? (
                        <CheckCircle2 className="w-3 h-3" />
                      ) : (
                        <Clock className="w-3 h-3" />
                      )}
                      {isConfirmed ? 'Confirmed' : 'Unconfirmed'}
                    </span>
                  </div>
                  <h4 className="text-sm font-semibold text-slate-900 truncate">{bk.name}</h4>
                  {(bk.confirmationCode || bk.address || bkPhotos.length > 0 || bkPdfs.length > 0) && (
                    <p className="text-xs text-slate-500 truncate tabular-nums">
                      {[
                        bk.confirmationCode ? `#${bk.confirmationCode}` : '',
                        bk.address,
                        bkPhotos.length > 0
                          ? `${bkPhotos.length} ${bkPhotos.length === 1 ? 'photo' : 'photos'}`
                          : '',
                        bkPdfs.length > 0
                          ? `${bkPdfs.length} ${bkPdfs.length === 1 ? 'PDF' : 'PDFs'}`
                          : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}
                  {sanitizedNotesHtml && (
                    <div
                      className="text-xs text-slate-600 line-clamp-2 leading-relaxed [&_p]:inline [&_p+p]:ml-1.5 [&_ul]:inline [&_ol]:inline [&_li]:inline [&_a]:text-teal-700 [&_a]:underline"
                      dangerouslySetInnerHTML={{ __html: sanitizedNotesHtml }}
                    />
                  )}
                  {bkPhotos.length > 0 && (
                    <div className="flex items-center gap-2 pt-1">
                      {bkPhotos.slice(0, 3).map((photo, idx) => (
                        <LocalThumb
                          key={photo.clientId}
                          photo={photo}
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenPhoto(bkPhotos, idx, bk.name);
                          }}
                        />
                      ))}
                      {bkPhotos.length > 3 && (
                        <span className="text-[11px] font-medium text-slate-500 tabular-nums">
                          +{bkPhotos.length - 3}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {events.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
          <h3 className="font-display text-lg font-semibold text-slate-900">
            No stops planned for {trip.title}
          </h3>
          <p className="mt-1.5 text-sm text-slate-600 max-w-md mx-auto">
            {canEdit
              ? 'Add your first stop manually or import a CSV itinerary with dates, locations, and coordinates.'
              : 'This shared trip does not have any itinerary stops yet.'}
          </p>
          {canEdit && (
            <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => onAddStop(trip.startDate)}
                className="rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 min-h-[44px]"
              >
                Add First Stop
              </button>
              <button
                type="button"
                onClick={onOpenCsvImport}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 min-h-[44px]"
              >
                Import CSV
              </button>
            </div>
          )}
        </div>
      ) : grouped.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
          No stops match this filter yet.
        </div>
      ) : (
        <div className="space-y-6">
          {grouped.map(([dateStr, dayEvents]) => {
            const isPast = dateStr < todayIso;
            return (
              <section key={dateStr} className="space-y-2.5">
                <div className="flex items-center justify-between border-b border-slate-200 pb-2 gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {selectionMode && canEdit && (
                      <input
                        type="checkbox"
                        checked={
                          dayEvents.length > 0 &&
                          dayEvents.every((ev) => selectedIds.has(ev.clientId))
                        }
                        onChange={() => toggleDaySelection(dayEvents)}
                        aria-label={`Select all stops on ${formatHeadingDate(dateStr)}`}
                        className="w-4 h-4 rounded border-slate-300 accent-teal-700 cursor-pointer shrink-0"
                      />
                    )}
                    <h3 className="text-sm font-semibold text-slate-900 tabular-nums">
                      {formatHeadingDate(dateStr)}
                      {dateStr === todayIso && (
                        <span className="ml-2 text-xs font-medium text-teal-700">· Today</span>
                      )}
                      {isPast && (
                        <span className="ml-2 text-xs font-normal text-slate-400">· Past</span>
                      )}
                    </h3>
                  </div>
                  {canEdit && !selectionMode && (
                    <button
                      type="button"
                      onClick={() => onAddStop(dateStr)}
                      className="text-xs font-medium text-teal-700 hover:text-teal-800 whitespace-nowrap"
                    >
                      + Add on this day
                    </button>
                  )}
                  {selectionMode && canEdit && (
                    <button
                      type="button"
                      onClick={() => toggleDaySelection(dayEvents)}
                      className="text-xs font-medium text-teal-700 hover:text-teal-800 whitespace-nowrap"
                    >
                      {dayEvents.every((ev) => selectedIds.has(ev.clientId))
                        ? 'Unselect day'
                        : 'Select day'}
                    </button>
                  )}
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white divide-y divide-slate-100 overflow-hidden">
                  {dayEvents.map((ev) => {
                    const evPhotos = photosByEvent.get(ev.clientId) || [];
                    const evPdfs = pdfsByEvent.get(ev.clientId) || [];
                    const hasPending =
                      ev.syncStatus === 'pending' ||
                      evPhotos.some((p) => p.syncStatus === 'pending') ||
                      evPdfs.some((p) => p.syncStatus === 'pending');

                    const isSelected = selectionMode && selectedIds.has(ev.clientId);
                    const previewDate =
                      isSelected && parsedDayOffset !== null && parsedDayOffset !== 0
                        ? shiftIsoDate(ev.eventDate, parsedDayOffset)
                        : null;

                    return (
                      <div
                        key={ev.clientId}
                        role={selectionMode ? 'checkbox' : 'button'}
                        aria-checked={selectionMode ? isSelected : undefined}
                        tabIndex={0}
                        onClick={(e) => {
                          if ((e.target as HTMLElement).closest('a, input, button')) return;
                          if (selectionMode && canEdit) {
                            toggleEventSelection(ev.clientId);
                            return;
                          }
                          onSelectEvent(ev);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            if (selectionMode && canEdit) {
                              toggleEventSelection(ev.clientId);
                              return;
                            }
                            onSelectEvent(ev);
                          }
                        }}
                        className={`w-full text-left p-4 sm:p-5 transition-colors flex items-start justify-between gap-4 min-h-[64px] cursor-pointer ${
                          isSelected
                            ? 'bg-teal-50/70 hover:bg-teal-50'
                            : 'hover:bg-slate-50/80'
                        }`}
                      >
                        {selectionMode && canEdit && (
                          <div className="pt-0.5 shrink-0">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleEventSelection(ev.clientId)}
                              aria-label={`Select stop ${ev.location}`}
                              className="w-4 h-4 rounded border-slate-300 accent-teal-700 cursor-pointer"
                            />
                          </div>
                        )}
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex items-center gap-2 text-xs text-slate-500 tabular-nums flex-wrap">
                            <span>
                              {(() => {
                                const dur = formatDuration(ev.durationMinutes);
                                if (!dur) return ev.eventTime || 'All day';
                                if (ev.eventTime) {
                                  const end = computeEndTimeHHMM(ev.eventTime, ev.durationMinutes!);
                                  return end
                                    ? `${ev.eventTime}–${end.endTime}${end.dayOffset > 0 ? ` (+${end.dayOffset}d)` : ''} · ${dur}`
                                    : `${ev.eventTime} · ${dur}`;
                                }
                                return `All day · ${dur}`;
                              })()}
                            </span>
                            {ev.latitude !== null && ev.longitude !== null && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1 font-mono text-[11px]">
                                  <MapPin className="w-3 h-3 text-teal-700" />
                                  {ev.latitude.toFixed(4)}, {ev.longitude.toFixed(4)}
                                </span>
                              </>
                            )}
                            {evPhotos.length > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1">
                                  <ImageIcon className="w-3 h-3 text-slate-400" />
                                  {evPhotos.length} {evPhotos.length === 1 ? 'photo' : 'photos'}
                                </span>
                              </>
                            )}
                            {evPdfs.length > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1">
                                  <FileText className="w-3 h-3 text-slate-400" />
                                  {evPdfs.length} {evPdfs.length === 1 ? 'PDF' : 'PDFs'}
                                </span>
                              </>
                            )}
                            {hasPending && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-amber-700 font-medium">
                                  Queued for Wi-Fi sync
                                </span>
                              </>
                            )}
                            {previewDate && previewDate !== ev.eventDate && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-semibold text-teal-800">
                                  → {previewDate}
                                </span>
                              </>
                            )}
                          </div>

                          <h4 className="text-base font-semibold text-slate-900 truncate">
                            {ev.location}
                          </h4>

                          {ev.address && (
                            <p className="text-xs text-slate-500 truncate">{ev.address}</p>
                          )}

                          {(ev.journalEntry.trim() || ev.details.trim()) && (
                            <div
                              className="text-sm text-slate-600 line-clamp-2 leading-relaxed [&_p]:inline [&_p+p]:ml-1.5 [&_ul]:inline [&_ol]:inline [&_li]:inline [&_li+li]:before:content-['·_'] [&_a]:text-teal-700 [&_a]:underline"
                              dangerouslySetInnerHTML={{
                                __html: sanitizeHtml(
                                  ensureDisplayHtml(
                                    ev.journalEntry.trim() ? ev.journalEntry : ev.details
                                  )
                                ),
                              }}
                            />
                          )}

                          {evPhotos.length > 0 && (
                            <div className="flex items-center gap-2 pt-1.5">
                              {evPhotos.slice(0, 4).map((photo, idx) => (
                                <LocalThumb
                                  key={photo.clientId}
                                  photo={photo}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onOpenPhoto(evPhotos, idx, ev.location);
                                  }}
                                />
                              ))}
                              {evPhotos.length > 4 && (
                                <span className="text-xs font-medium text-slate-500 pl-1 tabular-nums">
                                  +{evPhotos.length - 4} more
                                </span>
                              )}
                            </div>
                          )}
                        </div>

                        {!selectionMode && (
                          <ChevronRight className="w-5 h-5 text-slate-400 shrink-0 mt-1" />
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
};
