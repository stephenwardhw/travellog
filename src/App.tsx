import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  BedDouble,
  Calendar as CalendarIcon,
  CalendarSync,
  ChevronDown,
  Download,
  Edit3,
  FileArchive,
  FileDown,
  FileSpreadsheet,
  FileText,
  ListTodo,
  Lock,
  LogOut,
  Luggage,
  Map as MapIcon,
  Plus,
  RefreshCw,
  RotateCcw,
  Search as SearchIcon,
  Share2,
  Users,
  Wallet,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { offlineDb } from './lib/offlineDb';
import { useNetworkStatus } from './lib/network';
import { runFullSync } from './lib/syncEngine';
import { generateThumbnailBlob } from './lib/imageThumb';
import { formatDayShiftLabel, shiftIsoDate } from './lib/dateShift';
import { APP_BUILD_VERSION } from './lib/buildInfo';
import {
  buildItineraryCsv,
  downloadBlobFile,
  downloadTextFile,
  slugifyTripTitle,
} from './lib/csvExporter';
import { buildTripReportPdf } from './lib/tripPdfBuilder';
import { resolveBrowserPhotoForPdf } from './lib/browserPdfImages';
import type { ParsedCsvStop } from './lib/csvParser';
import {
  DEFAULT_CALENDAR_SETTINGS,
  type AppView,
  type AuthSession,
  type BookingRecord,
  type BookingStatus,
  type CalendarThemeSettings,
  type EventRecord,
  type ExpenseCategory,
  type ExpenseRecord,
  type PackingCategory,
  type PackingItemRecord,
  type PaymentMethod,
  type PdfRecord,
  type PhotoRecord,
  type TripRecord,
  type WeatherForecastResponse,
} from './types/journal';
import { AuthGate } from './components/AuthGate';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { AgendaView } from './components/AgendaView';
import { CalendarView } from './components/CalendarView';
import { CartoMapView } from './components/CartoMapView';
import { PackingChecklistView } from './components/PackingChecklistView';
import { BudgetView } from './components/BudgetView';
import { SearchView } from './components/SearchView';
import { ArchivedTripsView } from './components/ArchivedTripsView';
import { AdminUsersView } from './components/AdminUsersView';
import { TripModal } from './components/TripModal';
import { TripShareModal } from './components/TripShareModal';
import { TripReportModal } from './components/TripReportModal';
import { CsvImportModal } from './components/CsvImportModal';
import { IcalSettingsModal } from './components/IcalSettingsModal';
import { EventDetailDrawer } from './components/EventDetailDrawer';
import { BookingDetailDrawer } from './components/BookingDetailDrawer';
import { PhotoLightbox } from './components/PhotoLightbox';
import { ConfirmDialog } from './components/ConfirmDialog';

function makeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

interface LastMoveUndoSnapshot {
  id: string;
  tripClientId: string;
  tripTitle: string;
  summary: string;
  previousTrip?: {
    clientId: string;
    startDate: string;
    endDate: string;
  };
  previousEvents: Array<{
    clientId: string;
    eventDate: string;
  }>;
  previousBookings: Array<{
    clientId: string;
    checkInDate: string;
    checkOutDate: string;
  }>;
  createdAt: string;
}

export default function App() {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [adminNetworkAllowed, setAdminNetworkAllowed] = useState(false);

  const [view, setView] = useState<AppView>('agenda');
  const [trips, setTrips] = useState<TripRecord[]>([]);
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [packingItems, setPackingItems] = useState<PackingItemRecord[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [photos, setPhotos] = useState<PhotoRecord[]>([]);
  const [pdfs, setPdfs] = useState<PdfRecord[]>([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [activeTripClientId, setActiveTripClientId] = useState<string | null>(null);
  const [weather, setWeather] = useState<WeatherForecastResponse | null>(null);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [weatherError, setWeatherError] = useState<string | null>(null);

  const [wifiOnlySync, setWifiOnlySync] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [lastMoveUndo, setLastMoveUndo] = useState<LastMoveUndoSnapshot | null>(null);
  const [undoBusy, setUndoBusy] = useState(false);
  const [calendarSettings, setCalendarSettings] = useState<CalendarThemeSettings>(
    DEFAULT_CALENDAR_SETTINGS
  );

  const [tripModalOpen, setTripModalOpen] = useState(false);
  const [editingTrip, setEditingTrip] = useState<TripRecord | null>(null);
  const [pendingArchiveTrip, setPendingArchiveTrip] = useState<TripRecord | null>(null);
  const [archivingTripBusy, setArchivingTripBusy] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [reportTripClientId, setReportTripClientId] = useState<string | null>(null);
  const [csvModalOpen, setCsvModalOpen] = useState(false);
  const [icalModalOpen, setIcalModalOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const mobileMenuRef = useRef<HTMLDivElement | null>(null);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const [exportingPdfQuick, setExportingPdfQuick] = useState(false);
  const [exportingZipQuick, setExportingZipQuick] = useState(false);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState<EventRecord | null>(null);
  const [drawerDefaultDate, setDrawerDefaultDate] = useState<string | undefined>(undefined);
  const [drawerDefaultCoords, setDrawerDefaultCoords] = useState<{
    lat: number;
    lng: number;
  } | null>(null);

  const [bookingDrawerOpen, setBookingDrawerOpen] = useState(false);
  const [selectedBooking, setSelectedBooking] = useState<BookingRecord | null>(null);
  const [bookingDefaultDate, setBookingDefaultDate] = useState<string | undefined>(undefined);
  const [bookingDefaultCoords, setBookingDefaultCoords] = useState<{
    lat: number;
    lng: number;
  } | null>(null);

  const [lightboxState, setLightboxState] = useState<{
    photos: PhotoRecord[];
    initialIndex: number;
    title?: string;
  } | null>(null);

  const network = useNetworkStatus();

  useEffect(() => {
    if (!mobileMenuOpen && !exportMenuOpen) return;
    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      if (mobileMenuOpen && mobileMenuRef.current && !mobileMenuRef.current.contains(e.target as Node)) {
        setMobileMenuOpen(false);
      }
      if (exportMenuOpen && exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileMenuOpen(false);
        setExportMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [mobileMenuOpen, exportMenuOpen]);

  const loadFromLocalDb = useCallback(async () => {
    const [
      allTrips,
      allEvents,
      allBookings,
      allPackingItems,
      allExpenses,
      allPhotos,
      allPdfs,
      queue,
      savedTripId,
      savedWifiOnly,
      savedSyncAt,
      savedCalendarSettings,
      savedUndoSnapshot,
    ] = await Promise.all([
      offlineDb.getAllTrips(),
      offlineDb.getAllEvents(),
      offlineDb.getAllBookings(),
      offlineDb.getAllPackingItems(),
      offlineDb.getAllExpenses(),
      offlineDb.getAllPhotos(),
      offlineDb.getAllPdfs(),
      offlineDb.getQueue(),
      offlineDb.getMeta<string>('activeTripClientId'),
      offlineDb.getMeta<boolean>('wifiOnlySync'),
      offlineDb.getMeta<string>('lastSyncAt'),
      offlineDb.getMeta<CalendarThemeSettings>('calendarSettings'),
      offlineDb.getMeta<LastMoveUndoSnapshot | null>('lastMoveUndo'),
    ]);

    const sortedTrips = [...allTrips].sort((a, b) => b.startDate.localeCompare(a.startDate));
    const nonArchivedTrips = sortedTrips.filter((t) => !t.archivedAt);
    setTrips(sortedTrips);
    setEvents(allEvents);
    setBookings(allBookings);
    setPackingItems(allPackingItems);
    setExpenses(allExpenses);
    setPhotos(allPhotos);
    setPdfs(allPdfs);
    setPendingCount(queue.length);

    if (typeof savedWifiOnly === 'boolean') {
      setWifiOnlySync(savedWifiOnly);
    }
    if (savedSyncAt) {
      setLastSyncAt(savedSyncAt);
    }
    if (savedCalendarSettings?.eventDayBg && savedCalendarSettings?.tripDayBg) {
      setCalendarSettings(savedCalendarSettings);
    }
    if (savedUndoSnapshot?.id && Array.isArray(savedUndoSnapshot.previousEvents)) {
      setLastMoveUndo(savedUndoSnapshot);
    } else {
      setLastMoveUndo(null);
    }

    setActiveTripClientId((prev) => {
      if (prev && sortedTrips.some((t) => t.clientId === prev)) {
        return prev;
      }
      if (savedTripId && nonArchivedTrips.some((t) => t.clientId === savedTripId)) {
        return savedTripId;
      }
      return nonArchivedTrips[0]?.clientId || null;
    });
  }, []);

  const handleSignOut = useCallback(async () => {
    await offlineDb.setMeta('authSession', null);
    await offlineDb.setMeta('lastMoveUndo', null);
    setSession(null);
    setAdminNetworkAllowed(false);
    setLastMoveUndo(null);
    setView('agenda');
  }, []);

  const handleAuthenticated = useCallback(
    async (nextSession: AuthSession, networkAllowed?: boolean) => {
      const previousUid = await offlineDb.getMeta<string>('userUid');
      if (previousUid && previousUid !== nextSession.user.uid) {
        await offlineDb.clearAllUserData();
      }
      await offlineDb.setMeta('userUid', nextSession.user.uid);
      await offlineDb.setMeta('authSession', nextSession);
      await loadFromLocalDb();
      setSession(nextSession);
      setAdminNetworkAllowed(Boolean(networkAllowed));
      setView('agenda');
      setAuthReady(true);
    },
    [loadFromLocalDb]
  );

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const savedSession = await offlineDb.getMeta<AuthSession | null>('authSession');
        if (!active) return;

        if (savedSession?.token && savedSession?.user) {
          await loadFromLocalDb();
          if (!active) return;
          setSession(savedSession);
          setAuthReady(true);

          if (navigator.onLine) {
            try {
              const res = await fetch('/api/auth/me', {
                headers: { Authorization: `Bearer ${savedSession.token}` },
              });
              if (!active) return;
              if (res.status === 401) {
                await handleSignOut();
                return;
              }
              if (res.ok) {
                const data = await res.json();
                if (data?.user && active) {
                  const updatedSession: AuthSession = {
                    token: savedSession.token,
                    user: data.user,
                  };
                  await offlineDb.setMeta('authSession', updatedSession);
                  setSession(updatedSession);
                  setAdminNetworkAllowed(Boolean(data.adminNetworkAllowed));
                }
              }
            } catch {
              // Offline or server unreachable; retain cached offline session
            }
          }
        } else {
          setAuthReady(true);
        }
      } catch {
        if (active) setAuthReady(true);
      }
    })();

    return () => {
      active = false;
    };
  }, [loadFromLocalDb, handleSignOut]);

  const triggerSync = useCallback(
    async (explicitSession?: AuthSession | null, explicitWifiOnly?: boolean) => {
      const targetSession = explicitSession ?? session;
      const targetWifiOnly = explicitWifiOnly ?? wifiOnlySync;
      if (!targetSession) return;

      setIsSyncing(true);
      setSyncNotice(null);
      try {
        const result = await runFullSync(targetSession.token, targetWifiOnly);
        if (result.status === 'unauthorized') {
          await handleSignOut();
          return;
        }
        await loadFromLocalDb();
        if (result.status === 'paused-cellular') {
          setSyncNotice('Cellular connection detected — media & data sync paused until Wi-Fi.');
        } else if (result.errorMessage) {
          setSyncNotice(result.errorMessage);
        }
      } finally {
        setIsSyncing(false);
      }
    },
    [session, wifiOnlySync, loadFromLocalDb, handleSignOut]
  );

  // Auto-sync when online + Wi-Fi condition is met
  useEffect(() => {
    if (!session) return;
    if (network.isOnline && (!wifiOnlySync || network.isWifiReady)) {
      triggerSync(session, wifiOnlySync);
    }
  }, [session?.token, network.isOnline, network.isWifiReady, wifiOnlySync, triggerSync]);

  useEffect(() => {
    if (!session || session.user.role !== 'admin') {
      setAdminNetworkAllowed(false);
      return;
    }
    if (!network.isOnline) {
      setAdminNetworkAllowed(false);
      return;
    }
    let active = true;
    fetch('/api/auth/admin-access')
      .then((res) => (res.ok ? res.json() : { allowed: false }))
      .then((data) => {
        if (active) setAdminNetworkAllowed(Boolean(data?.allowed));
      })
      .catch(() => {
        if (active) setAdminNetworkAllowed(false);
      });
    return () => {
      active = false;
    };
  }, [session?.token, session?.user.role, network.isOnline]);

  useEffect(() => {
    if (session && session.user.role !== 'admin' && view === 'admin') {
      setView('agenda');
    }
  }, [session, view]);

  const activeTrips = useMemo(() => trips.filter((t) => !t.archivedAt), [trips]);
  const archivedTrips = useMemo(() => trips.filter((t) => Boolean(t.archivedAt)), [trips]);

  const activeTrip = useMemo(
    () => trips.find((t) => t.clientId === activeTripClientId) || activeTrips[0] || null,
    [trips, activeTrips, activeTripClientId]
  );
  const isViewingArchivedTrip = Boolean(activeTrip?.archivedAt);

  const reportTrip = useMemo(
    () =>
      reportTripClientId
        ? trips.find((t) => t.clientId === reportTripClientId) || activeTrip
        : activeTrip,
    [trips, reportTripClientId, activeTrip]
  );

  const activeTripIds = useMemo(
    () => new Set(activeTrips.map((t) => t.clientId)),
    [activeTrips]
  );

  const activeSearchEvents = useMemo(
    () => events.filter((e) => activeTripIds.has(e.tripClientId)),
    [events, activeTripIds]
  );

  const activeSearchBookings = useMemo(
    () => bookings.filter((b) => activeTripIds.has(b.tripClientId)),
    [bookings, activeTripIds]
  );

  const activeTripRole = activeTrip?.accessRole || 'owner';
  const isActiveTripOwner = !activeTrip || activeTripRole === 'owner';
  const canEditActiveTrip = !activeTrip || activeTripRole === 'owner' || activeTripRole === 'edit';

  const canEditTripById = useCallback(
    (tripClientId: string) => {
      const target = trips.find((t) => t.clientId === tripClientId);
      const role = target?.accessRole || 'owner';
      return role === 'owner' || role === 'edit';
    },
    [trips]
  );

  const activeTripEvents = useMemo(() => {
    if (!activeTrip) return [];
    return events.filter((e) => e.tripClientId === activeTrip.clientId);
  }, [events, activeTrip]);

  const activeTripBookings = useMemo(() => {
    if (!activeTrip) return [];
    return bookings.filter((b) => b.tripClientId === activeTrip.clientId);
  }, [bookings, activeTrip]);

  const activeTripExpenses = useMemo(() => {
    if (!activeTrip) return [];
    return expenses.filter((e) => e.tripClientId === activeTrip.clientId);
  }, [expenses, activeTrip]);

  const reportTripEvents = useMemo(() => {
    if (!reportTrip) return [];
    return events.filter((e) => e.tripClientId === reportTrip.clientId);
  }, [events, reportTrip]);

  const reportTripBookings = useMemo(() => {
    if (!reportTrip) return [];
    return bookings.filter((b) => b.tripClientId === reportTrip.clientId);
  }, [bookings, reportTrip]);

  const reportTripExpenses = useMemo(() => {
    if (!reportTrip) return [];
    return expenses.filter((e) => e.tripClientId === reportTrip.clientId);
  }, [expenses, reportTrip]);

  const photosByEvent = useMemo(() => {
    const map = new Map<string, PhotoRecord[]>();
    for (const p of photos) {
      if (!p.eventClientId) continue;
      const list = map.get(p.eventClientId) || [];
      list.push(p);
      map.set(p.eventClientId, list);
    }
    return map;
  }, [photos]);

  const photosByBooking = useMemo(() => {
    const map = new Map<string, PhotoRecord[]>();
    for (const p of photos) {
      if (!p.bookingClientId) continue;
      const list = map.get(p.bookingClientId) || [];
      list.push(p);
      map.set(p.bookingClientId, list);
    }
    return map;
  }, [photos]);

  const pdfsByEvent = useMemo(() => {
    const map = new Map<string, PdfRecord[]>();
    for (const p of pdfs) {
      if (!p.eventClientId) continue;
      const list = map.get(p.eventClientId) || [];
      list.push(p);
      map.set(p.eventClientId, list);
    }
    return map;
  }, [pdfs]);

  const pdfsByBooking = useMemo(() => {
    const map = new Map<string, PdfRecord[]>();
    for (const p of pdfs) {
      if (!p.bookingClientId) continue;
      const list = map.get(p.bookingClientId) || [];
      list.push(p);
      map.set(p.bookingClientId, list);
    }
    return map;
  }, [pdfs]);

  const activeTripPackingItems = useMemo(() => {
    if (!activeTrip) return [];
    return packingItems.filter((item) => item.tripClientId === activeTrip.clientId);
  }, [packingItems, activeTrip]);

  const activeTripPdfCount = useMemo(() => {
    if (!activeTrip) return 0;
    const eventIds = new Set(activeTripEvents.map((e) => e.clientId));
    const bookingIds = new Set(activeTripBookings.map((b) => b.clientId));
    let count = 0;
    for (const pdf of pdfs) {
      if ((pdf.eventClientId && eventIds.has(pdf.eventClientId)) || (pdf.bookingClientId && bookingIds.has(pdf.bookingClientId))) {
        count += 1;
      }
    }
    return count;
  }, [activeTrip, activeTripEvents, activeTripBookings, pdfs]);

  const loadWeatherForTrip = useCallback(
    async (forceRefresh = false) => {
      if (!activeTrip || !activeTrip.destination.trim()) {
        setWeather(null);
        setWeatherError(null);
        setWeatherLoading(false);
        return;
      }

      const cacheKey = `weather_v1_${activeTrip.clientId}_${activeTrip.destination.trim().toLowerCase()}_${activeTrip.startDate}_${activeTrip.endDate}`;
      const cached = await offlineDb.getMeta<WeatherForecastResponse>(cacheKey);
      if (cached) {
        setWeather(cached);
        setWeatherError(null);
      } else {
        setWeather(null);
      }

      const ageMs = cached?.fetchedAt ? Date.now() - Date.parse(cached.fetchedAt) : Infinity;
      const needsFetch = forceRefresh || !cached || Number.isNaN(ageMs) || ageMs > 3 * 60 * 60 * 1000;

      if (!needsFetch) {
        setWeatherLoading(false);
        return;
      }

      if (!network.isOnline || !session?.token) {
        setWeatherLoading(false);
        if (!cached) {
          setWeatherError('Offline — weather forecast will load once back online.');
        }
        return;
      }

      setWeatherLoading(true);
      setWeatherError(null);
      try {
        const params = new URLSearchParams({
          destination: activeTrip.destination.trim(),
          startDate: activeTrip.startDate,
          endDate: activeTrip.endDate,
        });
        const res = await fetch(`/api/weather?${params.toString()}`, {
          headers: { Authorization: `Bearer ${session.token}` },
        });
        if (res.status === 401) {
          await handleSignOut();
          return;
        }
        const data = await res.json();
        if (!res.ok) {
          if (!cached) {
            setWeatherError(data?.error || 'Unable to load weather forecast.');
          }
          return;
        }
        await offlineDb.setMeta(cacheKey, data);
        setWeather(data as WeatherForecastResponse);
        setWeatherError(null);
      } catch {
        if (!cached) {
          setWeatherError('Could not reach weather service.');
        }
      } finally {
        setWeatherLoading(false);
      }
    },
    [
      activeTrip?.clientId,
      activeTrip?.destination,
      activeTrip?.startDate,
      activeTrip?.endDate,
      network.isOnline,
      session?.token,
      handleSignOut,
    ]
  );

  useEffect(() => {
    loadWeatherForTrip(false);
  }, [loadWeatherForTrip]);

  const selectActiveTrip = async (clientId: string) => {
    setActiveTripClientId(clientId || null);
    await offlineDb.setMeta('activeTripClientId', clientId || null);
  };

  const handleSelectArchivedTrip = (trip: TripRecord) => {
    setActiveTripClientId(trip.clientId);
    setView('agenda');
    setSyncNotice(`Viewing archived trip "${trip.title}" (not listed in the active trips dropdown).`);
  };

  const handleSaveTrip = async (data: {
    title: string;
    destination: string;
    startDate: string;
    endDate: string;
    description: string;
    startLocationName: string;
    startLatitude: number | null;
    startLongitude: number | null;
    endLocationName: string;
    endLatitude: number | null;
    endLongitude: number | null;
    targetBudget: number | null;
    budgetCurrency: string;
    dateShift?: {
      deltaDays: number;
      adjustEvents: boolean;
      adjustBookings: boolean;
    };
  }) => {
    if (editingTrip && editingTrip.accessRole === 'view') {
      setSyncNotice('This shared trip is view-only and cannot be modified.');
      return;
    }
    const { dateShift, ...tripFields } = data;
    const now = new Date().toISOString();
    const record: TripRecord = editingTrip
      ? {
          ...editingTrip,
          ...tripFields,
          updatedAt: now,
          syncStatus: 'pending',
        }
      : {
          clientId: makeId(),
          ...tripFields,
          archivedAt: null,
          accessRole: 'owner',
          ownerName: session?.user.name || session?.user.email || '',
          ownerEmail: session?.user.email || '',
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
          syncStatus: 'pending',
        };

    await offlineDb.putTrip(record);
    await offlineDb.enqueue({
      type: 'trip_upsert',
      clientId: record.clientId,
      createdAt: now,
    });

    let shiftedEventCount = 0;
    let shiftedBookingCount = 0;
    const undoEvents: Array<{ clientId: string; eventDate: string }> = [];
    const undoBookings: Array<{ clientId: string; checkInDate: string; checkOutDate: string }> = [];

    if (editingTrip && dateShift && dateShift.deltaDays !== 0) {
      if (dateShift.adjustEvents) {
        const allEventsRaw = await offlineDb.getAllEventsRaw();
        const tripEvents = allEventsRaw.filter(
          (ev) => ev.tripClientId === record.clientId && !ev.deletedAt
        );
        for (const ev of tripEvents) {
          const nextDate = shiftIsoDate(ev.eventDate, dateShift.deltaDays);
          if (nextDate !== ev.eventDate) {
            undoEvents.push({ clientId: ev.clientId, eventDate: ev.eventDate });
            await offlineDb.putEvent({
              ...ev,
              eventDate: nextDate,
              updatedAt: now,
              syncStatus: 'pending',
            });
            await offlineDb.enqueue({
              type: 'event_upsert',
              clientId: ev.clientId,
              createdAt: now,
            });
            shiftedEventCount++;
          }
        }
      }

      if (dateShift.adjustBookings) {
        const allBookingsRaw = await offlineDb.getAllBookingsRaw();
        const tripBookings = allBookingsRaw.filter(
          (bk) => bk.tripClientId === record.clientId && !bk.deletedAt
        );
        for (const bk of tripBookings) {
          const nextCheckIn = shiftIsoDate(bk.checkInDate, dateShift.deltaDays);
          const nextCheckOut = shiftIsoDate(bk.checkOutDate, dateShift.deltaDays);
          if (nextCheckIn !== bk.checkInDate || nextCheckOut !== bk.checkOutDate) {
            undoBookings.push({
              clientId: bk.clientId,
              checkInDate: bk.checkInDate,
              checkOutDate: bk.checkOutDate,
            });
            await offlineDb.putBooking({
              ...bk,
              checkInDate: nextCheckIn,
              checkOutDate: nextCheckOut,
              updatedAt: now,
              syncStatus: 'pending',
            });
            await offlineDb.enqueue({
              type: 'booking_upsert',
              clientId: bk.clientId,
              createdAt: now,
            });
            shiftedBookingCount++;
          }
        }
      }

      const tripDatesChanged =
        editingTrip.startDate !== record.startDate || editingTrip.endDate !== record.endDate;

      if (shiftedEventCount > 0 || shiftedBookingCount > 0 || tripDatesChanged) {
        const parts: string[] = [];
        if (shiftedEventCount > 0) {
          parts.push(`${shiftedEventCount} ${shiftedEventCount === 1 ? 'stop' : 'stops'}`);
        }
        if (shiftedBookingCount > 0) {
          parts.push(`${shiftedBookingCount} ${shiftedBookingCount === 1 ? 'stay' : 'stays'}`);
        }
        const summary =
          parts.length > 0
            ? `Rescheduled trip (${formatDayShiftLabel(dateShift.deltaDays)}): shifted ${parts.join(' and ')}`
            : `Updated trip dates (${formatDayShiftLabel(dateShift.deltaDays)})`;
        const snapshot: LastMoveUndoSnapshot = {
          id: makeId(),
          tripClientId: record.clientId,
          tripTitle: record.title,
          summary,
          previousTrip: tripDatesChanged
            ? {
                clientId: editingTrip.clientId,
                startDate: editingTrip.startDate,
                endDate: editingTrip.endDate,
              }
            : undefined,
          previousEvents: undoEvents,
          previousBookings: undoBookings,
          createdAt: now,
        };
        await offlineDb.setMeta('lastMoveUndo', snapshot);
        setLastMoveUndo(snapshot);
        setSyncNotice(`${summary}.`);
      }
    }

    await selectActiveTrip(record.clientId);
    await loadFromLocalDb();
    triggerSync();
  };

  const handleArchiveTrip = async (trip: TripRecord) => {
    if (trip.accessRole && trip.accessRole !== 'owner') {
      setSyncNotice('Only the trip owner can archive a trip.');
      return;
    }
    const now = new Date().toISOString();
    await offlineDb.putTrip({
      ...trip,
      archivedAt: now,
      updatedAt: now,
      syncStatus: 'pending',
    });
    await offlineDb.enqueue({
      type: 'trip_upsert',
      clientId: trip.clientId,
      createdAt: now,
    });
    const nextActive = activeTrips.find((t) => t.clientId !== trip.clientId) || null;
    await selectActiveTrip(nextActive ? nextActive.clientId : '');
    setSyncNotice(`Archived trip "${trip.title}". View or select it anytime from Archived Trips.`);
    await loadFromLocalDb();
    triggerSync();
  };

  const handleRestoreTrip = async (trip: TripRecord) => {
    if (trip.accessRole && trip.accessRole !== 'owner') {
      setSyncNotice('Only the trip owner can restore an archived trip.');
      return;
    }
    const now = new Date().toISOString();
    await offlineDb.putTrip({
      ...trip,
      archivedAt: null,
      updatedAt: now,
      syncStatus: 'pending',
    });
    await offlineDb.enqueue({
      type: 'trip_upsert',
      clientId: trip.clientId,
      createdAt: now,
    });
    await selectActiveTrip(trip.clientId);
    setSyncNotice(`Restored "${trip.title}" to your active trips.`);
    await loadFromLocalDb();
    triggerSync();
  };

  const handleUpdateTripBudget = async (targetBudget: number | null, budgetCurrency: string) => {
    if (!activeTrip || !canEditTripById(activeTrip.clientId)) return;
    const now = new Date().toISOString();
    const updated: TripRecord = {
      ...activeTrip,
      targetBudget,
      budgetCurrency,
      updatedAt: now,
      syncStatus: 'pending',
    };
    await offlineDb.putTrip(updated);
    await offlineDb.enqueue({
      type: 'trip_upsert',
      clientId: updated.clientId,
      createdAt: now,
    });
    await loadFromLocalDb();
    triggerSync();
  };

  const handleSaveExpense = async (data: {
    clientId?: string;
    title: string;
    amount: number;
    currency: string;
    expenseDate: string;
    category: ExpenseCategory;
    paymentMethod: PaymentMethod;
    notes: string;
  }) => {
    if (!activeTrip || !canEditTripById(activeTrip.clientId)) return;
    const now = new Date().toISOString();
    const existing = data.clientId ? await offlineDb.getExpenseRaw(data.clientId) : undefined;
    const record: ExpenseRecord = {
      clientId: existing?.clientId || data.clientId || makeId(),
      tripClientId: existing?.tripClientId || activeTrip.clientId,
      title: data.title,
      amount: data.amount,
      currency: data.currency,
      expenseDate: data.expenseDate,
      category: data.category,
      paymentMethod: data.paymentMethod,
      notes: data.notes,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
      deletedAt: null,
      syncStatus: 'pending',
    };
    await offlineDb.putExpense(record);
    await offlineDb.enqueue({
      type: 'expense_upsert',
      clientId: record.clientId,
      createdAt: now,
    });
    await loadFromLocalDb();
    triggerSync();
  };

  const handleDeleteExpense = async (clientId: string) => {
    const existing = await offlineDb.getExpenseRaw(clientId);
    if (!existing) return;
    if (!canEditTripById(existing.tripClientId)) return;
    const now = new Date().toISOString();
    await offlineDb.putExpense({
      ...existing,
      deletedAt: now,
      updatedAt: now,
      syncStatus: 'pending',
    });
    await offlineDb.enqueue({
      type: 'expense_delete',
      clientId,
      createdAt: now,
    });
    await loadFromLocalDb();
    triggerSync();
  };

  const handleAdminTripsChanged = useCallback(
    async (deletedClientId?: string) => {
      if (deletedClientId) {
        const [allEvents, allBookings, allPacking, allExpenses, allPhotos, allPdfs] =
          await Promise.all([
            offlineDb.getAllEventsRaw(),
            offlineDb.getAllBookingsRaw(),
            offlineDb.getAllPackingItemsRaw(),
            offlineDb.getAllExpensesRaw(),
            offlineDb.getAllPhotosRaw(),
            offlineDb.getAllPdfsRaw(),
          ]);

        const deletedEventIds = new Set(
          allEvents.filter((e) => e.tripClientId === deletedClientId).map((e) => e.clientId)
        );
        const deletedBookingIds = new Set(
          allBookings.filter((b) => b.tripClientId === deletedClientId).map((b) => b.clientId)
        );

        await offlineDb.deleteTrip(deletedClientId);
        for (const evId of deletedEventIds) {
          await offlineDb.deleteEvent(evId);
        }
        for (const bkId of deletedBookingIds) {
          await offlineDb.deleteBooking(bkId);
        }
        for (const pk of allPacking) {
          if (pk.tripClientId === deletedClientId) {
            await offlineDb.deletePackingItem(pk.clientId);
          }
        }
        for (const ex of allExpenses) {
          if (ex.tripClientId === deletedClientId) {
            await offlineDb.deleteExpense(ex.clientId);
          }
        }
        for (const ph of allPhotos) {
          if (
            (ph.eventClientId && deletedEventIds.has(ph.eventClientId)) ||
            (ph.bookingClientId && deletedBookingIds.has(ph.bookingClientId))
          ) {
            await offlineDb.deletePhoto(ph.clientId);
          }
        }
        for (const pd of allPdfs) {
          if (
            (pd.eventClientId && deletedEventIds.has(pd.eventClientId)) ||
            (pd.bookingClientId && deletedBookingIds.has(pd.bookingClientId))
          ) {
            await offlineDb.deletePdf(pd.clientId);
          }
        }
      }
      await loadFromLocalDb();
      await triggerSync();
    },
    [loadFromLocalDb, triggerSync]
  );

  const handleCsvImport = async (opts: {
    targetTripClientId: string | 'new';
    newTripTitle?: string;
    rows: ParsedCsvStop[];
  }) => {
    const now = new Date().toISOString();
    let targetTripId = opts.targetTripClientId;

    if (targetTripId === 'new') {
      const sortedDates = opts.rows.map((r) => r.eventDate).sort();
      const newTrip: TripRecord = {
        clientId: makeId(),
        title: opts.newTripTitle || 'Imported Trip',
        destination: opts.rows[0]?.location || '',
        startDate: sortedDates[0] || now.slice(0, 10),
        endDate: sortedDates[sortedDates.length - 1] || now.slice(0, 10),
        description: `Imported from CSV (${opts.rows.length} stops)`,
        archivedAt: null,
        accessRole: 'owner',
        ownerName: session?.user.name || session?.user.email || '',
        ownerEmail: session?.user.email || '',
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        syncStatus: 'pending',
      };
      await offlineDb.putTrip(newTrip);
      await offlineDb.enqueue({
        type: 'trip_upsert',
        clientId: newTrip.clientId,
        createdAt: now,
      });
      targetTripId = newTrip.clientId;
      await selectActiveTrip(targetTripId);
    } else if (!canEditTripById(targetTripId)) {
      throw new Error('You do not have edit permission for the selected trip.');
    }

    for (const row of opts.rows) {
      const ev: EventRecord = {
        clientId: makeId(),
        tripClientId: targetTripId,
        eventDate: row.eventDate,
        eventTime: row.eventTime,
        durationMinutes: row.durationMinutes ?? null,
        location: row.location,
        address: '',
        latitude: row.latitude,
        longitude: row.longitude,
        details: row.details,
        journalEntry: '',
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        syncStatus: 'pending',
      };
      await offlineDb.putEvent(ev);
      await offlineDb.enqueue({
        type: 'event_upsert',
        clientId: ev.clientId,
        createdAt: now,
      });
    }

    await loadFromLocalDb();
    triggerSync();
  };

  const handleSaveEvent = async (data: {
    clientId?: string;
    eventDate: string;
    eventTime: string;
    durationMinutes?: number | null;
    location: string;
    address: string;
    latitude: number | null;
    longitude: number | null;
    details: string;
    journalEntry: string;
  }): Promise<EventRecord> => {
    const now = new Date().toISOString();
    let tripId = activeTrip?.clientId;

    if (!tripId) {
      const fallbackTrip: TripRecord = {
        clientId: makeId(),
        title: 'My Travel Journal',
        destination: data.location,
        startDate: data.eventDate,
        endDate: data.eventDate,
        description: '',
        archivedAt: null,
        accessRole: 'owner',
        ownerName: session?.user.name || session?.user.email || '',
        ownerEmail: session?.user.email || '',
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        syncStatus: 'pending',
      };
      await offlineDb.putTrip(fallbackTrip);
      await offlineDb.enqueue({
        type: 'trip_upsert',
        clientId: fallbackTrip.clientId,
        createdAt: now,
      });
      tripId = fallbackTrip.clientId;
      await selectActiveTrip(tripId);
    }

    const existing = data.clientId ? await offlineDb.getEventRaw(data.clientId) : undefined;
    const effectiveTripId = existing?.tripClientId || tripId;
    if (!canEditTripById(effectiveTripId) && activeTrip?.clientId === effectiveTripId && !canEditActiveTrip) {
      throw new Error('This shared trip is view-only and cannot be edited.');
    }
    const saved: EventRecord = {
      clientId: existing?.clientId || data.clientId || makeId(),
      tripClientId: effectiveTripId,
      eventDate: data.eventDate,
      eventTime: data.eventTime,
      durationMinutes: data.durationMinutes ?? null,
      location: data.location,
      address: data.address,
      latitude: data.latitude,
      longitude: data.longitude,
      details: data.details,
      journalEntry: data.journalEntry,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
      deletedAt: null,
      syncStatus: 'pending',
    };

    await offlineDb.putEvent(saved);
    await offlineDb.enqueue({
      type: 'event_upsert',
      clientId: saved.clientId,
      createdAt: now,
    });
    setSelectedEvent(saved);
    await loadFromLocalDb();
    triggerSync();
    return saved;
  };

  const handleDeleteEvent = async (clientId: string) => {
    const existing = await offlineDb.getEventRaw(clientId);
    if (!existing) return;
    if (!canEditTripById(existing.tripClientId)) return;
    const now = new Date().toISOString();
    await offlineDb.putEvent({
      ...existing,
      deletedAt: now,
      updatedAt: now,
      syncStatus: 'pending',
    });
    await offlineDb.enqueue({
      type: 'event_delete',
      clientId,
      createdAt: now,
    });
    await loadFromLocalDb();
    triggerSync();
  };

  const handleAssignCoordinates = async (event: EventRecord, lat: number, lng: number) => {
    if (!canEditTripById(event.tripClientId)) return;
    const now = new Date().toISOString();
    const updated: EventRecord = {
      ...event,
      latitude: lat,
      longitude: lng,
      updatedAt: now,
      syncStatus: 'pending',
    };
    await offlineDb.putEvent(updated);
    await offlineDb.enqueue({
      type: 'event_upsert',
      clientId: updated.clientId,
      createdAt: now,
    });
    await loadFromLocalDb();
    triggerSync();
  };

  const handleBulkShiftEvents = async (clientIds: string[], deltaDays: number) => {
    if (!Number.isInteger(deltaDays) || deltaDays === 0) {
      throw new Error('Enter a non-zero whole number of days.');
    }
    if (Math.abs(deltaDays) > 3650) {
      throw new Error('Day shift must be within ±3,650 days.');
    }
    if (!activeTrip || !canEditTripById(activeTrip.clientId)) {
      throw new Error('This trip cannot be edited.');
    }

    const uniqueIds = Array.from(new Set(clientIds));
    const now = new Date().toISOString();
    const undoEvents: Array<{ clientId: string; eventDate: string }> = [];
    let movedSelectedEvent: EventRecord | null = null;

    for (const id of uniqueIds) {
      const existing = await offlineDb.getEventRaw(id);
      if (!existing || existing.deletedAt || existing.tripClientId !== activeTrip.clientId) {
        continue;
      }
      const nextDate = shiftIsoDate(existing.eventDate, deltaDays);
      if (nextDate === existing.eventDate) {
        continue;
      }
      undoEvents.push({ clientId: existing.clientId, eventDate: existing.eventDate });
      const updated: EventRecord = {
        ...existing,
        eventDate: nextDate,
        updatedAt: now,
        syncStatus: 'pending',
      };
      await offlineDb.putEvent(updated);
      await offlineDb.enqueue({
        type: 'event_upsert',
        clientId: updated.clientId,
        createdAt: now,
      });
      if (selectedEvent?.clientId === updated.clientId) {
        movedSelectedEvent = updated;
      }
    }

    if (undoEvents.length === 0) {
      throw new Error('No selected stops had valid dates to move.');
    }

    const summary = `Moved ${undoEvents.length} ${
      undoEvents.length === 1 ? 'stop' : 'stops'
    } by ${formatDayShiftLabel(deltaDays)}`;
    const snapshot: LastMoveUndoSnapshot = {
      id: makeId(),
      tripClientId: activeTrip.clientId,
      tripTitle: activeTrip.title,
      summary,
      previousEvents: undoEvents,
      previousBookings: [],
      createdAt: now,
    };

    await offlineDb.setMeta('lastMoveUndo', snapshot);
    setLastMoveUndo(snapshot);
    if (movedSelectedEvent) {
      setSelectedEvent(movedSelectedEvent);
    }
    setSyncNotice(`${summary}.`);
    await loadFromLocalDb();
    triggerSync();
  };

  const handleUndoLastMove = async () => {
    if (!lastMoveUndo || undoBusy) return;
    if (!canEditTripById(lastMoveUndo.tripClientId)) {
      setSyncNotice('You no longer have permission to edit that trip.');
      return;
    }

    const snapshot = lastMoveUndo;
    setUndoBusy(true);
    try {
      const now = new Date().toISOString();
      let restoredCount = 0;
      let restoredSelectedEvent: EventRecord | null = null;

      if (snapshot.previousTrip) {
        const rawTrip = await offlineDb.getTripRaw(snapshot.previousTrip.clientId);
        if (rawTrip && !rawTrip.deletedAt) {
          await offlineDb.putTrip({
            ...rawTrip,
            startDate: snapshot.previousTrip.startDate,
            endDate: snapshot.previousTrip.endDate,
            updatedAt: now,
            syncStatus: 'pending',
          });
          await offlineDb.enqueue({
            type: 'trip_upsert',
            clientId: rawTrip.clientId,
            createdAt: now,
          });
          restoredCount++;
        }
      }

      for (const prev of snapshot.previousEvents) {
        const rawEv = await offlineDb.getEventRaw(prev.clientId);
        if (!rawEv || rawEv.deletedAt) continue;
        const restored: EventRecord = {
          ...rawEv,
          eventDate: prev.eventDate,
          updatedAt: now,
          syncStatus: 'pending',
        };
        await offlineDb.putEvent(restored);
        await offlineDb.enqueue({
          type: 'event_upsert',
          clientId: restored.clientId,
          createdAt: now,
        });
        if (selectedEvent?.clientId === restored.clientId) {
          restoredSelectedEvent = restored;
        }
        restoredCount++;
      }

      for (const prevBk of snapshot.previousBookings) {
        const rawBk = await offlineDb.getBookingRaw(prevBk.clientId);
        if (!rawBk || rawBk.deletedAt) continue;
        await offlineDb.putBooking({
          ...rawBk,
          checkInDate: prevBk.checkInDate,
          checkOutDate: prevBk.checkOutDate,
          updatedAt: now,
          syncStatus: 'pending',
        });
        await offlineDb.enqueue({
          type: 'booking_upsert',
          clientId: rawBk.clientId,
          createdAt: now,
        });
        restoredCount++;
      }

      await offlineDb.setMeta('lastMoveUndo', null);
      setLastMoveUndo(null);
      if (restoredSelectedEvent) {
        setSelectedEvent(restoredSelectedEvent);
      }
      setSyncNotice(
        restoredCount > 0
          ? `Undid: ${snapshot.summary}.`
          : 'Nothing left to restore for the last change.'
      );
      await loadFromLocalDb();
      triggerSync();
    } finally {
      setUndoBusy(false);
    }
  };

  const handleDismissUndo = async () => {
    await offlineDb.setMeta('lastMoveUndo', null);
    setLastMoveUndo(null);
  };

  const handleSaveBooking = async (data: {
    clientId?: string;
    name: string;
    checkInDate: string;
    checkOutDate: string;
    status: BookingStatus;
    confirmationCode: string;
    address: string;
    latitude: number | null;
    longitude: number | null;
    notes: string;
  }): Promise<BookingRecord> => {
    const now = new Date().toISOString();
    let tripId = activeTrip?.clientId;

    if (!tripId) {
      const fallbackTrip: TripRecord = {
        clientId: makeId(),
        title: 'My Travel Journal',
        destination: data.name,
        startDate: data.checkInDate,
        endDate: data.checkOutDate,
        description: '',
        accessRole: 'owner',
        ownerName: session?.user.name || session?.user.email || '',
        ownerEmail: session?.user.email || '',
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        syncStatus: 'pending',
      };
      await offlineDb.putTrip(fallbackTrip);
      await offlineDb.enqueue({
        type: 'trip_upsert',
        clientId: fallbackTrip.clientId,
        createdAt: now,
      });
      tripId = fallbackTrip.clientId;
      await selectActiveTrip(tripId);
    }

    const existing = data.clientId ? await offlineDb.getBookingRaw(data.clientId) : undefined;
    const effectiveTripId = existing?.tripClientId || tripId;
    if (
      !canEditTripById(effectiveTripId) &&
      activeTrip?.clientId === effectiveTripId &&
      !canEditActiveTrip
    ) {
      throw new Error('This shared trip is view-only and cannot be edited.');
    }

    const saved: BookingRecord = {
      clientId: existing?.clientId || data.clientId || makeId(),
      tripClientId: effectiveTripId,
      name: data.name,
      checkInDate: data.checkInDate,
      checkOutDate: data.checkOutDate,
      status: data.status,
      confirmationCode: data.confirmationCode,
      address: data.address,
      latitude: data.latitude,
      longitude: data.longitude,
      notes: data.notes,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
      deletedAt: null,
      syncStatus: 'pending',
    };

    await offlineDb.putBooking(saved);
    await offlineDb.enqueue({
      type: 'booking_upsert',
      clientId: saved.clientId,
      createdAt: now,
    });
    setSelectedBooking(saved);
    await loadFromLocalDb();
    triggerSync();
    return saved;
  };

  const handleDeleteBooking = async (clientId: string) => {
    const existing = await offlineDb.getBookingRaw(clientId);
    if (!existing) return;
    if (!canEditTripById(existing.tripClientId)) return;
    const now = new Date().toISOString();
    await offlineDb.putBooking({
      ...existing,
      deletedAt: now,
      updatedAt: now,
      syncStatus: 'pending',
    });
    await offlineDb.enqueue({
      type: 'booking_delete',
      clientId,
      createdAt: now,
    });
    await loadFromLocalDb();
    triggerSync();
  };

  const handleAssignBookingCoordinates = async (
    booking: BookingRecord,
    lat: number,
    lng: number
  ) => {
    if (!canEditTripById(booking.tripClientId)) return;
    const now = new Date().toISOString();
    const updated: BookingRecord = {
      ...booking,
      latitude: lat,
      longitude: lng,
      updatedAt: now,
      syncStatus: 'pending',
    };
    await offlineDb.putBooking(updated);
    await offlineDb.enqueue({
      type: 'booking_upsert',
      clientId: updated.clientId,
      createdAt: now,
    });
    await loadFromLocalDb();
    triggerSync();
  };

  const handleAddPackingItems = async (
    items: Array<{
      name: string;
      category: PackingCategory;
      quantity: number;
      isAutoSuggested: boolean;
      reason: string;
    }>
  ) => {
    if (!activeTrip || !canEditTripById(activeTrip.clientId) || items.length === 0) return;
    const now = new Date().toISOString();
    for (const entry of items) {
      const record: PackingItemRecord = {
        clientId: makeId(),
        tripClientId: activeTrip.clientId,
        name: entry.name.trim(),
        category: entry.category,
        quantity: Math.max(1, Math.min(99, entry.quantity || 1)),
        packed: false,
        isAutoSuggested: entry.isAutoSuggested,
        reason: entry.reason || '',
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        syncStatus: 'pending',
      };
      await offlineDb.putPackingItem(record);
      await offlineDb.enqueue({
        type: 'packing_upsert',
        clientId: record.clientId,
        createdAt: now,
      });
    }
    await loadFromLocalDb();
    triggerSync();
  };

  const handleTogglePackingItem = async (item: PackingItemRecord) => {
    if (!canEditTripById(item.tripClientId)) return;
    const now = new Date().toISOString();
    const updated: PackingItemRecord = {
      ...item,
      packed: !item.packed,
      updatedAt: now,
      syncStatus: 'pending',
    };
    await offlineDb.putPackingItem(updated);
    await offlineDb.enqueue({
      type: 'packing_upsert',
      clientId: updated.clientId,
      createdAt: now,
    });
    await loadFromLocalDb();
    triggerSync();
  };

  const handleUpdatePackingQuantity = async (item: PackingItemRecord, nextQty: number) => {
    if (!canEditTripById(item.tripClientId)) return;
    const clamped = Math.max(1, Math.min(99, nextQty));
    if (clamped === item.quantity) return;
    const now = new Date().toISOString();
    const updated: PackingItemRecord = {
      ...item,
      quantity: clamped,
      updatedAt: now,
      syncStatus: 'pending',
    };
    await offlineDb.putPackingItem(updated);
    await offlineDb.enqueue({
      type: 'packing_upsert',
      clientId: updated.clientId,
      createdAt: now,
    });
    await loadFromLocalDb();
    triggerSync();
  };

  const handleDeletePackingItem = async (clientId: string) => {
    const existing = await offlineDb.getPackingItemRaw(clientId);
    if (!existing) return;
    if (!canEditTripById(existing.tripClientId)) return;
    const now = new Date().toISOString();
    await offlineDb.putPackingItem({
      ...existing,
      deletedAt: now,
      updatedAt: now,
      syncStatus: 'pending',
    });
    await offlineDb.enqueue({
      type: 'packing_delete',
      clientId,
      createdAt: now,
    });
    await loadFromLocalDb();
    triggerSync();
  };

  const handleClearPackedItems = async () => {
    if (!activeTrip || !canEditTripById(activeTrip.clientId)) return;
    const packed = activeTripPackingItems.filter((i) => i.packed);
    if (packed.length === 0) return;
    const now = new Date().toISOString();
    for (const item of packed) {
      await offlineDb.putPackingItem({
        ...item,
        packed: false,
        updatedAt: now,
        syncStatus: 'pending',
      });
      await offlineDb.enqueue({
        type: 'packing_upsert',
        clientId: item.clientId,
        createdAt: now,
      });
    }
    await loadFromLocalDb();
    triggerSync();
  };

  const handleAddPhotos = async (eventClientId: string, fileList: FileList) => {
    const now = new Date().toISOString();
    for (const file of Array.from(fileList)) {
      const thumbBlob = await generateThumbnailBlob(file);
      const photo: PhotoRecord = {
        clientId: makeId(),
        eventClientId,
        filename: file.name,
        mimeType: file.type || 'image/jpeg',
        sizeBytes: file.size,
        caption: '',
        createdAt: now,
        deletedAt: null,
        blob: file,
        thumbBlob,
        hasLocalFile: true,
        syncStatus: 'pending',
      };
      await offlineDb.putPhoto(photo);
      await offlineDb.enqueue({
        type: 'photo_upload',
        clientId: photo.clientId,
        createdAt: now,
      });
    }
    await loadFromLocalDb();
    triggerSync();
  };

  const handleAddBookingPhotos = async (bookingClientId: string, fileList: FileList) => {
    const now = new Date().toISOString();
    for (const file of Array.from(fileList)) {
      const thumbBlob = await generateThumbnailBlob(file);
      const photo: PhotoRecord = {
        clientId: makeId(),
        eventClientId: '',
        bookingClientId,
        filename: file.name,
        mimeType: file.type || 'image/jpeg',
        sizeBytes: file.size,
        caption: '',
        createdAt: now,
        deletedAt: null,
        blob: file,
        thumbBlob,
        hasLocalFile: true,
        syncStatus: 'pending',
      };
      await offlineDb.putPhoto(photo);
      await offlineDb.enqueue({
        type: 'photo_upload',
        clientId: photo.clientId,
        createdAt: now,
      });
    }
    await loadFromLocalDb();
    triggerSync();
  };

  const handleDeletePhoto = async (clientId: string) => {
    const existing = await offlineDb.getPhotoRaw(clientId);
    if (!existing) return;
    const now = new Date().toISOString();
    await offlineDb.putPhoto({
      ...existing,
      deletedAt: now,
      blob: undefined,
      thumbBlob: undefined,
      hasLocalFile: false,
      syncStatus: 'pending',
    });
    await offlineDb.enqueue({
      type: 'photo_delete',
      clientId,
      createdAt: now,
    });
    await loadFromLocalDb();
    triggerSync();
  };

  const handleCacheFullPhoto = useCallback(
    async (clientId: string, blob: Blob) => {
      const existing = await offlineDb.getPhotoRaw(clientId);
      if (!existing || existing.deletedAt) return;
      await offlineDb.putPhoto({
        ...existing,
        blob,
        hasLocalFile: true,
      });
      await loadFromLocalDb();
    },
    [loadFromLocalDb]
  );

  const handleAddPdfs = async (
    eventClientId: string,
    items: Array<{ file: File; extractedText: string }>
  ) => {
    const now = new Date().toISOString();
    for (const { file, extractedText } of items) {
      const pdf: PdfRecord = {
        clientId: makeId(),
        eventClientId,
        bookingClientId: '',
        filename: file.name,
        mimeType: file.type || 'application/pdf',
        sizeBytes: file.size,
        extractedText,
        createdAt: now,
        deletedAt: null,
        blob: file,
        hasLocalFile: true,
        syncStatus: 'pending',
      };
      await offlineDb.putPdf(pdf);
      await offlineDb.enqueue({
        type: 'pdf_upload',
        clientId: pdf.clientId,
        createdAt: now,
      });
    }
    await loadFromLocalDb();
    triggerSync();
  };

  const handleAddBookingPdfs = async (
    bookingClientId: string,
    items: Array<{ file: File; extractedText: string }>
  ) => {
    const now = new Date().toISOString();
    for (const { file, extractedText } of items) {
      const pdf: PdfRecord = {
        clientId: makeId(),
        eventClientId: '',
        bookingClientId,
        filename: file.name,
        mimeType: file.type || 'application/pdf',
        sizeBytes: file.size,
        extractedText,
        createdAt: now,
        deletedAt: null,
        blob: file,
        hasLocalFile: true,
        syncStatus: 'pending',
      };
      await offlineDb.putPdf(pdf);
      await offlineDb.enqueue({
        type: 'pdf_upload',
        clientId: pdf.clientId,
        createdAt: now,
      });
    }
    await loadFromLocalDb();
    triggerSync();
  };

  const handleDeletePdf = async (clientId: string) => {
    const existing = await offlineDb.getPdfRaw(clientId);
    if (!existing) return;
    const now = new Date().toISOString();
    await offlineDb.putPdf({
      ...existing,
      deletedAt: now,
      blob: undefined,
      hasLocalFile: false,
      syncStatus: 'pending',
    });
    await offlineDb.enqueue({
      type: 'pdf_delete',
      clientId,
      createdAt: now,
    });
    await loadFromLocalDb();
    triggerSync();
  };

  const toggleWifiOnly = async () => {
    const next = !wifiOnlySync;
    setWifiOnlySync(next);
    await offlineDb.setMeta('wifiOnlySync', next);
    if (session && network.isOnline && (!next || network.isWifiReady)) {
      triggerSync(session, next);
    }
  };

  const openNewStop = (defaultDate?: string, coords?: { lat: number; lng: number }) => {
    if (!activeTrip && !defaultDate) {
      setEditingTrip(null);
      setTripModalOpen(true);
      return;
    }
    if (activeTrip && !canEditActiveTrip) {
      setEditingTrip(null);
      setTripModalOpen(true);
      return;
    }
    setSelectedEvent(null);
    setDrawerDefaultDate(defaultDate || activeTrip?.startDate);
    setDrawerDefaultCoords(coords || null);
    setDrawerOpen(true);
  };

  const openExistingEvent = (ev: EventRecord) => {
    setSelectedEvent(ev);
    setDrawerDefaultDate(undefined);
    setDrawerDefaultCoords(null);
    setDrawerOpen(true);
  };

  const openNewBooking = (defaultDate?: string, coords?: { lat: number; lng: number }) => {
    if (!activeTrip && !defaultDate) {
      setEditingTrip(null);
      setTripModalOpen(true);
      return;
    }
    if (activeTrip && !canEditActiveTrip) {
      setEditingTrip(null);
      setTripModalOpen(true);
      return;
    }
    setSelectedBooking(null);
    setBookingDefaultDate(defaultDate || activeTrip?.startDate);
    setBookingDefaultCoords(coords || null);
    setBookingDrawerOpen(true);
  };

  const openExistingBooking = (booking: BookingRecord) => {
    setSelectedBooking(booking);
    setBookingDefaultDate(undefined);
    setBookingDefaultCoords(null);
    setBookingDrawerOpen(true);
  };

  const handleExportTripCsv = (targetTrip: TripRecord | null = activeTrip) => {
    if (!targetTrip) return;
    const tripEvents = events.filter((e) => e.tripClientId === targetTrip.clientId);
    const tripBookings = bookings.filter((b) => b.tripClientId === targetTrip.clientId);
    const csv = buildItineraryCsv({
      trip: targetTrip,
      events: tripEvents,
      bookings: tripBookings,
    });
    const slug = slugifyTripTitle(targetTrip.title);
    downloadTextFile(`${slug}-itinerary.csv`, csv, 'text/csv;charset=utf-8');
    setSyncNotice(`Exported CSV itinerary for "${targetTrip.title}".`);
  };

  const handleExportTripPdf = async (targetTrip: TripRecord | null = activeTrip) => {
    if (!targetTrip || !session) return;
    const tripEvents = events.filter((e) => e.tripClientId === targetTrip.clientId);
    const tripBookings = bookings.filter((b) => b.tripClientId === targetTrip.clientId);
    const tripExpenses = expenses.filter((e) => e.tripClientId === targetTrip.clientId);
    setExportingPdfQuick(true);
    setSyncNotice(`Generating PDF itinerary for "${targetTrip.title}"...`);
    try {
      const pdfBytes = await buildTripReportPdf({
        trip: targetTrip,
        events: tripEvents,
        bookings: tripBookings,
        expenses: tripExpenses,
        photosByEvent,
        photosByBooking,
        pdfsByEvent,
        pdfsByBooking,
        resolvePhotoImage: (photo) =>
          resolveBrowserPhotoForPdf(photo as PhotoRecord, session.token, false),
      });
      const slug = slugifyTripTitle(targetTrip.title);
      const copy = new Uint8Array(pdfBytes);
      downloadBlobFile(`${slug}-itinerary.pdf`, new Blob([copy], { type: 'application/pdf' }));
      setSyncNotice(`Exported PDF itinerary for "${targetTrip.title}".`);
    } catch (err: unknown) {
      setSyncNotice(
        err instanceof Error ? err.message : 'Unable to generate PDF itinerary.'
      );
    } finally {
      setExportingPdfQuick(false);
    }
  };

  const handleExportActiveTripCsv = () => handleExportTripCsv(activeTrip);
  const handleExportActiveTripPdf = () => handleExportTripPdf(activeTrip);

  const handleDownloadTripBackupZip = async (
    targetClientId?: string,
    targetTitle?: string
  ) => {
    if (!session || session.user.role !== 'admin') {
      throw new Error('Administrator privileges are required to create trip backup ZIP archives.');
    }
    const clientId = targetClientId || activeTrip?.clientId;
    const title = targetTitle || activeTrip?.title || 'trip';
    if (!clientId) {
      throw new Error('No trip selected to back up.');
    }
    if (!network.isOnline) {
      throw new Error('Admin trip backup ZIP requires an active connection to the server.');
    }

    setExportingZipQuick(true);
    setSyncNotice(`Preparing admin backup ZIP for "${title}"...`);
    try {
      if (pendingCount > 0) {
        await runFullSync(session.token, false);
        await loadFromLocalDb();
      }
      const res = await fetch(
        `/api/admin/trips/${encodeURIComponent(clientId)}/backup`,
        {
          headers: { Authorization: `Bearer ${session.token}` },
        }
      );
      if (res.status === 401) {
        await handleSignOut();
        return;
      }
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        if (res.status === 403 && data?.code === 'ADMIN_VPN_REQUIRED') {
          setAdminNetworkAllowed(false);
        }
        throw new Error(data?.error || 'Failed to download trip backup ZIP.');
      }
      const blob = await res.blob();
      const slug = slugifyTripTitle(title);
      downloadBlobFile(`${slug}-backup.zip`, blob);
      setSyncNotice(`Downloaded admin backup ZIP for "${title}".`);
    } finally {
      setExportingZipQuick(false);
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-500">
        Loading journal...
      </div>
    );
  }

  if (!session) {
    return <AuthGate onAuthenticated={handleAuthenticated} />;
  }

  const isAdmin = session.user.role === 'admin';
  const canAccessAdmin = isAdmin && adminNetworkAllowed;

  const activeDrawerPhotos = selectedEvent ? photosByEvent.get(selectedEvent.clientId) || [] : [];
  const activeDrawerPdfs = selectedEvent ? pdfsByEvent.get(selectedEvent.clientId) || [] : [];
  const drawerTrip = selectedEvent
    ? trips.find((t) => t.clientId === selectedEvent.tripClientId) || activeTrip
    : activeTrip;
  const drawerReadOnly = (drawerTrip?.accessRole || 'owner') === 'view';
  const drawerOwnerLabel = drawerTrip?.ownerName || drawerTrip?.ownerEmail || '';

  const activeBookingPhotos = selectedBooking
    ? photosByBooking.get(selectedBooking.clientId) || []
    : [];
  const activeBookingPdfs = selectedBooking
    ? pdfsByBooking.get(selectedBooking.clientId) || []
    : [];
  const bookingDrawerTrip = selectedBooking
    ? trips.find((t) => t.clientId === selectedBooking.tripClientId) || activeTrip
    : activeTrip;
  const bookingDrawerReadOnly = (bookingDrawerTrip?.accessRole || 'owner') === 'view';
  const bookingDrawerOwnerLabel =
    bookingDrawerTrip?.ownerName || bookingDrawerTrip?.ownerEmail || '';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col pb-20 md:pb-10 print:pb-0 print:bg-white">
      <div className={reportModalOpen ? 'print:hidden flex flex-col flex-1' : 'flex flex-col flex-1'}>
        <OfflineIndicator pendingCount={pendingCount} />

      {/* 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
          <div className="flex items-baseline gap-2.5 whitespace-nowrap shrink-0">
            <a
              href="#agenda"
              onClick={(e) => {
                e.preventDefault();
                setView('agenda');
              }}
              className="font-display text-lg font-bold tracking-tight text-slate-900"
            >
              TravelLog
            </a>
            <span className="text-[11px] font-medium text-slate-400 tabular-nums">
              v{APP_BUILD_VERSION}
            </span>
          </div>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            {(
              [
                ['agenda', 'Agenda'],
                ['calendar', 'Calendar'],
                ['map', 'Map'],
                ['packing', 'Packing'],
                ['budget', 'Budget'],
                ['search', 'Search'],
                [
                  'archived',
                  archivedTrips.length > 0 ? `Archived (${archivedTrips.length})` : 'Archived',
                ],
                ...(canAccessAdmin ? ([['admin', 'Admin']] as const) : []),
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setView(key)}
                className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  view === key
                    ? 'border-teal-700 text-slate-900 font-semibold'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => openNewStop()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0 min-h-[38px]"
            >
              <Plus className="w-3.5 h-3.5" />
              {activeTrip && canEditActiveTrip ? 'New Stop' : 'New Trip'}
            </button>
          </div>
        </div>
      </header>

      {/* Workspace Toolbar */}
      <section className="border-b border-slate-200 bg-white">
        {/* Mobile Single-Line Toolbar + Actions Dropdown */}
        <div className="lg:hidden max-w-7xl mx-auto px-4 py-2.5 flex items-center gap-2">
          <select
            aria-label="Active trip"
            value={isViewingArchivedTrip ? '' : activeTrip?.clientId || ''}
            onChange={(e) => {
              if (e.target.value) selectActiveTrip(e.target.value);
            }}
            disabled={activeTrips.length === 0}
            className="flex-1 min-w-0 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-900 focus:border-teal-700 focus:outline-none min-h-[40px]"
          >
            {activeTrips.length === 0 ? (
              <option value="">No active trips</option>
            ) : (
              <>
                {isViewingArchivedTrip && (
                  <option value="" disabled>
                    Select active trip…
                  </option>
                )}
                {activeTrips.map((t) => (
                  <option key={t.clientId} value={t.clientId}>
                    {t.title}
                    {t.accessRole === 'view'
                      ? ' (Shared · View)'
                      : t.accessRole === 'edit'
                      ? ' (Shared · Edit)'
                      : ''}
                  </option>
                ))}
              </>
            )}
          </select>

          <button
            type="button"
            onClick={() => triggerSync()}
            disabled={isSyncing || !network.isOnline}
            aria-label={
              isSyncing
                ? 'Syncing'
                : pendingCount > 0
                ? `Sync ${pendingCount} pending changes`
                : 'Sync now'
            }
            className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 shrink-0 min-h-[40px] min-w-[40px] tabular-nums"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
            {pendingCount > 0 && <span>{pendingCount}</span>}
          </button>

          <div ref={mobileMenuRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-expanded={mobileMenuOpen}
              aria-haspopup="menu"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap min-h-[40px]"
            >
              <span>Actions</span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-slate-500 transition-transform ${
                  mobileMenuOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {mobileMenuOpen && (
              <div
                role="menu"
                aria-label="Trip and sync actions"
                className="absolute right-0 mt-1.5 w-60 rounded-xl border border-slate-200 bg-white shadow-lg py-1.5 z-40"
              >
                <div className="px-3.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Trip
                </div>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setEditingTrip(null);
                    setTripModalOpen(true);
                  }}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Plus className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                  New Trip
                </button>

                {activeTrip && isActiveTripOwner && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setShareModalOpen(true);
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Share2 className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                    Share Trip
                  </button>
                )}

                {activeTrip && canEditActiveTrip && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setEditingTrip(activeTrip);
                      setTripModalOpen(true);
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Edit3 className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    Edit Trip
                  </button>
                )}

                {activeTrip && canEditActiveTrip && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      openNewBooking(activeTrip.startDate);
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <BedDouble className="w-3.5 h-3.5 text-indigo-700 shrink-0" />
                    New Booking / Stay
                  </button>
                )}

                {activeTrip && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setReportTripClientId(null);
                      setReportModalOpen(true);
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <FileText className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                    Trip Report
                  </button>
                )}

                {activeTrip && (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={exportingPdfQuick}
                    onClick={() => {
                      setMobileMenuOpen(false);
                      handleExportActiveTripPdf();
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <FileDown className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                    {exportingPdfQuick ? 'Generating PDF...' : 'Export PDF Itinerary'}
                  </button>
                )}

                {activeTrip && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      handleExportActiveTripCsv();
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Download className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                    Export CSV Itinerary
                  </button>
                )}

                {activeTrip && canAccessAdmin && (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={exportingZipQuick || !network.isOnline}
                    onClick={() => {
                      setMobileMenuOpen(false);
                      handleDownloadTripBackupZip().catch((err) =>
                        setSyncNotice(
                          err instanceof Error ? err.message : 'Backup ZIP failed.'
                        )
                      );
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-medium text-amber-800 hover:bg-amber-50 disabled:opacity-50"
                  >
                    <FileArchive className="w-3.5 h-3.5 shrink-0" />
                    {exportingZipQuick ? 'Packaging ZIP...' : 'Admin Backup ZIP'}
                  </button>
                )}

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setCsvModalOpen(true);
                  }}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                  Import CSV
                </button>

                {activeTrip && isActiveTripOwner && !isViewingArchivedTrip && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setPendingArchiveTrip(activeTrip);
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-medium text-amber-700 hover:bg-amber-50"
                  >
                    <Archive className="w-3.5 h-3.5 shrink-0" />
                    Archive Trip
                  </button>
                )}

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setView('archived');
                  }}
                  className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <span className="flex items-center gap-2.5">
                    <Archive className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                    Archived Trips
                  </span>
                  {archivedTrips.length > 0 && (
                    <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
                      {archivedTrips.length}
                    </span>
                  )}
                </button>

                {canAccessAdmin && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setView('admin');
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Users className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                    Admin
                  </button>
                )}

                <div className="my-1 border-t border-slate-100" />
                <div className="px-3.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Sync & Account
                </div>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    toggleWifiOnly();
                  }}
                  className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <span className="flex items-center gap-2.5">
                    {network.isOnline ? (
                      <Wifi className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                    ) : (
                      <WifiOff className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                    )}
                    Wi-Fi Only Sync
                  </span>
                  <span
                    className={`text-[11px] font-semibold ${
                      wifiOnlySync ? 'text-teal-700' : 'text-slate-400'
                    }`}
                  >
                    {wifiOnlySync ? 'On' : 'Off'}
                  </span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  disabled={isSyncing || !network.isOnline}
                  onClick={() => {
                    setMobileMenuOpen(false);
                    triggerSync();
                  }}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${isSyncing ? 'animate-spin' : ''}`} />
                  {isSyncing
                    ? 'Syncing...'
                    : pendingCount > 0
                    ? `Sync Now (${pendingCount})`
                    : 'Sync Now'}
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setIcalModalOpen(true);
                  }}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <CalendarSync className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                  iCal Calendar Feed
                </button>

                <PWAInstallButton
                  variant="menu-item"
                  onComplete={() => setMobileMenuOpen(false)}
                />

                <div className="my-1 border-t border-slate-100" />

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    handleSignOut();
                  }}
                  className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-50"
                >
                  <span className="flex items-center gap-2.5">
                    <LogOut className="w-3.5 h-3.5 shrink-0" />
                    Sign out
                  </span>
                  <span className="text-[10px] text-slate-400 truncate max-w-[110px]">
                    {session.user.email}
                  </span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Desktop Full Toolbar */}
        <div className="hidden lg:flex max-w-7xl mx-auto px-6 py-3 items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="Active trip"
              value={isViewingArchivedTrip ? '' : activeTrip?.clientId || ''}
              onChange={(e) => {
                if (e.target.value) selectActiveTrip(e.target.value);
              }}
              disabled={activeTrips.length === 0}
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-900 focus:border-teal-700 focus:outline-none min-h-[40px] max-w-[240px]"
            >
              {activeTrips.length === 0 ? (
                <option value="">No active trips</option>
              ) : (
                <>
                  {isViewingArchivedTrip && (
                    <option value="" disabled>
                      Select active trip…
                    </option>
                  )}
                  {activeTrips.map((t) => (
                    <option key={t.clientId} value={t.clientId}>
                      {t.title}
                      {t.accessRole === 'view'
                        ? ' (Shared · View)'
                        : t.accessRole === 'edit'
                        ? ' (Shared · Edit)'
                        : ''}
                    </option>
                  ))}
                </>
              )}
            </select>

            <button
              type="button"
              onClick={() => {
                setEditingTrip(null);
                setTripModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap min-h-[40px]"
            >
              <Plus className="w-3.5 h-3.5 text-teal-700" />
              New Trip
            </button>

            {activeTrip && isActiveTripOwner && (
              <button
                type="button"
                onClick={() => setShareModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap min-h-[40px]"
              >
                <Share2 className="w-3.5 h-3.5 text-teal-700" />
                Share
              </button>
            )}

            {activeTrip && canEditActiveTrip && (
              <button
                type="button"
                onClick={() => {
                  setEditingTrip(activeTrip);
                  setTripModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap min-h-[40px]"
              >
                <Edit3 className="w-3.5 h-3.5 text-slate-500" />
                Edit Trip
              </button>
            )}

            {activeTrip && isActiveTripOwner && !isViewingArchivedTrip && (
              <button
                type="button"
                onClick={() => setPendingArchiveTrip(activeTrip)}
                className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-500 hover:text-amber-700 hover:bg-amber-50 min-h-[40px] min-w-[40px]"
                aria-label="Archive active trip"
                title="Archive active trip"
              >
                <Archive className="w-3.5 h-3.5" />
              </button>
            )}

            {activeTrip && canEditActiveTrip && (
              <button
                type="button"
                onClick={() => openNewBooking(activeTrip.startDate)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-medium text-indigo-800 hover:bg-indigo-100 whitespace-nowrap min-h-[40px]"
              >
                <BedDouble className="w-3.5 h-3.5 text-indigo-700" />
                Add Stay
              </button>
            )}

            {activeTrip && (
              <button
                type="button"
                onClick={() => {
                  setReportTripClientId(null);
                  setReportModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap min-h-[40px]"
              >
                <FileText className="w-3.5 h-3.5 text-teal-700" />
                Report
              </button>
            )}

            {activeTrip && (
              <div ref={exportMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setExportMenuOpen((prev) => !prev)}
                  aria-expanded={exportMenuOpen}
                  aria-haspopup="menu"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap min-h-[40px]"
                >
                  <Download className="w-3.5 h-3.5 text-teal-700" />
                  <span>Export</span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-slate-500 transition-transform ${
                      exportMenuOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {exportMenuOpen && (
                  <div
                    role="menu"
                    aria-label="Export trip itinerary"
                    className="absolute left-0 mt-1.5 w-60 rounded-xl border border-slate-200 bg-white shadow-lg py-1.5 z-40"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      disabled={exportingPdfQuick}
                      onClick={() => {
                        setExportMenuOpen(false);
                        handleExportActiveTripPdf();
                      }}
                      className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      <FileDown className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                      {exportingPdfQuick ? 'Generating PDF...' : 'Export PDF Itinerary'}
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setExportMenuOpen(false);
                        handleExportActiveTripCsv();
                      }}
                      className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                      Export CSV Itinerary
                    </button>

                    {canAccessAdmin && (
                      <>
                        <div className="my-1 border-t border-slate-100" />
                        <button
                          type="button"
                          role="menuitem"
                          disabled={exportingZipQuick || !network.isOnline}
                          onClick={() => {
                            setExportMenuOpen(false);
                            handleDownloadTripBackupZip().catch((err) =>
                              setSyncNotice(
                                err instanceof Error ? err.message : 'Backup ZIP failed.'
                              )
                            );
                          }}
                          className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-medium text-amber-800 hover:bg-amber-50 disabled:opacity-50"
                        >
                          <FileArchive className="w-3.5 h-3.5 shrink-0" />
                          {exportingZipQuick ? 'Packaging ZIP...' : 'Admin Backup ZIP'}
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={() => setCsvModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap min-h-[40px]"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-teal-700" />
              Import CSV
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <button
              type="button"
              onClick={toggleWifiOnly}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 font-medium transition-colors whitespace-nowrap min-h-[40px] ${
                wifiOnlySync
                  ? 'border-teal-200 bg-teal-50 text-teal-900'
                  : 'border-slate-200 bg-white text-slate-700'
              }`}
              title="Only synchronize journal entries, photos, and PDFs over Wi-Fi"
            >
              {network.isOnline ? (
                <Wifi className="w-3.5 h-3.5 text-teal-700" />
              ) : (
                <WifiOff className="w-3.5 h-3.5 text-amber-700" />
              )}
              {wifiOnlySync ? 'Wi-Fi Only Sync: On' : 'Wi-Fi Only Sync: Off'}
            </button>

            <button
              type="button"
              onClick={() => triggerSync()}
              disabled={isSyncing || !network.isOnline}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap min-h-[40px]"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              {isSyncing
                ? 'Syncing...'
                : pendingCount > 0
                ? `Sync (${pendingCount})`
                : 'Sync Now'}
            </button>

            <button
              type="button"
              onClick={() => setIcalModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap min-h-[40px]"
              title="Get your personal subscribable iCal feed link for mobile calendars"
            >
              <CalendarSync className="w-3.5 h-3.5 text-teal-700" />
              iCal Feed
            </button>

            <PWAInstallButton />

            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-50 whitespace-nowrap min-h-[40px]"
              title={session.user.email}
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign out
            </button>
          </div>
        </div>

        {(syncNotice || activeTrip || session.user) && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 pb-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 tabular-nums">
            <div className="flex items-center gap-2 flex-wrap">
              <span>{session.user.name || session.user.email}</span>
              <span aria-hidden="true">·</span>
              {activeTrip ? (
                <>
                  <span>{activeTrip.destination || 'Trip'}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {activeTrip.startDate} – {activeTrip.endDate}
                  </span>
                  {activeTripRole !== 'owner' && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-teal-800 font-medium">
                        Shared by {activeTrip.ownerName || activeTrip.ownerEmail || 'Owner'} ·{' '}
                        {activeTripRole === 'edit' ? 'Can edit' : 'View only'}
                      </span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span>{network.connectionType}</span>
                  {lastSyncAt && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>
                        Last synced {new Date(lastSyncAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span>v{APP_BUILD_VERSION}</span>
                </>
              ) : (
                <>
                  <span>{network.connectionType}</span>
                  <span aria-hidden="true">·</span>
                  <span>v{APP_BUILD_VERSION}</span>
                </>
              )}
            </div>
            {syncNotice && <span className="text-amber-700 font-medium">{syncNotice}</span>}
          </div>
        )}
      </section>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {isViewingArchivedTrip && activeTrip && view !== 'archived' && view !== 'admin' && (
          <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-900">
            <div className="flex items-center gap-2 min-w-0">
              <Archive className="w-4 h-4 text-amber-700 shrink-0" />
              <span className="truncate">
                Viewing archived trip <strong className="font-semibold">{activeTrip.title}</strong>
                {' '}· Hidden from the active trip dropdown.
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              <button
                type="button"
                onClick={() => setView('archived')}
                className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-medium text-amber-900 hover:bg-amber-100 min-h-[32px]"
              >
                Archived Trips
              </button>
              {activeTrips.length > 0 && (
                <button
                  type="button"
                  onClick={() => selectActiveTrip(activeTrips[0].clientId)}
                  className="rounded-lg bg-amber-700 px-3 py-1.5 font-semibold text-white hover:bg-amber-800 min-h-[32px]"
                >
                  Return to Active Trip
                </button>
              )}
            </div>
          </div>
        )}

        {lastMoveUndo && view !== 'archived' && view !== 'admin' && (
          <div className="mb-6 rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-800">
            <div className="flex items-center gap-2 min-w-0">
              <RotateCcw className="w-4 h-4 text-teal-700 shrink-0" />
              <span className="truncate">
                <strong className="font-semibold text-slate-900">{lastMoveUndo.summary}</strong>
                {activeTrip && lastMoveUndo.tripClientId !== activeTrip.clientId && (
                  <span className="text-slate-600"> · {lastMoveUndo.tripTitle}</span>
                )}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={undoBusy}
                onClick={() => handleUndoLastMove()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 font-semibold text-white hover:bg-teal-800 disabled:opacity-50 min-h-[32px]"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {undoBusy ? 'Undoing...' : 'Undo'}
              </button>
              <button
                type="button"
                aria-label="Dismiss undo notice"
                onClick={() => handleDismissUndo()}
                className="rounded-lg border border-teal-200 bg-white p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-50 min-h-[32px] min-w-[32px] flex items-center justify-center"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {view === 'agenda' && (
          <AgendaView
            trip={activeTrip}
            events={activeTripEvents}
            bookings={activeTripBookings}
            photosByEvent={photosByEvent}
            photosByBooking={photosByBooking}
            pdfsByEvent={pdfsByEvent}
            pdfsByBooking={pdfsByBooking}
            weather={weather}
            weatherLoading={weatherLoading}
            weatherError={weatherError}
            isOnline={network.isOnline}
            canEdit={canEditActiveTrip}
            onRefreshWeather={() => loadWeatherForTrip(true)}
            onEditTrip={
              activeTrip
                ? () => {
                    setEditingTrip(activeTrip);
                    setTripModalOpen(true);
                  }
                : undefined
            }
            onSelectEvent={openExistingEvent}
            onSelectBooking={openExistingBooking}
            onOpenPhoto={(list, index, title) =>
              setLightboxState({ photos: list, initialIndex: index, title })
            }
            onAddStop={(date) => openNewStop(date)}
            onAddBooking={(date) => openNewBooking(date)}
            onOpenCsvImport={() => setCsvModalOpen(true)}
            onBulkShiftEvents={handleBulkShiftEvents}
          />
        )}

        {view === 'calendar' && (
          <CalendarView
            trip={activeTrip}
            events={activeTripEvents}
            bookings={activeTripBookings}
            canEdit={canEditActiveTrip}
            calendarSettings={calendarSettings}
            onSelectEvent={openExistingEvent}
            onAddStop={(date) => openNewStop(date)}
            onSelectBooking={openExistingBooking}
            onAddBooking={(date) => openNewBooking(date)}
            onOpenIcalSettings={() => setIcalModalOpen(true)}
          />
        )}

        {view === 'map' && (
          <CartoMapView
            trip={activeTrip}
            events={activeTripEvents}
            bookings={activeTripBookings}
            photosByEvent={photosByEvent}
            canEdit={canEditActiveTrip}
            onSelectEvent={openExistingEvent}
            onSelectBooking={openExistingBooking}
            onEditTrip={
              activeTrip
                ? () => {
                    setEditingTrip(activeTrip);
                    setTripModalOpen(true);
                  }
                : undefined
            }
            onAssignCoordinates={handleAssignCoordinates}
            onAssignBookingCoordinates={handleAssignBookingCoordinates}
            onAddStopAtCoords={(lat, lng) => openNewStop(activeTrip?.startDate, { lat, lng })}
          />
        )}

        {view === 'packing' && (
          <PackingChecklistView
            trip={activeTrip}
            items={activeTripPackingItems}
            events={activeTripEvents}
            bookings={activeTripBookings}
            weather={weather}
            pdfCount={activeTripPdfCount}
            canEdit={canEditActiveTrip}
            onAddItems={handleAddPackingItems}
            onToggleItem={handleTogglePackingItem}
            onUpdateQuantity={handleUpdatePackingQuantity}
            onDeleteItem={handleDeletePackingItem}
            onClearPacked={handleClearPackedItems}
          />
        )}

        {view === 'budget' && (
          <BudgetView
            trip={activeTrip}
            expenses={activeTripExpenses}
            canEdit={canEditActiveTrip}
            onUpdateTripBudget={handleUpdateTripBudget}
            onSaveExpense={handleSaveExpense}
            onDeleteExpense={handleDeleteExpense}
          />
        )}

        {view === 'search' && (
          <SearchView
            trips={activeTrips}
            events={activeSearchEvents}
            bookings={activeSearchBookings}
            pdfs={pdfs}
            onSelectEvent={openExistingEvent}
            onSelectBooking={openExistingBooking}
          />
        )}

        {view === 'archived' && (
          <ArchivedTripsView
            archivedTrips={archivedTrips}
            activeTripClientId={activeTrip?.clientId || null}
            events={events}
            bookings={bookings}
            expenses={expenses}
            photos={photos}
            pdfs={pdfs}
            isAdmin={canAccessAdmin}
            isOnline={network.isOnline}
            onSelectTrip={handleSelectArchivedTrip}
            onOpenReport={(trip) => {
              setReportTripClientId(trip.clientId);
              setReportModalOpen(true);
            }}
            onExportCsv={(trip) => handleExportTripCsv(trip)}
            onExportPdf={(trip) => handleExportTripPdf(trip)}
            onRestoreTrip={handleRestoreTrip}
            onDownloadBackupZip={canAccessAdmin ? handleDownloadTripBackupZip : undefined}
          />
        )}

        {view === 'admin' && isAdmin && (
          adminNetworkAllowed ? (
            <AdminUsersView
              token={session.token}
              currentUser={session.user}
              calendarSettings={calendarSettings}
              onCalendarSettingsSaved={async (next) => {
                setCalendarSettings(next);
                await offlineDb.setMeta('calendarSettings', next);
              }}
              onTripsChanged={handleAdminTripsChanged}
              onDownloadTripBackup={handleDownloadTripBackupZip}
              onUnauthorized={handleSignOut}
              onVpnBlocked={() => setAdminNetworkAllowed(false)}
            />
          ) : (
            <div className="max-w-lg mx-auto my-12 rounded-2xl border border-amber-200 bg-white p-6 text-center space-y-3">
              <div className="mx-auto w-10 h-10 rounded-lg bg-amber-50 border border-amber-200 flex items-center justify-center">
                <Lock className="w-5 h-5 text-amber-800" />
              </div>
              <h2 className="font-display text-lg font-semibold text-slate-900">
                Local VPN Required
              </h2>
              <p className="text-sm text-slate-600">
                Admin pages are restricted to the local VPN. Connect to the VPN and return to access user management, trip administration, and backups.
              </p>
              <button
                type="button"
                onClick={() => setView('agenda')}
                className="inline-flex items-center justify-center rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 transition-colors"
              >
                Back to Agenda
              </button>
            </div>
          )
        )}

        <footer className="mt-10 pt-4 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500 tabular-nums">
          <span>TravelLog</span>
          <span>v{APP_BUILD_VERSION}</span>
        </footer>
      </main>

      {/* Mobile Fixed Bottom Tab Bar */}
      <nav
        aria-label="Primary mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-14 bg-white/95 backdrop-blur-md border-t border-slate-200 grid grid-cols-6 items-center"
      >
        {(
          [
            ['agenda', 'Agenda', ListTodo],
            ['calendar', 'Calendar', CalendarIcon],
            ['map', 'Map', MapIcon],
            ['packing', 'Packing', Luggage],
            ['budget', 'Budget', Wallet],
            ['search', 'Search', SearchIcon],
          ] as const
        ).map(([key, label, Icon]) => {
          const active = view === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setView(key)}
              className={`h-full flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
                active ? 'text-teal-700' : 'text-slate-500'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>
      </div>

      {/* Modals & Drawers */}
      <TripModal
        open={tripModalOpen}
        initialTrip={editingTrip}
        tripEventCount={
          editingTrip ? events.filter((e) => e.tripClientId === editingTrip.clientId).length : 0
        }
        tripBookingCount={
          editingTrip
            ? bookings.filter((b) => b.tripClientId === editingTrip.clientId).length
            : 0
        }
        authToken={session.token}
        onClose={() => setTripModalOpen(false)}
        onSave={handleSaveTrip}
      />

      <TripShareModal
        open={shareModalOpen}
        trip={activeTrip}
        token={session.token}
        onUnauthorized={handleSignOut}
        onClose={() => setShareModalOpen(false)}
      />

      <TripReportModal
        open={reportModalOpen}
        trip={reportTrip}
        events={reportTripEvents}
        bookings={reportTripBookings}
        expenses={reportTripExpenses}
        photosByEvent={photosByEvent}
        photosByBooking={photosByBooking}
        pdfsByEvent={pdfsByEvent}
        pdfsByBooking={pdfsByBooking}
        authToken={session.token}
        isAdmin={canAccessAdmin}
        onDownloadAdminBackupZip={() =>
          handleDownloadTripBackupZip(reportTrip?.clientId, reportTrip?.title)
        }
        onOpenPhoto={(list, index, title) =>
          setLightboxState({ photos: list, initialIndex: index, title })
        }
        onClose={() => {
          setReportModalOpen(false);
          setReportTripClientId(null);
        }}
      />

      <CsvImportModal
        open={csvModalOpen}
        trips={activeTrips}
        activeTripClientId={
          !activeTrip?.archivedAt
            ? activeTrip?.clientId || null
            : activeTrips[0]?.clientId || null
        }
        onClose={() => setCsvModalOpen(false)}
        onImport={handleCsvImport}
      />

      <IcalSettingsModal
        open={icalModalOpen}
        token={session.token}
        isOnline={network.isOnline}
        onUnauthorized={handleSignOut}
        onClose={() => setIcalModalOpen(false)}
      />

      <EventDetailDrawer
        open={drawerOpen}
        event={selectedEvent}
        defaultDate={drawerDefaultDate}
        defaultCoords={drawerDefaultCoords}
        photos={activeDrawerPhotos}
        pdfs={activeDrawerPdfs}
        readOnly={drawerReadOnly}
        ownerLabel={drawerOwnerLabel}
        authToken={session.token}
        onClose={() => setDrawerOpen(false)}
        onSaveEvent={handleSaveEvent}
        onDeleteEvent={handleDeleteEvent}
        onAddPhotos={handleAddPhotos}
        onDeletePhoto={handleDeletePhoto}
        onAddPdfs={handleAddPdfs}
        onDeletePdf={handleDeletePdf}
        onOpenPhoto={(list, index, title) =>
          setLightboxState({ photos: list, initialIndex: index, title })
        }
      />

      <BookingDetailDrawer
        open={bookingDrawerOpen}
        booking={selectedBooking}
        defaultDate={bookingDefaultDate}
        defaultCoords={bookingDefaultCoords}
        photos={activeBookingPhotos}
        pdfs={activeBookingPdfs}
        readOnly={bookingDrawerReadOnly}
        ownerLabel={bookingDrawerOwnerLabel}
        authToken={session.token}
        onClose={() => setBookingDrawerOpen(false)}
        onSaveBooking={handleSaveBooking}
        onDeleteBooking={handleDeleteBooking}
        onAddBookingPhotos={handleAddBookingPhotos}
        onDeletePhoto={handleDeletePhoto}
        onAddBookingPdfs={handleAddBookingPdfs}
        onDeletePdf={handleDeletePdf}
        onOpenPhoto={(list, index, title) =>
          setLightboxState({ photos: list, initialIndex: index, title })
        }
      />

      {lightboxState && (
        <PhotoLightbox
          photos={lightboxState.photos}
          initialIndex={lightboxState.initialIndex}
          title={lightboxState.title}
          authToken={session.token}
          onClose={() => setLightboxState(null)}
          onCacheFullPhoto={handleCacheFullPhoto}
        />
      )}

      <ConfirmDialog
        open={Boolean(pendingArchiveTrip)}
        title="Archive Trip?"
        message={
          pendingArchiveTrip
            ? `Archive "${pendingArchiveTrip.title}"? It will be hidden from the trip dropdown until restored by an administrator.`
            : ''
        }
        confirmLabel="Archive Trip"
        tone="amber"
        busy={archivingTripBusy}
        onCancel={() => {
          if (!archivingTripBusy) setPendingArchiveTrip(null);
        }}
        onConfirm={async () => {
          if (!pendingArchiveTrip) return;
          setArchivingTripBusy(true);
          try {
            await handleArchiveTrip(pendingArchiveTrip);
            setPendingArchiveTrip(null);
          } finally {
            setArchivingTripBusy(false);
          }
        }}
      />
    </div>
  );
}
