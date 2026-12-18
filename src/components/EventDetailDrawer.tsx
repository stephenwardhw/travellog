import React, { useEffect, useState } from 'react';
import {
  Camera,
  FileText,
  LocateFixed,
  MapPin,
  Maximize2,
  Search,
  Trash2,
  Upload,
  X,
  ExternalLink,
  HardDrive,
} from 'lucide-react';
import { extractPdfText } from '../lib/pdfExtractor';
import { sanitizeHtml } from '../lib/htmlSanitizer';
import { RichTextEditor } from './RichTextEditor';
import { MiniCartoMap } from './MiniCartoMap';
import { ConfirmDialog } from './ConfirmDialog';
import { TimeInputField } from './TimeInputField';
import {
  computeEndTimeHHMM,
  formatDuration,
  formatTimeForMode,
  getStoredTimeFormat,
  normalizeDurationMinutes,
} from '../lib/timeUtils';
import type { EventRecord, PdfRecord, PhotoRecord } from '../types/journal';

interface GeocodeCandidate {
  displayName: string;
  latitude: number;
  longitude: number;
  category?: string;
}

interface EventDetailDrawerProps {
  open: boolean;
  event: EventRecord | null;
  defaultDate?: string;
  defaultCoords?: { lat: number; lng: number } | null;
  photos: PhotoRecord[];
  pdfs: PdfRecord[];
  onClose: () => void;
  onSaveEvent: (
    data: {
      clientId?: string;
      eventDate: string;
      eventTime: string;
      durationMinutes: number | null;
      location: string;
      address: string;
      latitude: number | null;
      longitude: number | null;
      details: string;
      journalEntry: string;
    }
  ) => Promise<EventRecord>;
  onDeleteEvent: (clientId: string) => Promise<void>;
  onAddPhotos: (eventClientId: string, files: FileList) => Promise<void>;
  onDeletePhoto: (clientId: string) => Promise<void>;
  onAddPdfs: (
    eventClientId: string,
    items: Array<{ file: File; extractedText: string }>
  ) => Promise<void>;
  onDeletePdf: (clientId: string) => Promise<void>;
  onOpenPhoto: (photos: PhotoRecord[], index: number, title?: string) => void;
  readOnly?: boolean;
  ownerLabel?: string;
  authToken?: string;
}

const PhotoCard: React.FC<{
  photo: PhotoRecord;
  readOnly?: boolean;
  onOpen: () => void;
  onDelete: () => void;
}> = ({ photo, readOnly, onOpen, onDelete }) => {
  const [url, setUrl] = useState<string | null>(null);
  const displayBlob = photo.thumbBlob || photo.blob;

  useEffect(() => {
    if (!displayBlob) {
      setUrl(null);
      return;
    }
    const objUrl = URL.createObjectURL(displayBlob);
    setUrl(objUrl);
    return () => URL.revokeObjectURL(objUrl);
  }, [displayBlob]);

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 overflow-hidden flex flex-col">
      <div className="aspect-4/3 bg-slate-100 relative overflow-hidden">
        {url ? (
          <button
            type="button"
            onClick={onOpen}
            className="w-full h-full block group relative cursor-zoom-in focus:outline-none"
            aria-label={`View high-resolution ${photo.filename}`}
          >
            <img
              src={url}
              alt={photo.caption || photo.filename}
              className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-105"
            />
            <span className="absolute bottom-2 left-2 w-7 h-7 rounded-lg bg-slate-900/65 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
              <Maximize2 className="w-3.5 h-3.5" />
            </span>
          </button>
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center p-3 text-center text-xs text-slate-500">
            <HardDrive className="w-5 h-5 mb-1 text-slate-400" />
            <span>Waiting for Wi-Fi download</span>
          </div>
        )}
        {!readOnly && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDelete();
            }}
            className="absolute top-2 right-2 w-8 h-8 rounded-lg bg-slate-900/70 text-white flex items-center justify-center hover:bg-red-600 transition-colors"
            aria-label={`Delete ${photo.filename}`}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
      <div className="px-2.5 py-2 flex items-center justify-between gap-2 text-[11px] text-slate-600">
        <span className="truncate">{photo.filename}</span>
        <span className="shrink-0 tabular-nums text-slate-400">
          {photo.syncStatus === 'pending' ? 'Queued' : 'Synced'}
        </span>
      </div>
    </div>
  );
};

export const EventDetailDrawer: React.FC<EventDetailDrawerProps> = ({
  open,
  event,
  defaultDate,
  defaultCoords,
  photos,
  pdfs,
  onClose,
  onSaveEvent,
  onDeleteEvent,
  onAddPhotos,
  onDeletePhoto,
  onAddPdfs,
  onDeletePdf,
  onOpenPhoto,
  readOnly = false,
  ownerLabel,
  authToken,
}) => {
  const today = new Date().toISOString().slice(0, 10);
  const [location, setLocation] = useState('');
  const [address, setAddress] = useState('');
  const [eventDate, setEventDate] = useState(today);
  const [eventTime, setEventTime] = useState('');
  const [durationHours, setDurationHours] = useState('');
  const [durationMins, setDurationMins] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [details, setDetails] = useState('');
  const [journalEntry, setJournalEntry] = useState('');
  const [saving, setSaving] = useState(false);
  const [attachingPhotos, setAttachingPhotos] = useState(false);
  const [extractingPdf, setExtractingPdf] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [locatingGps, setLocatingGps] = useState(false);
  const [geoSearchQuery, setGeoSearchQuery] = useState('');
  const [geoResults, setGeoResults] = useState<GeocodeCandidate[]>([]);
  const [searchingGeo, setSearchingGeo] = useState(false);
  const [geoNotice, setGeoNotice] = useState<string | null>(null);
  const [showMapPicker, setShowMapPicker] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<
    | { type: 'event' }
    | { type: 'photo'; clientId: string; name: string }
    | { type: 'pdf'; clientId: string; name: string }
    | null
  >(null);
  const [deletingItem, setDeletingItem] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLocation(event?.location || '');
    setAddress(event?.address || '');
    setEventDate(event?.eventDate || defaultDate || today);
    setEventTime(event?.eventTime || '');
    const initialDur = normalizeDurationMinutes(event?.durationMinutes);
    if (initialDur) {
      const h = Math.floor(initialDur / 60);
      const m = initialDur % 60;
      setDurationHours(h > 0 ? String(h) : '');
      setDurationMins(m > 0 ? String(m) : '');
    } else {
      setDurationHours('');
      setDurationMins('');
    }
    setLatitude(
      event?.latitude !== null && event?.latitude !== undefined
        ? String(event.latitude)
        : defaultCoords
        ? String(defaultCoords.lat)
        : ''
    );
    setLongitude(
      event?.longitude !== null && event?.longitude !== undefined
        ? String(event.longitude)
        : defaultCoords
        ? String(defaultCoords.lng)
        : ''
    );
    setDetails(event?.details || '');
    setJournalEntry(event?.journalEntry || '');
    setGeoSearchQuery('');
    setGeoResults([]);
    setGeoNotice(null);
    setShowMapPicker(false);
    setPendingDelete(null);
    setError(null);
  }, [open, event, defaultDate, defaultCoords, today]);

  if (!open) return null;

  const totalDurationMinutes = (() => {
    const h = durationHours.trim() === '' ? 0 : Math.max(0, Math.trunc(Number(durationHours) || 0));
    const m = durationMins.trim() === '' ? 0 : Math.max(0, Math.trunc(Number(durationMins) || 0));
    return normalizeDurationMinutes(h * 60 + m);
  })();

  const applyDurationPreset = (mins: number | null) => {
    const clean = normalizeDurationMinutes(mins);
    if (!clean) {
      setDurationHours('');
      setDurationMins('');
      return;
    }
    const h = Math.floor(clean / 60);
    const m = clean % 60;
    setDurationHours(h > 0 ? String(h) : '');
    setDurationMins(m > 0 ? String(m) : '');
  };

  const persistCurrentEvent = async (): Promise<EventRecord> => {
    if (!location.trim()) {
      throw new Error('Location name is required before saving or attaching files.');
    }
    const lat = latitude.trim() !== '' ? Number(latitude) : null;
    const lng = longitude.trim() !== '' ? Number(longitude) : null;
    return onSaveEvent({
      clientId: event?.clientId,
      eventDate,
      eventTime: eventTime.trim(),
      durationMinutes: totalDurationMinutes,
      location: location.trim(),
      address: address.trim(),
      latitude: lat !== null && Number.isFinite(lat) ? lat : null,
      longitude: lng !== null && Number.isFinite(lng) ? lng : null,
      details: sanitizeHtml(details),
      journalEntry: sanitizeHtml(journalEntry),
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await persistCurrentEvent();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to save stop.');
    } finally {
      setSaving(false);
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setError(null);
    setAttachingPhotos(true);
    try {
      const saved = event || (await persistCurrentEvent());
      await onAddPhotos(saved.clientId, files);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to attach photo.');
    } finally {
      setAttachingPhotos(false);
      e.target.value = '';
    }
  };

  const handlePdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setError(null);
    setExtractingPdf(true);
    try {
      const saved = event || (await persistCurrentEvent());
      const items: Array<{ file: File; extractedText: string }> = [];
      for (const file of Array.from(files)) {
        const text = await extractPdfText(file);
        items.push({ file, extractedText: text });
      }
      await onAddPdfs(saved.clientId, items);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to attach PDF.');
    } finally {
      setExtractingPdf(false);
      e.target.value = '';
    }
  };

  const handleUseGps = () => {
    if (!navigator.geolocation) {
      setError('Geolocation is not supported on this browser.');
      return;
    }
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatitude(pos.coords.latitude.toFixed(5));
        setLongitude(pos.coords.longitude.toFixed(5));
        setGeoNotice('Coordinates updated from current GPS position.');
        setLocatingGps(false);
      },
      () => {
        setError('Unable to read GPS location. Check browser location permissions.');
        setLocatingGps(false);
      }
    );
  };

  const handleGeocodeLookup = async (overrideQuery?: string) => {
    const query = (overrideQuery !== undefined ? overrideQuery : geoSearchQuery).trim();
    if (!query) {
      setGeoNotice('Enter a place name, address, or landmark to look up coordinates.');
      return;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setGeoNotice('Offline — place lookup requires an internet connection, or click "Pick on Map".');
      return;
    }

    if (overrideQuery !== undefined) {
      setGeoSearchQuery(query);
    }

    setSearchingGeo(true);
    setGeoNotice(null);
    setError(null);
    try {
      const headers: Record<string, string> = {};
      if (authToken) {
        headers.Authorization = `Bearer ${authToken}`;
      }
      const res = await fetch(`/api/geocode?q=${encodeURIComponent(query)}`, { headers });
      const data = (await res.json()) as {
        results?: GeocodeCandidate[];
        error?: string;
      };
      if (!res.ok) {
        setGeoNotice(data?.error || 'Unable to look up that location.');
        setGeoResults([]);
        return;
      }
      const found = Array.isArray(data.results) ? data.results : [];
      setGeoResults(found);
      if (found.length > 0) {
        setLatitude(found[0].latitude.toFixed(5));
        setLongitude(found[0].longitude.toFixed(5));
        setGeoNotice(null);
      } else {
        setGeoNotice('No matching coordinates found. Try adding the city or country name.');
      }
    } catch {
      setGeoNotice('Could not reach location lookup service.');
    } finally {
      setSearchingGeo(false);
    }
  };

  const parsedLat =
    latitude.trim() !== '' && Number.isFinite(Number(latitude)) ? Number(latitude) : null;
  const parsedLng =
    longitude.trim() !== '' && Number.isFinite(Number(longitude)) ? Number(longitude) : null;
  const hasCoordinates = parsedLat !== null && parsedLng !== null;

  const handleOpenPdf = (pdf: PdfRecord) => {
    if (!pdf.blob) {
      setError('PDF binary is waiting for Wi-Fi download from the server.');
      return;
    }
    const url = URL.createObjectURL(pdf.blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = pdf.filename;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/50 backdrop-blur-xs">
      <div className="w-full max-w-2xl bg-white h-full flex flex-col shadow-2xl border-l border-slate-200">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs text-slate-500">
              {readOnly
                ? 'Shared Stop & Daily Journal (View only)'
                : event
                ? 'Edit Stop & Daily Journal'
                : 'New Itinerary Stop'}
            </p>
            <h2 className="font-display text-xl font-semibold text-slate-900 truncate">
              {location || 'Untitled Stop'}
            </h2>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {event && !readOnly && (
              <button
                type="button"
                onClick={() => setPendingDelete({ type: 'event' })}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
                aria-label="Delete stop"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              aria-label="Close drawer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-6">
          {readOnly && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700">
              View-only access{ownerLabel ? ` · Shared by ${ownerLabel}` : ''}. You can read
              journal notes, inspect high-resolution photos, and open PDFs.
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
              {error}
            </div>
          )}

          <div className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Location / Stop Name
              </label>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Arashiyama Bamboo Grove"
                required
                disabled={readOnly}
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/15 disabled:bg-slate-50 disabled:text-slate-700"
              />
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label className="block text-xs font-medium text-slate-700">
                  Address / Specific Location (optional)
                </label>
                {!readOnly && (address.trim() || location.trim()) && (
                  <button
                    type="button"
                    disabled={searchingGeo}
                    onClick={() => handleGeocodeLookup(address.trim() || location.trim())}
                    className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-800 disabled:opacity-50"
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    {searchingGeo
                      ? 'Looking up...'
                      : address.trim()
                      ? 'Look up Lat/Lng from Address'
                      : 'Look up from Stop Name'}
                  </button>
                )}
              </div>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Sagaogurayama Tabuchiyamacho, Ukyo Ward, Kyoto"
                disabled={readOnly}
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-teal-700 focus:outline-none disabled:bg-slate-50 disabled:text-slate-700"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Date
                </label>
                <input
                  type="date"
                  value={eventDate}
                  onChange={(e) => setEventDate(e.target.value)}
                  required
                  disabled={readOnly}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 tabular-nums focus:border-teal-700 focus:outline-none disabled:bg-slate-50 disabled:text-slate-700"
                />
              </div>
              <TimeInputField
                value={eventTime}
                onChange={setEventTime}
                disabled={readOnly}
                label="Time (optional)"
              />
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="block text-xs font-medium text-slate-700">
                  Duration (optional)
                </label>
                {totalDurationMinutes && (
                  <span className="text-[11px] font-medium text-teal-800 tabular-nums">
                    {(() => {
                      const durStr = formatDuration(totalDurationMinutes);
                      if (eventTime) {
                        const endInfo = computeEndTimeHHMM(eventTime, totalDurationMinutes);
                        if (endInfo) {
                          const mode = getStoredTimeFormat();
                          return `${durStr} · Ends ${formatTimeForMode(endInfo.endTime, mode)}${
                            endInfo.dayOffset > 0 ? ` (+${endInfo.dayOffset}d)` : ''
                          }`;
                        }
                      }
                      return durStr;
                    })()}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={0}
                    max={720}
                    inputMode="numeric"
                    value={durationHours}
                    onChange={(e) => setDurationHours(e.target.value)}
                    placeholder="0"
                    disabled={readOnly}
                    aria-label="Duration hours"
                    className="w-16 rounded-lg border border-slate-300 px-2.5 py-2 text-sm text-slate-900 tabular-nums text-center focus:border-teal-700 focus:outline-none disabled:bg-slate-50"
                  />
                  <span className="text-xs text-slate-500">hr</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={0}
                    max={59}
                    inputMode="numeric"
                    value={durationMins}
                    onChange={(e) => setDurationMins(e.target.value)}
                    placeholder="0"
                    disabled={readOnly}
                    aria-label="Duration minutes"
                    className="w-16 rounded-lg border border-slate-300 px-2.5 py-2 text-sm text-slate-900 tabular-nums text-center focus:border-teal-700 focus:outline-none disabled:bg-slate-50"
                  />
                  <span className="text-xs text-slate-500">min</span>
                </div>

                {!readOnly && (
                  <div className="flex flex-wrap items-center gap-1">
                    {(
                      [
                        [30, '30m'],
                        [60, '1h'],
                        [90, '1.5h'],
                        [120, '2h'],
                        [180, '3h'],
                      ] as const
                    ).map(([mins, label]) => {
                      const active = totalDurationMinutes === mins;
                      return (
                        <button
                          key={mins}
                          type="button"
                          onClick={() => applyDurationPreset(mins)}
                          className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                            active
                              ? 'border-teal-700 bg-teal-50 text-teal-900'
                              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                    {totalDurationMinutes !== null && (
                      <button
                        type="button"
                        onClick={() => applyDurationPreset(null)}
                        className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-500 hover:text-slate-800 hover:bg-slate-50"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-medium text-slate-700">
                  Coordinates &amp; Map Location (optional)
                </label>
                {!readOnly && (
                  <div className="flex items-center gap-3">
                    {!hasCoordinates && (
                      <button
                        type="button"
                        onClick={() => setShowMapPicker((v) => !v)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-800"
                      >
                        <MapPin className="w-3.5 h-3.5" />
                        {showMapPicker ? 'Hide Map Picker' : 'Pick on Map'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleUseGps}
                      disabled={locatingGps}
                      className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-800"
                    >
                      <LocateFixed className="w-3.5 h-3.5" />
                      {locatingGps ? 'Reading GPS...' : 'Use current GPS'}
                    </button>
                  </div>
                )}
              </div>

              {!readOnly && (
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={geoSearchQuery}
                      onChange={(e) => setGeoSearchQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleGeocodeLookup();
                        }
                      }}
                      placeholder="Search landmark, address, or place to find coordinates..."
                      aria-label="Search stop location for coordinates"
                      className="w-full rounded-lg border border-slate-300 bg-white pl-8 pr-3 py-2 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={searchingGeo}
                    onClick={() => handleGeocodeLookup()}
                    className="rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 whitespace-nowrap"
                  >
                    {searchingGeo ? 'Searching...' : 'Find'}
                  </button>
                </div>
              )}

              {geoNotice && (
                <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                  {geoNotice}
                </p>
              )}

              {!readOnly && geoResults.length > 0 && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 divide-y divide-slate-200 overflow-hidden">
                  {geoResults.map((item, idx) => {
                    const isActiveMatch =
                      parsedLat !== null &&
                      parsedLng !== null &&
                      Math.abs(parsedLat - item.latitude) < 0.0002 &&
                      Math.abs(parsedLng - item.longitude) < 0.0002;
                    return (
                      <button
                        key={`${item.latitude}-${item.longitude}-${idx}`}
                        type="button"
                        onClick={() => {
                          setLatitude(item.latitude.toFixed(5));
                          setLongitude(item.longitude.toFixed(5));
                        }}
                        className={`w-full text-left px-3 py-2 text-xs flex items-start justify-between gap-2 transition-colors ${
                          isActiveMatch
                            ? 'bg-teal-50 text-teal-950 font-medium'
                            : 'hover:bg-white text-slate-700'
                        }`}
                      >
                        <span className="line-clamp-2 flex-1">{item.displayName}</span>
                        <span className="font-mono text-[10px] text-slate-500 tabular-nums shrink-0 mt-0.5">
                          {item.latitude.toFixed(4)}, {item.longitude.toFixed(4)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <input
                  type="number"
                  step="any"
                  value={latitude}
                  onChange={(e) => setLatitude(e.target.value)}
                  placeholder="Latitude (e.g. 35.0168)"
                  disabled={readOnly}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 font-mono text-xs text-slate-900 tabular-nums focus:border-teal-700 focus:outline-none disabled:bg-slate-50 disabled:text-slate-700"
                />
                <input
                  type="number"
                  step="any"
                  value={longitude}
                  onChange={(e) => setLongitude(e.target.value)}
                  placeholder="Longitude (e.g. 135.6713)"
                  disabled={readOnly}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 font-mono text-xs text-slate-900 tabular-nums focus:border-teal-700 focus:outline-none disabled:bg-slate-50 disabled:text-slate-700"
                />
              </div>

              {(hasCoordinates || (!readOnly && showMapPicker)) && (
                <MiniCartoMap
                  latitude={parsedLat}
                  longitude={parsedLng}
                  title={location || 'Stop Location'}
                  pinVariant="event"
                  interactive={!readOnly}
                  allowEmptyMap={!readOnly && showMapPicker}
                  defaultCenter={defaultCoords}
                  onChangeCoordinates={(lat, lng) => {
                    setLatitude(lat.toFixed(5));
                    setLongitude(lng.toFixed(5));
                  }}
                />
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Itinerary Details &amp; Logistics
              </label>
              <RichTextEditor
                value={details}
                onChange={setDetails}
                placeholder="Reservation numbers, transit routes, opening hours, formatted checklists, links..."
                readOnly={readOnly}
              />
            </div>
          </div>

          <div className="border-t border-slate-200 pt-5">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label className="block text-sm font-semibold text-slate-900">
                Journal of the Day
              </label>
              {!readOnly && (
                <span className="text-[11px] text-slate-400">
                  Use Link / App for web or program links
                </span>
              )}
            </div>
            <RichTextEditor
              value={journalEntry}
              onChange={setJournalEntry}
              placeholder="Write your reflections, highlights, meals, or link out to Maps, Obsidian, Notion, phone numbers..."
              emptyReadOnlyText="No journal entry logged."
              readOnly={readOnly}
              minHeightClass="min-h-[190px]"
            />
          </div>

          {/* Photos section */}
          <div className="border-t border-slate-200 pt-5 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Photos ({photos.length})
                </h3>
                <p className="text-xs text-slate-500">
                  Saved on server disk and synced across devices over Wi-Fi.
                </p>
              </div>
              {!readOnly && (
                <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer min-h-[40px] whitespace-nowrap">
                  <Camera className="w-3.5 h-3.5 text-teal-700" />
                  {attachingPhotos ? 'Processing...' : 'Attach Photos'}
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={handlePhotoUpload}
                    className="hidden"
                    disabled={attachingPhotos}
                  />
                </label>
              )}
            </div>

            {photos.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {photos.map((photo, idx) => (
                  <PhotoCard
                    key={photo.clientId}
                    photo={photo}
                    readOnly={readOnly}
                    onOpen={() => onOpenPhoto(photos, idx, location || event?.location)}
                    onDelete={() =>
                      setPendingDelete({
                        type: 'photo',
                        clientId: photo.clientId,
                        name: photo.filename,
                      })
                    }
                  />
                ))}
              </div>
            )}
          </div>

          {/* PDFs section */}
          <div className="border-t border-slate-200 pt-5 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  PDF Documents ({pdfs.length})
                </h3>
                <p className="text-xs text-slate-500">
                  Text is indexed automatically for offline & cross-trip search.
                </p>
              </div>
              {!readOnly && (
                <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer min-h-[40px] whitespace-nowrap">
                  <Upload className="w-3.5 h-3.5 text-teal-700" />
                  {extractingPdf ? 'Indexing PDF...' : 'Attach PDF'}
                  <input
                    type="file"
                    accept="application/pdf,.pdf"
                    multiple
                    onChange={handlePdfUpload}
                    className="hidden"
                    disabled={extractingPdf}
                  />
                </label>
              )}
            </div>

            {pdfs.length > 0 && (
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50">
                {pdfs.map((pdf) => (
                  <div
                    key={pdf.clientId}
                    className="p-3.5 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2">
                        <FileText className="w-4 h-4 text-teal-700 shrink-0" />
                        <span className="text-sm font-medium text-slate-900 truncate">
                          {pdf.filename}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        {(pdf.sizeBytes / 1024).toFixed(0)} KB ·{' '}
                        {pdf.extractedText
                          ? `${pdf.extractedText.length.toLocaleString()} indexed chars`
                          : 'No selectable text detected'}{' '}
                        · {pdf.syncStatus === 'pending' ? 'Queued for Wi-Fi' : 'Synced'}
                      </p>
                      {pdf.extractedText && (
                        <p className="text-xs text-slate-600 line-clamp-2">
                          {pdf.extractedText}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleOpenPdf(pdf)}
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-600 hover:text-teal-700 hover:bg-white"
                        aria-label={`Download or view ${pdf.filename}`}
                      >
                        <ExternalLink className="w-4 h-4" />
                      </button>
                      {!readOnly && (
                        <button
                          type="button"
                          onClick={() =>
                            setPendingDelete({
                              type: 'pdf',
                              clientId: pdf.clientId,
                              name: pdf.filename,
                            })
                          }
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-red-600 hover:bg-white"
                          aria-label={`Delete ${pdf.filename}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </form>

        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-3">
          {readOnly ? (
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 min-h-[44px]"
            >
              Close
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 min-h-[44px]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSubmit}
                disabled={saving}
                className="rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60 min-h-[44px]"
              >
                {saving ? 'Saving...' : 'Save Stop & Journal'}
              </button>
            </>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title={
          pendingDelete?.type === 'event'
            ? 'Delete Itinerary Stop'
            : pendingDelete?.type === 'photo'
            ? 'Delete Photo'
            : 'Delete PDF Document'
        }
        message={
          pendingDelete?.type === 'event'
            ? `Are you sure you want to delete "${location || 'this stop'}" along with its journal entry?`
            : pendingDelete?.type === 'photo'
            ? `Permanently delete photo "${pendingDelete.name}"?`
            : pendingDelete?.type === 'pdf'
            ? `Permanently delete PDF "${pendingDelete.name}"?`
            : ''
        }
        confirmLabel={
          pendingDelete?.type === 'event'
            ? 'Delete Stop'
            : pendingDelete?.type === 'photo'
            ? 'Delete Photo'
            : 'Delete PDF'
        }
        busy={deletingItem}
        onConfirm={async () => {
          if (!pendingDelete) return;
          setDeletingItem(true);
          try {
            if (pendingDelete.type === 'event' && event) {
              await onDeleteEvent(event.clientId);
              setPendingDelete(null);
              onClose();
            } else if (pendingDelete.type === 'photo') {
              await onDeletePhoto(pendingDelete.clientId);
              setPendingDelete(null);
            } else if (pendingDelete.type === 'pdf') {
              await onDeletePdf(pendingDelete.clientId);
              setPendingDelete(null);
            }
          } finally {
            setDeletingItem(false);
          }
        }}
        onCancel={() => {
          if (!deletingItem) setPendingDelete(null);
        }}
      />
    </div>
  );
};
