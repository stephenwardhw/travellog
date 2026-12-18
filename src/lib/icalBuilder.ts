import { htmlToCleanCsvText } from './csvExporter.ts';
import {
  computeEndTimeHHMM,
  formatDuration,
  normalizeDurationMinutes,
  splitCanonicalTime,
} from './timeUtils.ts';

export interface IcalTripLike {
  id: number;
  clientId: string;
  title: string;
  destination: string;
  startDate: string;
  endDate: string;
  archivedAt?: Date | string | null;
}

export interface IcalEventLike {
  clientId: string;
  tripClientId: string;
  tripId: number;
  eventDate: string;
  eventTime?: string | null;
  durationMinutes?: number | null;
  location: string;
  address?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  details?: string | null;
  journalEntry?: string | null;
  updatedAt?: Date | string | null;
  createdAt?: Date | string | null;
}

export interface IcalBookingLike {
  clientId: string;
  tripClientId: string;
  tripId: number;
  name: string;
  checkInDate: string;
  checkOutDate: string;
  status?: string | null;
  confirmationCode?: string | null;
  address?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  notes?: string | null;
  updatedAt?: Date | string | null;
  createdAt?: Date | string | null;
}

function escapeIcalText(raw: string): string {
  return (raw || '')
    .replace(/\\/g, '\\\\')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

/**
 * Folds an iCalendar line according to RFC 5545 Section 3.1 (max 75 octets per line),
 * respecting UTF-8 multi-byte character boundaries.
 */
export function foldIcalLine(line: string): string {
  const maxBytes = 75;
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= maxBytes) {
    return line;
  }

  const chunks: string[] = [];
  let currentChunk = '';
  let currentBytes = 0;
  let currentLimit = maxBytes;

  for (const ch of line) {
    const chBytes = encoder.encode(ch).length;
    if (currentBytes + chBytes > currentLimit && currentChunk.length > 0) {
      chunks.push(currentChunk);
      currentChunk = ` ${ch}`;
      currentBytes = 1 + chBytes;
      currentLimit = maxBytes;
    } else {
      currentChunk += ch;
      currentBytes += chBytes;
    }
  }

  if (currentChunk.length > 0) {
    chunks.push(currentChunk);
  }

  return chunks.join('\r\n');
}

function isValidIsoDate(dateStr: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test((dateStr || '').trim());
}

function compactIsoDate(dateStr: string): string {
  return (dateStr || '').trim().replace(/-/g, '');
}

function addDaysToIsoDate(dateStr: string, daysToAdd: number): string {
  const [y, m, d] = (dateStr || '').split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const dt = new Date(Date.UTC(y, m - 1, d + daysToAdd));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function formatUtcStamp(value: Date | string | null | undefined, fallbackIso: string): string {
  const parsed = value ? new Date(value) : new Date(fallbackIso);
  const dt = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  const hh = String(dt.getUTCHours()).padStart(2, '0');
  const mm = String(dt.getUTCMinutes()).padStart(2, '0');
  const ss = String(dt.getUTCSeconds()).padStart(2, '0');
  return `${y}${m}${d}T${hh}${mm}${ss}Z`;
}

function buildLocationLabel(name: string, address?: string | null): string {
  const cleanName = (name || '').trim();
  const cleanAddress = (address || '').trim();
  if (!cleanAddress) return cleanName;
  if (!cleanName) return cleanAddress;
  if (cleanAddress.toLowerCase().includes(cleanName.toLowerCase())) {
    return cleanAddress;
  }
  return `${cleanName}, ${cleanAddress}`;
}

function buildMapLinks(input: {
  name?: string | null;
  address?: string | null;
  latitude?: number | null;
  longitude?: number | null;
}): {
  googleMapsUrl: string | null;
  appleMapsUrl: string | null;
  geoValue: string | null;
  coordsLabel: string | null;
} {
  const hasCoords =
    input.latitude !== null &&
    input.latitude !== undefined &&
    input.longitude !== null &&
    input.longitude !== undefined &&
    Number.isFinite(Number(input.latitude)) &&
    Number.isFinite(Number(input.longitude));

  const queryLabel = (input.address || input.name || '').trim();

  if (hasCoords) {
    const lat = Number(input.latitude);
    const lng = Number(input.longitude);
    const googleMapsUrl = `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(6)},${lng.toFixed(6)}`;
    const appleMapsUrl = `https://maps.apple.com/?ll=${lat.toFixed(6)},${lng.toFixed(6)}${
      queryLabel ? `&q=${encodeURIComponent(queryLabel)}` : ''
    }`;
    return {
      googleMapsUrl,
      appleMapsUrl,
      geoValue: `${lat.toFixed(6)};${lng.toFixed(6)}`,
      coordsLabel: `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
    };
  }

  if (queryLabel) {
    const encoded = encodeURIComponent(queryLabel);
    return {
      googleMapsUrl: `https://www.google.com/maps/search/?api=1&query=${encoded}`,
      appleMapsUrl: `https://maps.apple.com/?q=${encoded}`,
      geoValue: null,
      coordsLabel: null,
    };
  }

  return {
    googleMapsUrl: null,
    appleMapsUrl: null,
    geoValue: null,
    coordsLabel: null,
  };
}

export function buildUserItineraryIcal(input: {
  userName?: string | null;
  includeArchived: boolean;
  scopeLabel?: string;
  trips: IcalTripLike[];
  events: IcalEventLike[];
  bookings: IcalBookingLike[];
}): string {
  const nowFallbackIso = new Date().toISOString();
  const tripById = new Map<number, IcalTripLike>(input.trips.map((t) => [t.id, t]));

  const scopeLabel =
    input.scopeLabel || (input.includeArchived ? 'All Trips' : 'Active Trips');
  const calName = input.userName?.trim()
    ? `TravelLog (${input.userName.trim()} - ${scopeLabel})`
    : `TravelLog Itinerary (${scopeLabel})`;

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//TravelLog//TravelLog Itinerary Calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcalText(calName)}`,
    `X-WR-CALDESC:${escapeIcalText(
      `Stays and itinerary stops synced from TravelLog (${scopeLabel}).`
    )}`,
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    'X-PUBLISHED-TTL:PT1H',
  ];

  const sortedBookings = [...input.bookings].sort((a, b) =>
    (a.checkInDate || '').localeCompare(b.checkInDate || '')
  );

  for (const bk of sortedBookings) {
    const trip = tripById.get(bk.tripId);
    if (!trip || !isValidIsoDate(bk.checkInDate)) continue;

    const validOut =
      isValidIsoDate(bk.checkOutDate) && bk.checkOutDate >= bk.checkInDate
        ? bk.checkOutDate
        : bk.checkInDate;
    const exclusiveOutDate = addDaysToIsoDate(validOut, 1);

    const isConfirmed = bk.status === 'confirmed';
    const statusLabel = isConfirmed ? 'Confirmed' : 'Unconfirmed';
    const locationLabel = buildLocationLabel(bk.name, bk.address);
    const mapLinks = buildMapLinks({
      name: bk.name,
      address: bk.address,
      latitude: bk.latitude,
      longitude: bk.longitude,
    });
    const plainNotes = htmlToCleanCsvText(bk.notes);

    const descParts: string[] = [
      `Trip: ${trip.title}${trip.destination ? ` (${trip.destination})` : ''}`,
      'Type: Stay / Accommodation',
      `Status: ${statusLabel}`,
      bk.confirmationCode?.trim() ? `Confirmation Code: ${bk.confirmationCode.trim()}` : '',
      `Check-in: ${bk.checkInDate}`,
      `Check-out: ${validOut}`,
      bk.address?.trim() ? `Address: ${bk.address.trim()}` : '',
      mapLinks.coordsLabel ? `Coordinates: ${mapLinks.coordsLabel}` : '',
      mapLinks.googleMapsUrl ? `Google Maps: ${mapLinks.googleMapsUrl}` : '',
      mapLinks.appleMapsUrl ? `Apple Maps: ${mapLinks.appleMapsUrl}` : '',
    ].filter(Boolean);

    if (plainNotes) {
      descParts.push('', `Notes:\n${plainNotes}`);
    }

    lines.push('BEGIN:VEVENT');
    lines.push(`UID:stay-${bk.clientId}@travellog`);
    lines.push(`DTSTAMP:${formatUtcStamp(bk.updatedAt || bk.createdAt, nowFallbackIso)}`);
    lines.push(`DTSTART;VALUE=DATE:${compactIsoDate(bk.checkInDate)}`);
    lines.push(`DTEND;VALUE=DATE:${compactIsoDate(exclusiveOutDate)}`);
    lines.push('TRANSP:TRANSPARENT');
    lines.push(`STATUS:${isConfirmed ? 'CONFIRMED' : 'TENTATIVE'}`);
    lines.push('CATEGORIES:Stay');
    lines.push(
      `SUMMARY:${escapeIcalText(`[${trip.title}] Stay: ${bk.name} (${statusLabel})`)}`
    );
    if (locationLabel) {
      lines.push(`LOCATION:${escapeIcalText(locationLabel)}`);
    }
    if (mapLinks.geoValue) {
      lines.push(`GEO:${mapLinks.geoValue}`);
    }
    if (mapLinks.googleMapsUrl) {
      lines.push(`URL:${mapLinks.googleMapsUrl}`);
    }
    lines.push(`DESCRIPTION:${escapeIcalText(descParts.join('\n'))}`);
    lines.push('END:VEVENT');
  }

  const sortedEvents = [...input.events].sort((a, b) => {
    const dCmp = (a.eventDate || '').localeCompare(b.eventDate || '');
    if (dCmp !== 0) return dCmp;
    return (a.eventTime || '').localeCompare(b.eventTime || '');
  });

  for (const ev of sortedEvents) {
    const trip = tripById.get(ev.tripId);
    if (!trip || !isValidIsoDate(ev.eventDate)) continue;

    const cleanTime = (ev.eventTime || '').trim();
    const timeParts = cleanTime ? splitCanonicalTime(cleanTime) : null;
    const explicitDuration = normalizeDurationMinutes(ev.durationMinutes);
    const durationLabel = formatDuration(explicitDuration);

    const locationLabel = buildLocationLabel(ev.location, ev.address);
    const mapLinks = buildMapLinks({
      name: ev.location,
      address: ev.address,
      latitude: ev.latitude,
      longitude: ev.longitude,
    });
    const plainDetails = htmlToCleanCsvText(ev.details);
    const plainJournal = htmlToCleanCsvText(ev.journalEntry);

    const descParts: string[] = [
      `Trip: ${trip.title}${trip.destination ? ` (${trip.destination})` : ''}`,
      'Type: Itinerary Stop',
      `Date: ${ev.eventDate}${timeParts ? ` at ${cleanTime}` : ' (All day)'}`,
      durationLabel ? `Duration: ${durationLabel}` : '',
      ev.address?.trim() ? `Address: ${ev.address.trim()}` : '',
      mapLinks.coordsLabel ? `Coordinates: ${mapLinks.coordsLabel}` : '',
      mapLinks.googleMapsUrl ? `Google Maps: ${mapLinks.googleMapsUrl}` : '',
      mapLinks.appleMapsUrl ? `Apple Maps: ${mapLinks.appleMapsUrl}` : '',
    ].filter(Boolean);

    if (plainDetails) {
      descParts.push('', `Details:\n${plainDetails}`);
    }
    if (plainJournal) {
      descParts.push('', `Journal Entry:\n${plainJournal}`);
    }

    lines.push('BEGIN:VEVENT');
    lines.push(`UID:stop-${ev.clientId}@travellog`);
    lines.push(`DTSTAMP:${formatUtcStamp(ev.updatedAt || ev.createdAt, nowFallbackIso)}`);

    if (timeParts) {
      const startCompact = `${compactIsoDate(ev.eventDate)}T${String(timeParts.hour24).padStart(
        2,
        '0'
      )}${String(timeParts.minute).padStart(2, '0')}00`;
      const effectiveDuration = explicitDuration || 60; // Default 1-hour calendar block when no explicit duration
      const endInfo = computeEndTimeHHMM(cleanTime, effectiveDuration)!;
      const endDateIso =
        endInfo.dayOffset > 0
          ? addDaysToIsoDate(ev.eventDate, endInfo.dayOffset)
          : ev.eventDate;
      const endParts = splitCanonicalTime(endInfo.endTime)!;
      const endCompact = `${compactIsoDate(endDateIso)}T${String(endParts.hour24).padStart(
        2,
        '0'
      )}${String(endParts.minute).padStart(2, '0')}00`;

      lines.push(`DTSTART:${startCompact}`);
      lines.push(`DTEND:${endCompact}`);
      lines.push('TRANSP:OPAQUE');
    } else {
      lines.push(`DTSTART;VALUE=DATE:${compactIsoDate(ev.eventDate)}`);
      lines.push(`DTEND;VALUE=DATE:${compactIsoDate(addDaysToIsoDate(ev.eventDate, 1))}`);
      lines.push('TRANSP:TRANSPARENT');
    }

    lines.push('STATUS:CONFIRMED');
    lines.push('CATEGORIES:Itinerary Stop');
    lines.push(`SUMMARY:${escapeIcalText(`[${trip.title}] ${ev.location}`)}`);
    if (locationLabel) {
      lines.push(`LOCATION:${escapeIcalText(locationLabel)}`);
    }
    if (mapLinks.geoValue) {
      lines.push(`GEO:${mapLinks.geoValue}`);
    }
    if (mapLinks.googleMapsUrl) {
      lines.push(`URL:${mapLinks.googleMapsUrl}`);
    }
    lines.push(`DESCRIPTION:${escapeIcalText(descParts.join('\n'))}`);
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');

  return `${lines.map(foldIcalLine).join('\r\n')}\r\n`;
}
