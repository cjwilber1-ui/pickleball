import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Analytics } from '@vercel/analytics/react';
import { createClient } from '@supabase/supabase-js';
import {
  CalendarDays, Clock3, MapPin, Plus, Users, ArrowLeft,
  Share2, X, Check, Copy, ShieldCheck, LogOut, CalendarX, CalendarPlus, Lock, Pencil, Bell, BellOff, Download
} from 'lucide-react';
import './style.css';
import {
  installMetadata, registerWorker, pushSupport, getPushState, getPushPreferences,
  enablePush, disablePush, savePushPreferences, syncPushBookings, testPush,
  setPushWatch
} from './push.js';

installMetadata();
registerWorker().catch(() => { /* Booking remains usable without push. */ });

const url = import.meta.env.VITE_SUPABASE_URL;
const anon = import.meta.env.VITE_SUPABASE_ANON_KEY;
const supabase = url && anon ? createClient(url, anon) : null;

const LOCATIONS = {
  Alfreton: 2,
  Ripley: 4,
  Heanor: 4
};

function futureDate(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

const demo = [
  {
    id: 'demo-1',
    public_code: 'DEMA23',
    event_date: futureDate(2),
    start_time: '10:00',
    end_time: '12:00',
    location: 'Alfreton',
    courts: 2,
    creator_name: 'Jamie',
    organiser_tokens: [],
    bookings: [
      { id: 'b1', player_name: 'Jamie', slot: 'full' },
      { id: 'b2', player_name: 'Alex', slot: 'full' },
      { id: 'b3', player_name: 'Sam', slot: 'first' },
      { id: 'b4', player_name: 'Chris', slot: 'second' }
    ]
  },
  {
    id: 'demo-2',
    public_code: 'DEMB24',
    event_date: futureDate(4),
    start_time: '18:00',
    end_time: '20:00',
    location: 'Ripley',
    courts: 2,
    creator_name: 'Morgan',
    organiser_tokens: [],
    bookings: [
      { id: 'b5', player_name: 'Morgan', slot: 'full' },
      { id: 'b6', player_name: 'Taylor', slot: 'full' },
      { id: 'b7', player_name: 'Riley', slot: 'full' }
    ]
  },
  {
    id: 'demo-3',
    public_code: 'DEMC25',
    event_date: futureDate(6),
    start_time: '09:30',
    end_time: '11:30',
    location: 'Heanor',
    courts: 3,
    creator_name: 'Jordan',
    organiser_tokens: [],
    bookings: [
      { id: 'b8', player_name: 'Jordan', slot: 'first' },
      { id: 'b9', player_name: 'Casey', slot: 'second' }
    ]
  }
];

// All human-readable dates use UK ordinal days, including 11th–13th.
const ordinalDay = day => {
  const n = Number(day);
  const lastTwo = n % 100;
  const suffix = lastTwo >= 11 && lastTwo <= 13
    ? 'th'
    : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th');
  return `${n}${suffix}`;
};

function formatDisplayDate(d, { weekday, month }) {
  const date = new Date(d + 'T12:00:00');
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', {
    weekday, month, day: 'numeric'
  }).formatToParts(date).map(part =>
    part.type === 'day' ? ordinalDay(part.value) : part.value
  ).join('');
}

const fmtDate = d => formatDisplayDate(d, { weekday: 'long', month: 'long' });
const fmtShort = d => formatDisplayDate(d, { weekday: 'short', month: 'short' });

const mins = t => {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};

const duration = e => mins(e.end_time) - mins(e.start_time);

// Use the singular noun only for exactly one, including numeric strings.
const pluralWord = (count, singular, plural = singular + 's') =>
  Number(count) === 1 ? singular : plural;

const counts = e => {
  const first = e.bookings.filter(
    b => b.slot === 'full' || b.slot === 'first'
  ).length;

  const second = e.bookings.filter(
    b => b.slot === 'full' || b.slot === 'second'
  ).length;

  // One-off capacity limit for the Ripley session 5PRMAP.
  const cap = e.public_code === '5PRMAP'
    ? Math.min(16, e.courts * 5)
    : e.courts * 5;

  return {
    first,
    second,
    cap,
    available: Math.min(cap - first, cap - second)
  };
};

// A session can have an unavailable booking option even when another is open.
function availableBookingSlots(event) {
  const c = counts(event);
  return {
    full: c.first < c.cap && c.second < c.cap,
    first: duration(event) >= 120 && c.first < c.cap,
    second: duration(event) >= 120 && c.second < c.cap
  };
}

// Capacity conflicts are distinct from duplicate names, changed events and
// connection failures. Preserve those original messages.
function isBookingCapacityError(error) {
  return /no (?:more )?spaces? (?:remain|left|available)|(?:event|session|slot) (?:is )?(?:already )?full|fully booked/i
    .test(error?.message || '');
}

function bookingSlotBecameUnavailable(previous, current, eventId, slot) {
  return previous?.eventId === eventId &&
    previous.slots[slot] === true && current[slot] === false;
}

function reopenedBookingSlots(before, afterRemoval, refreshed) {
  if (!refreshed) return [];
  const previous = availableBookingSlots(before);
  const expected = availableBookingSlots(afterRemoval);
  const current = availableBookingSlots(refreshed);
  return ['full', 'first', 'second'].filter(slot =>
    !previous[slot] && expected[slot] && current[slot]);
}

function bookingCancellationMessage(event, slot, own, cancelledSlot = slot) {
  const time = `${event.start_time.slice(0, 5)} – ${event.end_time.slice(0, 5)}`;
  const portionFor = value => value === 'first' ? ' for the first hour'
    : value === 'second' ? (duration(event) === 120 ? ' for the second hour' : ' for the remainder after the first hour')
    : '';
  const portion = portionFor(slot);
  const cancelledPortion = portionFor(cancelledSlot);
  const when = `on ${fmtDate(event.event_date)} between ${time} at ${event.location}`;
  if (own && slot !== cancelledSlot) {
    return `I can no longer attend ${when}${cancelledPortion ? ' –' + cancelledPortion : ''}. A space is now available${portion}. Book it while you can!`;
  }
  return own
    ? `I can no longer attend ${when}${portion ? ' –' + portion : ''}. Book my space while you can!`
    : `A space has become available ${when}${portion ? ' –' + portion : ''}. Book the space while you can!`;
}

function demoContribution(event, token) {
  return (event.organiser_contributions || []).find(c => c.token === token);
}

function keepBookingsForCapacity(bookings, cap) {
  let first = 0, second = 0;
  const kept = [], removed = [];
  for (const b of bookings) {
    const usesFirst = b.slot === 'full' || b.slot === 'first';
    const usesSecond = b.slot === 'full' || b.slot === 'second';
    if ((usesFirst && first >= cap) || (usesSecond && second >= cap)) {
      removed.push(b.id);
    } else {
      kept.push(b);
      if (usesFirst) first++;
      if (usesSecond) second++;
    }
  }
  return { kept, removed };
}

function eventHasStarted(event, timestamp = Date.now()) {
  return ukWallClockKey(timestamp) >=
    event.event_date + 'T' + event.start_time.slice(0, 5) + ':00';
}

function sameEventSchedule(a, b) {
  return a.event_date === b.event_date &&
    a.start_time.slice(0, 5) === b.start_time.slice(0, 5) &&
    a.end_time.slice(0, 5) === b.end_time.slice(0, 5) &&
    a.location.trim().toLowerCase() === b.location.trim().toLowerCase();
}

const tokenKey = id => `court-booking-token-${id}`;
const organiserKey = id => `court-organiser-${id}`;

// Temporary, one-off transfer for Jamie Booth. Remove after 2 January 2027.
// The server verifies the existing booking credentials; names alone never
// grant access. Neither the organiser nor anyone else needs to see the token.
async function syncJamieBooking(loadedEvents) {
  const targetId = '06836998-b6d6-4854-a9de-7e20bedb2c8e';
  const sourceIds = [
    'ea1a5b9a-e70c-4445-81c4-743458ce5e06',
    '27dafc76-687c-4c64-96ad-c59201fcad77'
  ];

  const event = loadedEvents.find(e => e.public_code === '99C3QB' &&
    e.bookings.some(b => b.id === targetId));
  if (!event || eventHasEnded(event)) return;
  const target = event.bookings.find(b => b.id === targetId);
  const transferred = target.player_name.trim().toLowerCase() === 'jamie booth';
  if (!transferred && target.player_name.trim().toLowerCase() !== 'jamie') return;

  try {
    const sourceTokens = sourceIds.map(id => localStorage.getItem(tokenKey(id))).filter(Boolean);
    const existingToken = localStorage.getItem(tokenKey(targetId));
    // A previously synced browser has no further work to do.
    if (transferred && existingToken && sourceTokens.includes(existingToken)) return;

    const candidates = [...new Set([
      ...sourceTokens,
      ...(transferred && existingToken ? [existingToken] : [])
    ])];
    let invalidOldToken = false;
    for (const token of candidates) {
      const { data, error } = await supabase.rpc('claim_jamie_booking', { p_token: token });
      if (error) continue;
      if (data === true) {
        localStorage.setItem(tokenKey(targetId), token);
        target.player_name = 'Jamie Booth';
        return;
      }
      if (transferred && token === existingToken && data === false) invalidOldToken = true;
    }

    // Once the transfer is visible, remove the original browser's revoked token
    // so it does not incorrectly display the You're in! badge.
    if (invalidOldToken && localStorage.getItem(tokenKey(targetId)) === existingToken) {
      localStorage.removeItem(tokenKey(targetId));
    }
  } catch {
    // No effect on normal bookings if storage or the temporary RPC is unavailable.
  }
}


// Public links use a short code; database operations still use the UUID.
function eventReferenceFromUrl() {
  const match = window.location.pathname.match(/^\/e\/([2-9A-HJ-NP-Z]{6})\/?$/i);
  if (match) return match[1].toUpperCase();

  return new URLSearchParams(window.location.search).get('event') || null;
}

function eventMatchesReference(event, reference) {
  return !!reference && (
    event.id === reference ||
    (!!event.public_code && event.public_code === reference.toUpperCase())
  );
}

function eventPath(event) {
  if (event.public_code && /^[2-9A-HJ-NP-Z]{6}$/.test(event.public_code)) {
    return `/e/${event.public_code}`;
  }
  // Legacy links remain supported, including during a staged deployment.
  return `/?event=${encodeURIComponent(event.id)}`;
}

// Only used by the offline/demo version. Shared events use the server RPC.
function demoOrganiserCode(existingTokens = []) {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let code;
  do {
    code = Array.from(
      crypto.getRandomValues(new Uint8Array(5)),
      value => alphabet[value % alphabet.length]
    ).join('');
  } while (existingTokens.includes(code));
  return code;
}

function demoEventCode(events) {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let code;
  do {
    code = Array.from(
      crypto.getRandomValues(new Uint8Array(6)),
      value => alphabet[value % alphabet.length]
    ).join('');
  } while (events.some(event => event.public_code === code));
  return code;
}

// Convert a UK wall-clock time to UTC, including GMT/BST. Calendar apps
// can then display the correct instant even on devices in another time zone.
function ukCalendarDate(date, time) {
  const target = Date.parse(date + 'T' + time.slice(0, 5) + ':00Z');
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hourCycle: 'h23'
  });
  let instant = target;
  for (let i = 0; i < 4; i++) {
    const parts = Object.fromEntries(
      formatter.formatToParts(new Date(instant)).map(p => [p.type, p.value])
    );
    const wall = Date.UTC(+parts.year, +parts.month - 1, +parts.day,
      +parts.hour, +parts.minute, +parts.second);
    if (wall === target) return new Date(instant);
    instant += target - wall;
  }
  throw new Error('This time falls in the UK clock change. Please check the session time.');
}

// Match session availability to UK local date/time, not UTC midnight.
const ukWallClockFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/London',
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
  hourCycle: 'h23'
});

function ukWallClockKey(timestamp = Date.now()) {
  const parts = Object.fromEntries(
    ukWallClockFormatter.formatToParts(new Date(timestamp)).map(p => [p.type, p.value])
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}`;
}

function ukDateKey(timestamp = Date.now()) {
  return ukWallClockKey(timestamp).slice(0, 10);
}

function eventHasEnded(event, timestamp = Date.now()) {
  if (!event?.event_date || !event?.end_time) return false;
  try {
    const seconds = Number(event.end_time.split(':')[2] || 0);
    const end = ukCalendarDate(event.event_date, event.end_time).getTime() + seconds * 1000;
    return timestamp >= end;
  } catch {
    // A wall-clock comparison is a safe fallback around the spring clock change.
    return ukWallClockKey(timestamp) >=
      event.event_date + 'T' + event.end_time.slice(0, 5) + ':00';
  }
}

const calendarStamp = date => date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
const calendarEscape = text => String(text)
  .replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n')
  .replace(/;/g, '\\;').replace(/,/g, '\\,');

function calendarDetails(event, slot = 'full') {
  const canSplit = duration(event) >= 120;
  const chosen = canSplit && ['first', 'second'].includes(slot) ? slot : 'full';
  const split = addHour(event.start_time);
  const startTime = chosen === 'second' ? split : event.start_time.slice(0, 5);
  const endTime = chosen === 'first' ? split : event.end_time.slice(0, 5);
  return {
    title: `Pickleball – ${event.location}`,
    location: event.location,
    date: event.event_date,
    startTime, endTime, slot: chosen,
    url: new URL(eventPath(event), window.location.origin).href,
    uid: `${event.public_code || event.id}-${chosen}@${window.location.hostname}`
  };
}

function calendarFile(details) {
  const start = calendarStamp(ukCalendarDate(details.date, details.startTime));
  const end = calendarStamp(ukCalendarDate(details.date, details.endTime));
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Pickleball//Calendar//EN',
    'CALSCALE:GREGORIAN', 'BEGIN:VEVENT',
    'UID:' + calendarEscape(details.uid),
    'DTSTAMP:' + calendarStamp(new Date()),
    'DTSTART:' + start, 'DTEND:' + end,
    'SUMMARY:' + calendarEscape(details.title),
    'LOCATION:' + calendarEscape(details.location),
    'DESCRIPTION:' + calendarEscape('View your session: ' + details.url),
    'URL:' + details.url, 'END:VEVENT', 'END:VCALENDAR'
  ];
  // Fold content lines at 75 UTF-8 bytes, as required by iCalendar.
  const encoder = new TextEncoder();
  const fold = line => {
    let result = '', part = '';
    for (const character of line) {
      if (encoder.encode(part + character).length > 75) {
        result += part + '\r\n';
        part = ' ';
      }
      part += character;
    }
    return result + part;
  };
  return lines.map(fold).join('\r\n') + '\r\n';
}

function googleCalendarUrl(details) {
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: details.title,
    dates: calendarStamp(ukCalendarDate(details.date, details.startTime)) + '/' +
      calendarStamp(ukCalendarDate(details.date, details.endTime)),
    ctz: 'Europe/London',
    location: details.location,
    details: 'View your session: ' + details.url
  });
  return 'https://calendar.google.com/calendar/render?' + params.toString();
}

// Prefer a calendar appropriate for the device, but keep fallbacks.
function calendarPlatform(nav = navigator) {
  const ua = nav.userAgent || '';
  const platform = nav.userAgentData?.platform || nav.platform || '';
  if (/android/i.test(ua + ' ' + platform)) return 'android';
  // iPadOS may advertise itself as a Mac when using desktop browsing.
  if (/iPhone|iPad|iPod/i.test(ua + ' ' + platform) ||
      (/Mac/i.test(platform) && (nav.maxTouchPoints || 0) > 1)) {
    return 'ios';
  }
  if (/Mac/i.test(platform + ' ' + ua)) return 'mac';
  if (/Win/i.test(platform) || /Windows/i.test(ua)) return 'windows';
  return 'other';
}

function calendarChoices(platform) {
  if (platform === 'ios' || platform === 'mac') {
    return [
      { kind: 'ics', label: 'Add to Apple Calendar' },
      { kind: 'google', label: 'Google Calendar' }
    ];
  }
  if (platform === 'android') {
    return [
      { kind: 'google', label: 'Add to Google Calendar' },
      { kind: 'ics', label: 'Add to other calendar' }
    ];
  }
  if (platform === 'windows') {
    return [
      { kind: 'outlook', label: 'Add to Outlook Calendar' },
      { kind: 'google', label: 'Google Calendar' },
      { kind: 'ics', label: 'Download calendar invitation' }
    ];
  }
  return [
    { kind: 'ics', label: 'Add to calendar' },
    { kind: 'google', label: 'Google Calendar' }
  ];
}

function outlookCalendarUrl(details) {
  const params = new URLSearchParams({
    path: '/calendar/action/compose',
    rru: 'addevent',
    startdt: ukCalendarDate(details.date, details.startTime).toISOString(),
    enddt: ukCalendarDate(details.date, details.endTime).toISOString(),
    subject: details.title,
    location: details.location,
    body: 'View your session: ' + details.url
  });
  return 'https://outlook.live.com/calendar/0/deeplink/compose?' + params.toString();
}

function downloadCalendar(details) {
  const blob = new Blob([calendarFile(details)], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `pickleball-${details.date}-${details.slot}.ics`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// A native dialog supplies modal focus handling and an accessible backdrop.
// CSS positions it as a content-height, full-width bottom sheet.
function BottomSheet({ title, busy = false, onClose, children, extraClass = '' }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog.open) dialog.showModal();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog.querySelector('[data-sheet-focus]')?.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = previousOverflow;
      if (dialog.open) dialog.close();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={`court-sheet ${extraClass}`}
      aria-labelledby="court-sheet-title"
      onCancel={e => { e.preventDefault(); if (!busy) onClose(); }}
      onClick={e => {
        if (e.target !== e.currentTarget || busy) return;
        const r = e.currentTarget.getBoundingClientRect();
        if (e.clientY < r.top || e.clientY > r.bottom ||
            e.clientX < r.left || e.clientX > r.right) onClose();
      }}
    >
      <div className="court-sheet-content">
        <div className="court-sheet-header">
          <h2 id="court-sheet-title" tabIndex={-1} data-sheet-focus>{title}</h2>
          <button type="button" className="icon-button" onClick={onClose}
            disabled={busy} aria-label="Close dialog"><X/></button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

const CREATE_STEPS = ['When?', 'What time?', 'Where?', 'How many courts?', "Who's organising?", 'Check your booking'];
const CREATE_SUMMARY_STEP = 5;

function initialCreateForm() {
  return { event_date: '', start_time: '18:00', end_time: '20:00',
    location: '', courts: '', creator_name: '', playing: true, playingSlot: 'full' };
}

function matchingCreateEvent(events, draft) {
  if (!draft.event_date || !draft.location || !draft.start_time || !draft.end_time) return null;
  return events.find(e => !eventHasEnded(e) && sameEventSchedule(e, draft)) || null;
}

function createCourtLimit(events, draft) {
  return Math.max(0, (LOCATIONS[draft.location] || 0) - (matchingCreateEvent(events, draft)?.courts || 0));
}

function validTimeValue(value) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function createStepErrors(step, draft, events) {
  const errors = {};
  if (step === 0) {
    if (!draft.event_date) errors.event_date = 'Choose an event date.';
    else if (draft.event_date < ukDateKey()) errors.event_date = 'Choose today or a future date.';
  }
  if (step === 1) {
    const startValid = validTimeValue(draft.start_time);
    const endValid = validTimeValue(draft.end_time);
    if (!startValid && !endValid) {
      errors.start_time = errors.end_time = 'Enter a start time and an end time.';
    } else if (!startValid) errors.start_time = 'Enter a start time.';
    else if (!endValid) errors.end_time = 'Enter an end time.';
    else if (mins(draft.end_time) <= mins(draft.start_time)) {
      errors.start_time = errors.end_time = 'End time must be after start time.';
    } else if (eventHasEnded(draft)) {
      errors.start_time = errors.end_time = 'Choose a session time that has not already ended.';
    }
  }
  if (step === 2 && !LOCATIONS[draft.location]) errors.location = 'Choose a location.';
  if (step === 3) {
    const limit = createCourtLimit(events, draft);
    const selected = Number(draft.courts);
    if (limit === 0) errors.courts = 'No more courts can be added. Change the date, time or location.';
    else if (!Number.isInteger(selected) || selected < 1) errors.courts = 'Choose how many courts you have booked.';
    else if (selected > limit) errors.courts = limit === 1 ? 'Only 1 court is available. Choose 1 court.' : `Choose between 1 and ${limit} courts.`;
  }
  if (step === 4) {
    if (!draft.creator_name.trim()) errors.creator_name = 'Enter your name.';
    else if (draft.creator_name.trim().length > 50) errors.creator_name = 'Enter a name of up to 50 characters.';
    if (draft.playing && (!['full','first','second'].includes(draft.playingSlot) ||
        (draft.playingSlot !== 'full' && duration(draft) < 120))) errors.playingSlot = 'Choose your playing time.';
  }
  return errors;
}

function createSummaryErrors(draft, events, placesConfirmed) {
  const errors = Object.assign({}, ...Array.from({ length: CREATE_SUMMARY_STEP },
    (_, i) => createStepErrors(i, draft, events)));
  if (!placesConfirmed) errors.placesConfirmed = 'Confirm that you have already booked the courts in the Places Leisure app.';
  return errors;
}

function createValidationMessage(errors) {
  if (errors.creator_name === 'Enter your name.' && errors.playingSlot === 'Choose your playing time.') {
    const rest = Object.entries(errors).filter(([key]) => key !== 'creator_name' && key !== 'playingSlot').map(([,message]) => message);
    return ['Enter your name and choose your playing time.', ...new Set(rest)].join(' ');
  }
  return [...new Set(Object.values(errors))].join(' ');
}

function validateCreateStep(step, draft, events) {
  return createValidationMessage(createStepErrors(step, draft, events));
}

function updateCreateDraft(draft, changes) {
  const next = { ...draft, ...changes };
  // Never silently select a venue or a different playing duration for the user.
  if (next.playing && next.playingSlot !== 'full' && duration(next) < 120) next.playingSlot = '';
  return next;
}

const playingSlotLabel = slot => slot === 'first' ? 'First half only' : slot === 'second' ? 'Second half only' : 'Full session';

const CREATE_WIZARD_CSS = `
  .create-wizard { height: 100%; overflow-y: auto; padding-bottom: calc(116px + env(safe-area-inset-bottom)); }
  .create-wizard, .create-wizard button, .create-wizard input, .create-wizard label,
  .create-wizard p, .create-wizard span, .create-wizard small, .create-wizard strong,
  .create-wizard .eyebrow, .create-wizard .capacity-note,
  .create-wizard-success button, .create-wizard-success p, .create-wizard-success span,
  .create-wizard-success .eyebrow, .create-wizard-success code, .create-wizard-success small,
  .create-wizard-success .token-heading span, .create-discard-copy, .create-discard-actions button, .create-success-calendar button,
  .create-success-calendar span, .create-success-calendar p {
    font-size: 16px;
  }
  .create-wizard button:disabled { opacity: .55; cursor: not-allowed; transform: none; }
  .create-wizard .wizard-header { display:grid; grid-template-columns:40px 1fr 40px; align-items:center; gap:12px; margin-bottom:16px; }
  .create-wizard .wizard-counter { text-align:center; font-weight:700; color:#52665a; }
  .create-wizard .wizard-progress { display:flex; gap:5px; margin-bottom:22px; }
  .create-wizard .wizard-progress > i { flex:1; height:5px; border-radius:8px; background:#dfe8e0; }
  .create-wizard .wizard-progress > i.done { background:#1c5a40; }
  .create-wizard .wizard-heading { margin:0 0 6px; font-size:28px; }
  .create-wizard .wizard-intro { color:#52665a; line-height:1.5; margin:0 0 18px; }
  .create-wizard .wizard-venue-options { display:grid; gap:10px; }
  .create-wizard .wizard-venue { min-height:58px; height:auto; display:flex; align-items:center; justify-content:space-between; text-align:left; padding:14px; }
  .create-wizard .wizard-venue > span { display:flex; gap:10px; align-items:center; }
  .create-wizard .wizard-check { display:flex; flex-direction:row; gap:10px; align-items:flex-start; font-weight:500; line-height:1.45; }
  .create-wizard .wizard-check input { width:20px; height:20px; min-width:20px; margin:2px 0 0; accent-color:#1c5a40; }
  .create-wizard .wizard-summary { display:grid; gap:0; border-top:1px solid #e3e9e3; }
  .create-wizard .wizard-summary-row { display:grid; grid-template-columns:20px minmax(0,1fr) auto; gap:12px; align-items:center; padding:14px 0; border-bottom:1px solid #e3e9e3; }
  .create-wizard .wizard-summary-row > div { display:grid; gap:4px; overflow-wrap:anywhere; }
  .create-wizard .wizard-summary-row > svg { color:#1c5a40; }
  .create-wizard .wizard-summary-row .secondary-button { min-height:44px; padding:8px 12px; }
  .create-wizard .wizard-actions { position:fixed; bottom:0; left:0; right:0; background:white; padding:14px 20px calc(14px + env(safe-area-inset-bottom)); border-top:1px solid #e4e9e5; z-index:2; }
  .create-wizard .wizard-actions > button { width:100%; min-height:54px; }
  .create-wizard .wizard-error { color:#a53636; line-height:1.4; font-weight:600; margin:0; }
  .create-wizard input.wizard-invalid { border:2px solid #b43b3b !important; background:#fff4f3; box-shadow:0 0 0 2px #b43b3b15; }
  .create-wizard .wizard-invalid-group { outline:2px solid #b43b3b; outline-offset:4px; border-radius:9px; }
  .create-wizard .wizard-summary-row.wizard-invalid-group { outline-offset:-2px; padding:14px 8px; background:#fff4f3; }
  .create-wizard .wizard-check.wizard-invalid-group { outline-offset:4px; color:#a53636; }
  .create-wizard .wizard-invalid-group .court-option,
  .create-wizard .wizard-invalid-group .slot { border-color:#b43b3b; }
  .create-wizard .wizard-validation-prompt { color:#a53636; font-weight:600; background:#fff4f3; border:1px solid #e1a3a3; border-radius:9px; padding:12px; font-size:16px; line-height:1.45; margin:2px 0 0; }
  .create-wizard-success { padding-bottom:calc(120px + env(safe-area-inset-bottom)); }
  .create-wizard-success .wizard-calendar { width:100%; justify-content:center; min-height:48px; margin-top:12px; }
`;

function App() {
  const [events, setEvents] = useState(supabase ? [] : demo);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const refreshClock = () => setNow(Date.now());
    const timer = window.setInterval(refreshClock, 15000);
    window.addEventListener('focus', refreshClock);
    document.addEventListener('visibilitychange', refreshClock);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refreshClock);
      document.removeEventListener('visibilitychange', refreshClock);
    };
  }, []);
  const [selected, setSelected] = useState(eventReferenceFromUrl);
  const [modal, setModal] = useState(false);
  const [createdEvent, setCreatedEvent] = useState(null);
  const [loading, setLoading] = useState(!!supabase);
  const [creating, setCreating] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [notice, setNotice] = useState('');
  const [sheet, setSheet] = useState(null);
  const [sheetBusy, setSheetBusy] = useState(false);
  const [sheetError, setSheetError] = useState('');
  const [notificationsEnabled, setNotificationsEnabled] = useState(false);
  const [notificationPrefs, setNotificationPrefs] = useState(getPushPreferences);
  const [notificationFeedback, setNotificationFeedback] = useState('');
  const [notificationBusy, setNotificationBusy] = useState(false);
  const notificationBusyRef = useRef(false);
  const [watchedEvents, setWatchedEvents] = useState([]);
  const [watchBusy, setWatchBusy] = useState(false);
  const watchBusyRef = useRef(false);
  const installPromptRef = useRef(null);
  const [installAvailable, setInstallAvailable] = useState(false);
  const [notificationChecking, setNotificationChecking] = useState(true);
  const [notificationCheckError, setNotificationCheckError] = useState('');
  const notificationRefreshRef = useRef(null);
  const notificationDraftDirty = useRef(false);
  const notificationSheetOpen = useRef(false);
  const notificationWatchRef = useRef(null);
  useEffect(() => {
    if (sheet?.type !== 'notifications') {
      notificationSheetOpen.current = false;
      notificationDraftDirty.current = false;
      notificationWatchRef.current = null;
    }
  }, [sheet?.type]);
  const eventsForPush = useRef(events);
  eventsForPush.current = events;


  useEffect(() => {
    let disposed = false;
    let inFlight = null;
    let lastRefresh = 0;
    const refresh = (force = false) => {
      if (disposed || notificationBusyRef.current || watchBusyRef.current || document.visibilityState === 'hidden') return;
      if (inFlight) return inFlight;
      if (!force && Date.now() - lastRefresh < 1500) return;
      lastRefresh = Date.now();
      setNotificationChecking(true);
      inFlight = (async () => {
        try {
          const state = await getPushState(supabase);
          if (disposed || !state || notificationBusyRef.current || watchBusyRef.current) return;
          setNotificationsEnabled(state.enabled);
          setWatchedEvents(state.watches);
          if (!notificationDraftDirty.current) {
            setNotificationPrefs(notificationSheetOpen.current && notificationWatchRef.current && !state.enabled
              ? {...state.prefs,new_events:false,vacancy:false,courts:false}
              : state.prefs);
          }
          setNotificationCheckError('');
          if (state.enabled) syncPushBookings(supabase,eventsForPush.current).catch(()=>{});
        } catch {
          if (!disposed) setNotificationCheckError('Could not check notification settings. Please try again.');
        } finally {
          inFlight = null;
          if (!disposed) setNotificationChecking(false);
        }
      })();
      return inFlight;
    };
    notificationRefreshRef.current = refresh;
    const onFocus = () => refresh();
    const onStorage = e => {
      if (e.key === null || e.key.startsWith('pickleball-push-')) refresh(true);
    };
    const captureInstall = e => {
      e.preventDefault();
      installPromptRef.current = e;
      setInstallAvailable(true);
    };
    const installed = () => {
      installPromptRef.current = null;
      setInstallAvailable(false);
      refresh();
    };
    refresh();
    window.addEventListener('focus', onFocus);
    window.addEventListener('pageshow', onFocus);
    window.addEventListener('storage', onStorage);
    window.addEventListener('beforeinstallprompt', captureInstall);
    window.addEventListener('appinstalled', installed);
    document.addEventListener('visibilitychange', onFocus);
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') refresh();
    }, 60000);
    return () => {
      disposed = true;
      clearInterval(timer);
      notificationRefreshRef.current = null;
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('pageshow', onFocus);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('beforeinstallprompt', captureInstall);
      window.removeEventListener('appinstalled', installed);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, []);
  const [keyInput, setKeyInput] = useState('');
  const [bookingInProgress, setBookingInProgress] = useState(false);
  const bookingPendingRef = useRef(false);
  const bookingDraftEventRef = useRef(null);
  const previousBookingAvailabilityRef = useRef(null);
  const sheetActionPending = useRef(false);
  const overviewScrollPosition = useRef(0);

  const [filter] = useState('upcoming');

  const [form, setForm] = useState(initialCreateForm);
  const [createPosition, setCreatePosition] = useState({ step: 0, editing: false });
  const [editDraft, setEditDraft] = useState(null);
  const [createError, setCreateError] = useState('');
  const [createValidationAttempted, setCreateValidationAttempted] = useState(false);
  const [placesConfirmed, setPlacesConfirmed] = useState(false);
  const wizardIdRef = useRef(null);
  const creatingRef = useRef(false);
  const successTransitionRef = useRef(null);
  const wizardBackPendingRef = useRef(false);
  const formRef = useRef(form);
  formRef.current = form;

  const summaryMatch = matchingCreateEvent(events, form);
  const summaryMatchKey = `${summaryMatch?.id || ''}:${summaryMatch?.courts || 0}`;
  useEffect(() => { setPlacesConfirmed(false); }, [summaryMatchKey]);

  const [join, setJoin] = useState({
    name: '',
    slot: 'full'
  });

  const [organiserToken, setOrganiserToken] = useState('');
  const [verifiedOrganiserEventId, setVerifiedOrganiserEventId] = useState(null);
  const [contributionCourts, setContributionCourts] = useState(0);
  const [audit, setAudit] = useState([]);

  // Keep the overview underneath directly opened event links. Do not add
  // another overview entry when refreshing an event that is already in history.
  useEffect(() => {
    const reference = eventReferenceFromUrl();

    // Upgrade existing event history entries from the previous version.
    const previousView = window.history.state?.bookingView ||
      window.history.state?.courtClubView;
    if (reference && previousView !== 'event') {
      const originalUrl = window.location.pathname + window.location.search + window.location.hash;
      window.history.replaceState({ bookingView: 'overview' }, '', '/');
      window.history.pushState({ bookingView: 'event' }, '', originalUrl);
    } else if (reference) {
      window.history.replaceState({ bookingView: 'event' }, '', window.location.href);
    } else if (previousView !== 'create' && previousView !== 'create-success') {
      window.history.replaceState({ bookingView: 'overview' }, '', '/');
    }

    function handlePopState() {
      wizardBackPendingRef.current = false;
      const reference = eventReferenceFromUrl();
      const h = window.history.state;
      bookingDraftEventRef.current = null;
      previousBookingAvailabilityRef.current = null;
      setSelected(reference);
      setOrganiserToken('');
      setVerifiedOrganiserEventId(null);
      setContributionCourts(0);
      setSheet(null);
      setKeyInput('');
      if (successTransitionRef.current) {
        const receipt = successTransitionRef.current;
        successTransitionRef.current = null;
        window.history.pushState({ bookingView: 'create-success' }, '', '/');
        setSelected(null);
        setModal(false);
        setCreatedEvent(receipt);
        return;
      }
      setCreatedEvent(null);
      if (!reference && h?.bookingView === 'create' && h.flowId &&
          h.flowId === wizardIdRef.current) {
        setModal(true);
        setCreatePosition({ step: h.step, editing: !!h.editing });
        setCreateError('');
        setCreateValidationAttempted(false);
        if (!h.editing) setEditDraft(null);
        else setEditDraft(old => old || { ...formRef.current });
      } else {
        setModal(false);
        if (!creatingRef.current) {
          wizardIdRef.current = null;
          setEditDraft(null);
          setPlacesConfirmed(false);
        }
        if (!reference && (h?.bookingView === 'create' || h?.bookingView === 'create-success')) {
          window.history.replaceState({ bookingView: 'overview' }, '', '/');
        }
      }
    }

    window.addEventListener('popstate', handlePopState);
    // A hard reload cannot restore an unfinished in-memory draft. Remove its
    // history entries and return to the overview rather than show a blank step.
    if (!reference && (previousView === 'create' || previousView === 'create-success')) {
      window.history.go(-Math.max(1, Number(window.history.state?.depth) || 1));
    }
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const upcomingEvents = useMemo(
    () => events.filter(e => !eventHasEnded(e, now)),
    [events, now]
  );
  const active = upcomingEvents.find(e => eventMatchesReference(e, selected));
  const organiserMode = !!active && !!organiserToken && verifiedOrganiserEventId === active.id && contributionCourts > 0;
  const editLockReason = !organiserMode ? ''
    : eventHasStarted(active, now) ? 'The session has already started.'
    : contributionCourts !== active.courts ? 'Event details are locked while other organisers have contributed courts.'
    : active.bookings.length > 1 ||
      (active.bookings.length === 1 && !localStorage.getItem(tokenKey(active.bookings[0].id)))
      ? 'Event details cannot be changed while other players are booked.'
      : '';


  useLayoutEffect(() => {
    const previous = window.history.scrollRestoration;
    window.history.scrollRestoration = 'manual';
    return () => { window.history.scrollRestoration = previous; };
  }, []);

  useLayoutEffect(() => {
    if (loading) return;
    window.scrollTo({
      top: active ? 0 : overviewScrollPosition.current,
      left: 0,
      behavior: 'instant'
    });
  }, [active?.id, selected, loading]);

  // Upgrade an old UUID link to its canonical short URL without adding
  // another history step. The UUID is still used for every database RPC.
  useEffect(() => {
    if (!active || !eventMatchesReference(active, eventReferenceFromUrl())) return;
    const path = eventPath(active);
    if (window.location.pathname + window.location.search !== path) {
      window.history.replaceState({ bookingView: 'event' }, '', path);
    }
  }, [active?.id, active?.public_code]);

  const activeCapacity = active ? counts(active) : null;

  const supportsHalfSessions =
    active && duration(active) >= 120;

  const firstHalfFull =
    !!activeCapacity && activeCapacity.first >= activeCapacity.cap;

  const secondHalfFull =
    !!activeCapacity && activeCapacity.second >= activeCapacity.cap;

  const eventIsFull =
    !!active && (supportsHalfSessions ? firstHalfFull && secondHalfFull : firstHalfFull || secondHalfFull);

  useEffect(() => {
    if (!active || !activeCapacity) {
      previousBookingAvailabilityRef.current = null;
      return;
    }

    const slots = availableBookingSlots(active);
    const slot = supportsHalfSessions ? join.slot : 'full';
    const previous = previousBookingAvailabilityRef.current;
    previousBookingAvailabilityRef.current = { eventId: active.id, slots };
    const drafting = bookingDraftEventRef.current === active.id && !!join.name.trim();

    // Don't mistake the last place taken by this user's own successful RPC
    // for another player's booking.
    if (bookingPendingRef.current || bookingInProgress) return;

    if (drafting && bookingSlotBecameUnavailable(previous, slots, active.id, slot)) {
      if (!sheet && !sheetActionPending.current && eventMatchesReference(active, eventReferenceFromUrl())) {
        openSheet({ type: 'booking-race', eventId: active.id, slot, availabilityUnknown: false });
      }
      // Keep their choice and name; they must explicitly choose another time.
      return;
    }

    if (!supportsHalfSessions && join.slot !== 'full') {
      setJoin(old => ({ ...old, slot: 'full' }));
    } else if (!drafting && !slots[slot]) {
      // Keep the convenient default selection only for people browsing,
      // not someone who is already filling in a booking.
      const next = ['full', 'first', 'second'].find(value => slots[value]);
      if (next && next !== join.slot) setJoin(old => ({ ...old, slot: next }));
    }
  }, [
    active?.id,
    activeCapacity?.first,
    activeCapacity?.second,
    activeCapacity?.cap,
    supportsHalfSessions,
    join.name,
    join.slot,
    bookingInProgress,
    sheet
  ]);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    loadEvents();
  }, []);

  async function loadEvents() {
    const { data: eventRows, error } = await supabase
      .from('public_events')
      .select('*')
      .gte('event_date', ukDateKey())
      .order('event_date')
      .order('start_time');

    if (error) {
      setNotice('Could not load shared events. Check your Supabase setup.');
      setLoading(false);
      return;
    }

    const {
      data: bookingRows,
      error: bookingError
    } = await supabase
      .from('public_bookings')
      .select('*');

    if (bookingError) {
      setNotice('Could not load player lists. Check your Supabase setup.');
      setLoading(false);
      return;
    }

    const loadedEvents = (eventRows || []).map(e => ({
      ...e,
      bookings: (bookingRows || []).filter(b => b.event_id === e.id)
    }));
    await syncJamieBooking(loadedEvents);
    setEvents(loadedEvents);
    syncPushBookings(supabase, loadedEvents).catch(() => {});
    setLoading(false);
    return loadedEvents;
  }

  useEffect(() => {
    if (!active) {
      setVerifiedOrganiserEventId(null);
      setContributionCourts(0);
      setOrganiserToken('');
      return;
    }

    const savedToken = localStorage.getItem(organiserKey(active.id));

    if (!savedToken) {
      setVerifiedOrganiserEventId(null);
      setContributionCourts(0);
      setOrganiserToken('');
      return;
    }

    let disposed = false;
    async function verifySavedToken() {
      let ownCourts;
      if (supabase) {
        const { data, error } = await supabase.rpc('organiser_contribution_details', {
          p_event_id: active.id, p_organiser_token: savedToken
        });
        if (disposed) return;
        if (!error && data?.ok) ownCourts = Number(data.courts);
        if (error) {
          setVerifiedOrganiserEventId(null);
          setContributionCourts(0);
          setOrganiserToken('');
          return;
        }
      } else {
        ownCourts = demoContribution(active, savedToken)?.courts;
      }
      if (!ownCourts) {
        localStorage.removeItem(organiserKey(active.id));
        setVerifiedOrganiserEventId(null);
        setContributionCourts(0);
        setOrganiserToken('');
        return;
      }
      setOrganiserToken(savedToken);
      setContributionCourts(ownCourts);
      setVerifiedOrganiserEventId(active.id);
    }

    verifySavedToken();
    return () => { disposed = true; };
  }, [active?.id, active?.courts]);

  useEffect(() => {
    if (!supabase) return;

    const ch = supabase
      .channel('public-bookings')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'events' },
        loadEvents
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'bookings' },
        loadEvents
      )
      .subscribe();

    return () => supabase.removeChannel(ch);
  }, []);

  const visible = useMemo(
    () =>
      upcomingEvents.filter(
        e => filter === 'upcoming' || e.event_date === ukDateKey(now)
      ),
    [upcomingEvents, filter, now]
  );

  function toast(s) {
    setNotice(s);
    setTimeout(() => setNotice(''), 3500);
  }

  function openNotifications(watchEvent = null) {
    notificationDraftDirty.current = false;
    notificationSheetOpen.current = true;
    notificationWatchRef.current = watchEvent;
    setNotificationFeedback('');
    setNotificationPrefs(watchEvent && !notificationsEnabled
      ? { ...getPushPreferences(),new_events:false,vacancy:false,courts:false }
      : getPushPreferences());
    openSheet({ type: 'notifications', watchEvent });
    notificationRefreshRef.current?.(true);
  }

  async function changeEventWatch(event) {
    if (watchBusyRef.current || notificationBusyRef.current) return;
    if (!notificationsEnabled) {
      openNotifications(event);
      return;
    }
    const watching = watchedEvents.includes(event.id);
    watchBusyRef.current = true;
    setWatchBusy(true);
    try {
      setWatchedEvents(await setPushWatch(supabase,event.id,!watching));
      toast(watching ? 'Space alert switched off.' : 'We’ll notify you when a space becomes available.');
    } catch (error) {
      toast(error.message || 'Could not change this space alert.');
      if (supabase) loadEvents();
    } finally { watchBusyRef.current = false; setWatchBusy(false); notificationRefreshRef.current?.(true); }
  }

  async function notificationAction(action) {
    if (notificationBusyRef.current || notificationChecking || notificationCheckError) return;
    notificationBusyRef.current = true;
    setNotificationBusy(true);
    setNotificationFeedback('');
    try {
      if (action === 'enable') {
        await enablePush(supabase, notificationPrefs, events);
        setNotificationsEnabled(true);
        notificationDraftDirty.current = false;
        setNotificationFeedback('Notifications enabled.');
        if (sheet?.watchEvent) {
          try {
            setWatchedEvents(await setPushWatch(supabase,sheet.watchEvent.id,true));
            closeSheet();
            toast('We’ll notify you when a space becomes available.');
          } catch (error) { setNotificationFeedback(error.message); }
        }
      } else if (action === 'save') {
        await savePushPreferences(supabase,notificationPrefs);
        notificationDraftDirty.current = false;
        setNotificationFeedback('Your preferences have been saved.');
        if (sheet?.watchEvent) {
          setWatchedEvents(await setPushWatch(supabase,sheet.watchEvent.id,true));
          closeSheet();
          toast('We’ll notify you when a space becomes available.');
        }
      } else if (action === 'disable') {
        await disablePush(supabase);
        setNotificationsEnabled(false);
        setWatchedEvents([]);
        notificationDraftDirty.current = false;
        setNotificationFeedback('Notifications switched off for this browser or app.');
      } else if (action === 'test') {
        await testPush(supabase);
        setNotificationFeedback('Test notification requested. It should arrive within a minute or two.');
      }
    } catch (error) {
      setNotificationFeedback(error.message || 'Could not update notifications.');
    } finally {
      notificationBusyRef.current = false;
      setNotificationBusy(false);
      notificationRefreshRef.current?.(true);
    }
  }

  async function installPickleball() {
    const prompt = installPromptRef.current;
    if (!prompt) return;
    try { await prompt.prompt(); } catch {}
    installPromptRef.current = null;
    setInstallAvailable(false);
  }

  async function copyOrganiserToken() {
    if (!createdEvent?.token) return;

    try {
      await navigator.clipboard.writeText(createdEvent.token);
      toast('Organiser key copied.');
    } catch {
      toast('Please select and copy the token manually.');
    }
  }

  function openCreateOverlay() {
    if (creatingRef.current || createdEvent || modal || successTransitionRef.current) return;
    const flowId = crypto.randomUUID();
    wizardIdRef.current = flowId;
    wizardBackPendingRef.current = false;
    setForm(initialCreateForm());
    setCreatePosition({ step: 0, editing: false });
    setEditDraft(null);
    setCreateError('');
    setCreateValidationAttempted(false);
    setPlacesConfirmed(false);
    window.history.pushState({ bookingView: 'create', flowId, depth: 1, step: 0, editing: false }, '', window.location.href);
    setModal(true);
  }

  function navigateCreateStep(step, editing = false, replace = false) {
    if (wizardBackPendingRef.current) return;
    const current = window.history.state;
    if (current?.bookingView !== 'create' || current.flowId !== wizardIdRef.current) return;
    const next = { bookingView: 'create', flowId: current.flowId,
      depth: replace ? current.depth : current.depth + 1, step, editing };
    if (replace) window.history.replaceState(next, '', window.location.href);
    else window.history.pushState(next, '', window.location.href);
    setCreatePosition({ step, editing });
    setCreateError('');
    setCreateValidationAttempted(false);
  }

  function discardCreateFlow() {
    if (creatingRef.current) return;
    const h = window.history.state;
    wizardIdRef.current = null;
    setSheet(null);
    setModal(false);
    setEditDraft(null);
    setForm(initialCreateForm());
    setPlacesConfirmed(false);
    setCreateError('');
    setCreateValidationAttempted(false);
    if (h?.bookingView === 'create') window.history.go(-Math.max(1, Number(h.depth) || 1));
  }

  function wizardBack() {
    if (creatingRef.current || wizardBackPendingRef.current) return;
    wizardBackPendingRef.current = true;
    window.history.back();
  }

  function closeCreateOverlay() {
    if (creatingRef.current || wizardBackPendingRef.current) return;
    if (createPosition.editing) {
      wizardBack();
      return;
    }
    if (JSON.stringify(form) !== JSON.stringify(initialCreateForm()) || createPosition.step > 0) {
      openSheet({ type: 'discard-create' });
    } else discardCreateFlow();
  }

  function startSummaryEdit(step) {
    if (creatingRef.current) return;
    setEditDraft({ ...form });
    navigateCreateStep(step, true);
  }

  function changeCreateDraft(changes) {
    const setter = createPosition.editing ? setEditDraft : setForm;
    setter(old => updateCreateDraft(old || form, changes));
    setCreateError('');
    if (!createPosition.editing) setPlacesConfirmed(false);
  }

  function revealCreateValidation() {
    setCreateValidationAttempted(true);
    window.requestAnimationFrame(() => {
      const firstInvalid = document.querySelector('.create-wizard [data-wizard-invalid="true"]');
      if (firstInvalid) firstInvalid.scrollIntoView({ block: 'center', behavior: 'smooth' });
    });
  }

  function submitCreateStep(ev) {
    ev.preventDefault();
    if (creatingRef.current || wizardBackPendingRef.current) return;
    const { step, editing } = createPosition;
    if (step === CREATE_SUMMARY_STEP && !editing) {
      createEvent(ev);
      return;
    }
    const draft = editing ? editDraft || form : form;
    const error = validateCreateStep(step, draft, events);
    if (error) { setCreateError(''); revealCreateValidation(); return; }

    if (editing) {
      // Edits are transactional: only commit after reviewing dependent fields.
      for (const dependent of [0, 1, 2, 3, 4]) {
        const reason = validateCreateStep(dependent, draft, events);
        if (reason) {
          navigateCreateStep(dependent, true, true);
          revealCreateValidation();
          return;
        }
      }
      setForm({ ...draft });
      if (JSON.stringify(draft) !== JSON.stringify(form)) setPlacesConfirmed(false);
      setEditDraft(null);
      wizardBack();
    } else {
      navigateCreateStep(step + 1);
    }
  }

  function completeCreation(receipt) {
    const h = window.history.state;
    setModal(false);
    setEditDraft(null);
    setForm(initialCreateForm());
    setPlacesConfirmed(false);
    setCreateError('');
    setCreateValidationAttempted(false);
    wizardIdRef.current = null;
    // Collapse intermediate wizard history entries BEFORE opening the success screen.
    // This makes Back from the new event return straight to the overview.
    if (h?.bookingView === 'create') {
      successTransitionRef.current = receipt;
      window.history.go(-Math.max(1, Number(h.depth) || 1));
    } else {
      window.history.pushState({ bookingView: 'create-success' }, '', '/');
      setCreatedEvent(receipt);
    }
  }

  function continueToCreatedEvent() {
    if (!createdEvent) return;
    const eventId = createdEvent.eventId;
    setCreatedEvent(null);
    setSheet(null);
    openEvent(eventId);
  }

  function openEvent(eventId) {
    bookingDraftEventRef.current = null;
    previousBookingAvailabilityRef.current = null;
    if (!active) overviewScrollPosition.current = window.scrollY;
    setSheet(null);
    setModal(false);
    const event = events.find(e => e.id === eventId);
    const path = eventPath(event || { id: eventId });
    setSelected(eventId);
    if (['create', 'create-success'].includes(window.history.state?.bookingView)) {
      window.history.replaceState({ bookingView: 'event' }, '', path);
    } else {
      window.history.pushState({ bookingView: 'event' }, '', path);
    }
  }

  function backToOverview() {
    bookingDraftEventRef.current = null;
    previousBookingAvailabilityRef.current = null;
    setSheet(null);
    if (window.history.state?.bookingView === 'event') {
      window.history.back();
      return;
    }

    setSelected(null);
    setOrganiserToken('');
    setVerifiedOrganiserEventId(null);
    setContributionCourts(0);
    window.history.replaceState({ bookingView: 'overview' }, '', '/');
  }

  async function share(e) {
    const link = new URL(eventPath(e), window.location.origin).href;
    const shareDate = fmtDate(e.event_date);
    const courtLabel = pluralWord(e.courts, 'court');

    const message =
      `I've booked ${e.courts} ${courtLabel} on ${shareDate} at ${e.location} between ${e.start_time.slice(0, 5)} - ${e.end_time.slice(0, 5)}, let me know if you want to join:`;

    const clipboardMessage = `${message}\n\n${link}`;

    // Pass the link separately so receiving apps can recognise it as a URL.
    // Call the native share sheet directly from the button click.
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ text: message, url: link });
        return;
      } catch (error) {
        if (error?.name === 'AbortError') return;
      }
    }

    // Desktop and unsupported browsers can copy the complete invitation.
    try {
      await navigator.clipboard.writeText(clipboardMessage);
      toast('Invitation copied — ready to paste into your group chat.');
    } catch {
      // Also retain a usable fallback if clipboard access is blocked.
      openSheet({ type: 'share', message: clipboardMessage });
    }
  }

  async function createEvent(ev) {
    ev.preventDefault();
    if (creatingRef.current) return;
    if (Object.keys(createSummaryErrors(form, events, placesConfirmed)).length) {
      setCreateError('');
      revealCreateValidation();
      return;
    }
    const payload = { event_date: form.event_date, start_time: form.start_time,
      end_time: form.end_time, location: form.location, courts: Number(form.courts),
      creator_name: form.creator_name.trim() };
    const match = matchingCreateEvent(events, form);
    const requestedCourts = payload.courts;
    const joinRequested = form.playing;
    const slot = form.playingSlot;
    const bookingToken = joinRequested ? crypto.randomUUID() : null;
    creatingRef.current = true;
    setCreating(true);
    setCreateError('');
    let receipt;
    try {
      let merged = false, eventId, newOrganiserToken, newOrganiserCode, publicCode;
      let bookingStatus = 'not_requested', bookingId = null;
      if (supabase) {
        const { data, error } = await supabase.rpc('create_event_with_organiser_booking', {
          p_event_date: payload.event_date, p_start_time: payload.start_time,
          p_end_time: payload.end_time, p_location: payload.location, p_courts: requestedCourts,
          p_creator_name: payload.creator_name, p_join_self: joinRequested,
          p_slot: joinRequested ? slot : null, p_cancel_token: bookingToken,
          p_expected_event_id: match?.id || null, p_expected_courts: match?.courts || 0
        });
        if (error) {
          setCreateError(error.message);
          setPlacesConfirmed(false);
          await loadEvents();
          return;
        }
        eventId = data?.event_id;
        newOrganiserToken = data?.organiser_token;
        newOrganiserCode = data?.organiser_code;
        publicCode = data?.public_code;
        merged = !!data?.merged;
        bookingStatus = data?.booking_status;
        bookingId = data?.booking_id;
        if (!eventId || !newOrganiserToken || !newOrganiserCode) {
          setCreateError('The event may have been created, but its key was not returned. Refresh and check the list before retrying.');
          setPlacesConfirmed(false);
          return;
        }
      } else {
        const existing = match;
        merged = !!existing;
        eventId = existing?.id || crypto.randomUUID();
        publicCode = existing?.public_code || demoEventCode(events);
        newOrganiserCode = demoOrganiserCode(existing?.organiser_tokens || []);
        newOrganiserToken = newOrganiserCode;
        const updatedEvent = existing ? {
          ...existing, courts: existing.courts + requestedCourts,
          organiser_tokens: [...(existing.organiser_tokens || []), newOrganiserToken],
          organiser_contributions: [...(existing.organiser_contributions || []),
            { token: newOrganiserToken, courts: requestedCourts }]
        } : {
          id: eventId, public_code: publicCode, ...payload, organiser_tokens: [newOrganiserToken],
          organiser_contributions: [{ token: newOrganiserToken, courts: requestedCourts }], bookings: []
        };
        if (joinRequested) {
          const c = counts(updatedEvent);
          if (updatedEvent.bookings.some(b => b.player_name.trim().toLowerCase() === payload.creator_name.toLowerCase())) {
            bookingStatus = 'already_booked';
          } else if ((slot !== 'second' && c.first >= c.cap) || (slot !== 'first' && c.second >= c.cap)) {
            bookingStatus = 'full';
          } else {
            bookingId = crypto.randomUUID();
            bookingStatus = 'booked';
            updatedEvent.bookings = [...updatedEvent.bookings, { id: bookingId,
              player_name: payload.creator_name, slot, cancel_token: bookingToken }];
          }
        }
        setEvents(old => existing ? old.map(e => e.id === eventId ? updatedEvent : e) : [...old, updatedEvent]);
      }

      // Prepare the receipt before any browser storage operation so the
      // organiser can still copy their key if browser storage is blocked.
      receipt = { eventId, token: newOrganiserCode, merged, courts: requestedCourts,
        location: payload.location, date: payload.event_date, startTime: payload.start_time,
        endTime: payload.end_time, bookingStatus, slot,
        event: { id: eventId, public_code: publicCode, ...payload, courts: (match?.courts || 0) + requestedCourts } };
      try {
        localStorage.setItem(organiserKey(eventId), newOrganiserToken);
        if (bookingStatus === 'booked' && bookingId) localStorage.setItem(tokenKey(bookingId), bookingToken);
      } catch {
        receipt.storageWarning = true;
      }
      if (supabase) await loadEvents();
    } catch (error) {
      setCreateError(error.message || 'Could not complete the event. Check the list before retrying.');
      setPlacesConfirmed(false);
    } finally {
      creatingRef.current = false;
      setCreating(false);
      if (receipt) completeCreation(receipt);
    }
  }

  async function addBooking(ev) {
    ev.preventDefault();

    if (!active || !join.name.trim() || bookingInProgress || bookingPendingRef.current) return;
    bookingDraftEventRef.current = active.id;

    // Recheck at the moment of booking, even between clock updates.
    if (eventHasEnded(active)) {
      setNow(Date.now());
      toast('This session has already ended.');
      return;
    }

    // Short sessions have only one booking type, even if the previous
    // event's half-session selection is still in React state.
    const slot = duration(active) >= 120 ? join.slot : 'full';

    if (!availableBookingSlots(active)[slot]) {
      openSheet({ type: 'booking-race', eventId: active.id, slot, availabilityUnknown: false });
      return;
    }

    if (
      active.bookings.some(
        b =>
          b.player_name.trim().toLowerCase() ===
          join.name.trim().toLowerCase()
      )
    ) {
      toast('That name is already on this event.');
      return;
    }

    bookingPendingRef.current = true;
    setBookingInProgress(true);
    try {
      const token = crypto.randomUUID();

      if (supabase) {
        const { data, error } = await supabase.rpc('book_event_checked', {
          p_event_id: active.id,
          p_player_name: join.name.trim(),
          p_slot: slot,
          p_cancel_token: token,
          p_event_date: active.event_date,
          p_start_time: active.start_time,
          p_end_time: active.end_time,
          p_location: active.location
        });
        if (error) {
          if (isBookingCapacityError(error)) {
            let refreshed;
            try { refreshed = await loadEvents(); } catch { /* keep the draft */ }
            if (eventMatchesReference(active, eventReferenceFromUrl())) {
              const updated = refreshed?.find(e => e.id === active.id);
              if (refreshed && (!updated || eventHasEnded(updated))) {
                toast('This session is no longer available.');
              } else {
                openSheet({ type: 'booking-race', eventId: active.id, slot,
                  availabilityUnknown: !updated });
              }
            }
          } else {
            toast(error.message);
          }
          return;
        }
        localStorage.setItem(tokenKey(data.booking_id), token);
        syncPushBookings(supabase, [...events.filter(e => e.id !== active.id),
          { ...active, bookings: [...active.bookings,{ id:data.booking_id }] }]).catch(() => {});
      } else {
        const booking = {
          id: crypto.randomUUID(),
          player_name: join.name.trim(),
          slot,
          cancel_token: token
        };
        setEvents(old => old.map(e => e.id === active.id
          ? { ...e, bookings: [...e.bookings, booking] } : e));
        localStorage.setItem(tokenKey(booking.id), token);
      }

      setWatchedEvents(old => old.filter(id => id !== active.id));
      bookingDraftEventRef.current = null;
      setJoin({ name: '', slot: 'full' });
      if (eventMatchesReference(active, eventReferenceFromUrl())) {
        openSheet({ type: 'calendar', event: active, slot, justBooked: true });
      } else {
        toast('You’re on the list!');
      }
      if (supabase) await loadEvents();
    } catch (error) {
      toast(error.message || 'Could not complete the booking.');
    } finally {
      bookingPendingRef.current = false;
      setBookingInProgress(false);
    }
  }

  function openSheet(next) {
    if (sheetActionPending.current) return;
    setSheetError('');
    setKeyInput('');
    setSheet(next);
  }

  function closeSheet() {
    if (sheetActionPending.current) return;
    notificationSheetOpen.current = false;
    notificationDraftDirty.current = false;
    notificationWatchRef.current = null;
    setSheet(null);
    setSheetError('');
    setKeyInput('');
    if (sheet?.type === 'cancellation-result' && sheet.result.event_cancelled &&
        eventMatchesReference(sheet.event, eventReferenceFromUrl())) {
      backToOverview();
    }
  }

  function showCalendar(event) {
    const own = event.bookings.find(b => localStorage.getItem(tokenKey(b.id)));
    openSheet({
      type: 'calendar',
      event,
      slot: own?.slot || 'full',
      justBooked: false
    });
  }

  async function handleSheetAction(action) {
    if (sheetActionPending.current) return;
    sheetActionPending.current = true;
    setSheetBusy(true);
    setSheetError('');
    const openedSheet = sheet;
    try {
      await action();
      setSheet(current => current === openedSheet ? null : current);
      setKeyInput('');
    } catch (error) {
      setSheetError(error.message || 'Something went wrong. Please try again.');
    } finally {
      sheetActionPending.current = false;
      setSheetBusy(false);
    }
  }

  async function removeBooking(b, event) {
    if (!event || active?.id !== event.id ||
        !eventMatchesReference(event, eventReferenceFromUrl())) {
      throw new Error('This session is no longer open.');
    }

    // A booking token proves access to this specific booking. An organiser
    // token must belong to the currently verified event, not another event.
    const ownToken = localStorage.getItem(tokenKey(b.id));
    const eventToken = organiserMode && verifiedOrganiserEventId === event.id
      ? organiserToken : null;

    if (!ownToken && !eventToken) {
      throw new Error('Only this booking holder or the event organiser can remove this player.');
    }

    // Use the latest rendered lineup, not the snapshot captured when the dialog opened.
    const before = active;
    const removedBooking = before.bookings.find(x => x.id === b.id);
    if (!removedBooking) throw new Error('This player has already been removed.');
    const afterRemoval = { ...before, bookings: before.bookings.filter(x => x.id !== b.id) };

    if (supabase) {
      const { data, error } = await supabase.rpc('remove_booking_contribution_authorised', {
        p_booking_id: b.id,
        p_cancel_token: ownToken || null,
        p_organiser_token: eventToken
      });
      if (error) throw error;
      if (data !== true) {
        await loadEvents();
        throw new Error('This player has already been removed.');
      }
    } else {
      const own = !!ownToken && ownToken === b.cancel_token;
      const organiser = !!eventToken && !!demoContribution(event, eventToken);
      if (!own && !organiser) {
        throw new Error('Only this booking holder or the event organiser can remove this player.');
      }
      setEvents(old => old.map(e => e.id === event.id
        ? { ...e, bookings: e.bookings.filter(x => x.id !== b.id) } : e));
      setAudit(old => [{ person: b.player_name,
        by: own ? 'Booking holder' : 'Event organiser',
        reason: own ? 'Self-cancelled' : 'Removed by organiser',
        at: new Date().toLocaleString() }, ...old]);
    }
    localStorage.removeItem(tokenKey(b.id));
    toast(ownToken ? 'Your booking has been cancelled.' : `${b.player_name} removed.`);
    // Verify availability using the refreshed public data before offering to share.
    const updated = supabase
      ? (await loadEvents())?.find(e => e.id === event.id)
      : afterRemoval;
    if (!updated || eventHasEnded(updated) ||
        !eventMatchesReference(updated, eventReferenceFromUrl()) ||
        updated.bookings.some(x => x.id === b.id)) return;

    const reopened = reopenedBookingSlots(before, afterRemoval, updated);
    if (reopened.length) {
      // If only one part remains open after concurrent bookings, advertise that part.
      const slot = availableBookingSlots(updated)[removedBooking.slot]
        ? removedBooking.slot
        : reopened.includes('full') ? 'full' : reopened[0];
      setSheet({ type: 'booking-cancellation-result', event: updated,
        slot, cancelledSlot: removedBooking.slot, own: !!ownToken });
    }
  }

  async function cancelEvent(event) {
    if (!event || !active || active.id !== event.id || !organiserMode ||
        !eventMatchesReference(event, eventReferenceFromUrl())) {
      throw new Error('Please verify your organiser access again.');
    }
    const savedOrganiser = organiserToken;
    if (!savedOrganiser) throw new Error('Your organiser key could not be found.');
    setCancelling(true);
    try {
      let result;
      if (supabase) {
        const { data, error } = await supabase.rpc('cancel_organiser_contribution', {
          p_event_id: event.id, p_organiser_token: savedOrganiser
        });
        if (error) throw error;
        if (!data || typeof data.remaining_courts !== 'number') {
          throw new Error('Could not confirm the cancellation. Please refresh the event.');
        }
        result = data;
      } else {
        const own = demoContribution(active, savedOrganiser);
        if (!own) throw new Error('Your contribution is no longer active.');
        const remaining = active.courts - own.courts;
        const cap = counts({ ...active, courts: remaining }).cap;
        const removed = remaining ? keepBookingsForCapacity(active.bookings, cap).removed : [];
        result = { event_cancelled: remaining === 0, remaining_courts: remaining,
          cancelled_courts: own.courts, removed_count: removed.length, removed_ids: removed };
        setAudit(old => [...active.bookings.filter(b => removed.includes(b.id)).map(b => ({
          person: b.player_name, by: 'Event organiser', reason: 'Capacity reduced',
          at: new Date().toLocaleString()
        })), ...old]);
      }

      setEvents(old => result.event_cancelled
        ? old.filter(e => e.id !== event.id)
        : old.map(e => e.id === event.id ? {
            ...e, courts: result.remaining_courts,
            bookings: e.bookings.filter(b => !result.removed_ids.includes(b.id)),
            organiser_tokens: (e.organiser_tokens || []).filter(t => t !== savedOrganiser),
            organiser_contributions: (e.organiser_contributions || []).filter(c => c.token !== savedOrganiser)
          } : e));
      localStorage.removeItem(organiserKey(event.id));
      for (const id of result.removed_ids) localStorage.removeItem(tokenKey(id));

      if (eventMatchesReference(event, eventReferenceFromUrl())) {
        setOrganiserToken('');
        setVerifiedOrganiserEventId(null);
        setContributionCourts(0);
        setSheet({ type: 'cancellation-result', event, result });
      }
      if (supabase) await loadEvents();
    } finally {
      setCancelling(false);
    }
  }

  function requireManagementAccess(event) {
    if (!event || !active || active.id !== event.id || !organiserMode ||
        !eventMatchesReference(event, eventReferenceFromUrl())) {
      throw new Error('Please verify your organiser access again.');
    }
  }

  function openCourtManagement() {
    if (!organiserMode) return;
    openSheet({ type: 'manage-courts', event: active,
      originalCourts: contributionCourts, courts: contributionCourts });
  }

  function openEventEditor() {
    if (!organiserMode || editLockReason) return;
    openSheet({ type: 'edit-event', event: active, draft: {
      event_date: active.event_date,
      start_time: active.start_time.slice(0, 5),
      end_time: active.end_time.slice(0, 5),
      location: active.location
    } });
  }

  async function resizeCourts(receipt) {
    const { event, originalCourts, courts } = receipt;
    requireManagementAccess(event);
    const own = Number(courts);
    if (!Number.isInteger(own) || own < 1 || own === originalCourts) {
      throw new Error('Choose a different number of courts, with at least one remaining.');
    }
    let result;
    if (supabase) {
      const { data, error } = await supabase.rpc('resize_organiser_contribution', {
        p_event_id: event.id, p_organiser_token: organiserToken,
        p_expected_courts: originalCourts, p_new_courts: own
      });
      if (error) throw error;
      if (!data || typeof data.remaining_courts !== 'number' || !Array.isArray(data.removed_ids)) {
        throw new Error('Could not confirm your court update. Please refresh the event.');
      }
      result = data;
    } else {
      const contribution = demoContribution(active, organiserToken);
      if (!contribution || contribution.courts !== originalCourts) {
        throw new Error('Your contribution has changed. Please reopen the court controls.');
      }
      const remaining = active.courts - originalCourts + own;
      if (own > originalCourts && remaining > LOCATIONS[active.location]) {
        throw new Error('The total court count would exceed the venue limit.');
      }
      const oldCapacity = counts(active).cap;
      const capacity = counts({ ...active, courts: remaining }).cap;
      const removed = own < originalCourts ? keepBookingsForCapacity(active.bookings, capacity).removed : [];
      result = { event_cancelled: false, remaining_courts: remaining, own_courts: own,
        cancelled_courts: Math.max(0, originalCourts - own), added_courts: Math.max(0, own - originalCourts),
        old_capacity: oldCapacity, new_capacity: capacity, removed_count: removed.length, removed_ids: removed };
      setAudit(old => [...active.bookings.filter(b => removed.includes(b.id)).map(b => ({
        person: b.player_name, by: 'Event organiser', reason: 'Capacity reduced',
        at: new Date().toLocaleString()
      })), ...old]);
    }
    const updatedEvent = { ...active, ...(result.event_date ? {
      event_date: result.event_date, start_time: result.start_time,
      end_time: result.end_time, location: result.location
    } : {}), courts: result.remaining_courts };
    setEvents(old => old.map(e => e.id === event.id ? {
      ...e, courts: result.remaining_courts,
      ...(result.event_date ? {
        event_date: result.event_date, start_time: result.start_time,
        end_time: result.end_time, location: result.location
      } : {}),
      bookings: e.bookings.filter(b => !result.removed_ids.includes(b.id)),
      organiser_contributions: (e.organiser_contributions || []).map(c =>
        c.token === organiserToken ? { ...c, courts: result.own_courts } : c)
    } : e));
    for (const id of result.removed_ids) localStorage.removeItem(tokenKey(id));
    if (eventMatchesReference(event, eventReferenceFromUrl())) {
      setContributionCourts(result.own_courts);
      setSheet({ type: result.cancelled_courts > 0 ? 'cancellation-result' : 'court-increase-result',
        event: updatedEvent, result, reduction: true });
    }
    if (supabase) await loadEvents();
  }

  async function saveEventDetails(receipt) {
    const { event, draft } = receipt;
    requireManagementAccess(event);
    if (editLockReason) throw new Error(editLockReason);
    if (!sameEventSchedule(active, event)) throw new Error('The event details have changed. Please reopen the editor.');
    if (!draft.event_date || !draft.start_time || !draft.end_time || !LOCATIONS[draft.location] ||
        mins(draft.end_time) <= mins(draft.start_time) || eventHasStarted(draft)) {
      throw new Error('Choose a valid future date and time, with the end after the start.');
    }
    if (sameEventSchedule(event, draft)) throw new Error('No event details have changed.');
    if (active.courts > LOCATIONS[draft.location]) throw new Error('Reduce the court count before choosing this location.');
    const booking = active.bookings[0];
    const ownToken = booking ? localStorage.getItem(tokenKey(booking.id)) : null;
    if (booking && booking.slot !== 'full' && duration(draft) < 120) {
      throw new Error('Cancel your half-session booking before changing to a session shorter than two hours.');
    }
    let updated = draft;
    if (supabase) {
      const { data, error } = await supabase.rpc('edit_organiser_event', {
        p_event_id: event.id, p_organiser_token: organiserToken, p_booking_token: ownToken,
        p_original_date: event.event_date, p_original_start: event.start_time,
        p_original_end: event.end_time, p_original_location: event.location,
        p_event_date: draft.event_date, p_start_time: draft.start_time,
        p_end_time: draft.end_time, p_location: draft.location
      });
      if (error) throw error;
      if (!data?.event_date) throw new Error('Could not confirm the update. Please refresh the event.');
      updated = data;
    } else {
      if (booking && ownToken !== booking.cancel_token) throw new Error('Only your own booking may remain when editing.');
      if (events.some(e => e.id !== event.id && sameEventSchedule(e, draft))) {
        throw new Error('An event already exists at that date, time and location. Editing cannot merge events.');
      }
    }
    const updatedEvent = { ...active, ...updated };
    setEvents(old => old.map(e => e.id === event.id ? { ...e, ...updated } : e));
    if (eventMatchesReference(event, eventReferenceFromUrl())) {
      setSheet({ type: 'event-edit-result', event: updatedEvent });
    }
    if (supabase) await loadEvents();
  }

  async function shareBookingCancellation(receipt) {
    const { event, slot, own } = receipt;
    const link = new URL(eventPath(event), window.location.origin).href;
    const message = bookingCancellationMessage(event, slot, own, receipt.cancelledSlot);
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ text: message, url: link });
        return;
      } catch (error) {
        if (error?.name === 'AbortError') return;
      }
    }
    const text = `${message}\n\n${link}`;
    try {
      await navigator.clipboard.writeText(text);
      toast('Update copied — ready to paste into your group chat.');
    } catch {
      setSheet(old => old?.type === 'booking-cancellation-result' ? { ...old, manualMessage: text } : old);
    }
  }

  async function shareManagementUpdate(receipt) {
    const { event, result } = receipt;
    const when = `${fmtDate(event.event_date)} at ${event.location}, ${event.start_time.slice(0, 5)} – ${event.end_time.slice(0, 5)}`;
    const link = new URL(eventPath(event), window.location.origin).href;
    const extra = result ? Math.max(0, result.new_capacity - result.old_capacity) : 0;
    const message = receipt.type === 'event-edit-result'
      ? `The details of this session have changed. It will now take place on ${when}. Please check the updated details and update any calendar entries:`
      : `I've added ${result.added_courts} ${pluralWord(result.added_courts, 'court')} to the session on ${when}. There are now ${result.remaining_courts} ${pluralWord(result.remaining_courts, 'court')}.` +
        (extra > 0 ? ` We've increased capacity by ${extra} ${pluralWord(extra, 'space')} at any one time.` : '') +
        ' Check the updated availability here:';
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ text: message, url: link });
        return;
      } catch (error) {
        if (error?.name === 'AbortError') return;
      }
    }
    const text = `${message}\n\n${link}`;
    try {
      await navigator.clipboard.writeText(text);
      toast('Update copied — ready to paste into your group chat.');
    } catch {
      setSheet(old => old?.type === receipt.type ? { ...old, manualMessage: text } : old);
    }
  }

  async function shareCancellation(receipt) {
    const { event, result } = receipt;
    const link = new URL(eventPath(event), window.location.origin).href;
    const when = `${fmtDate(event.event_date)} at ${event.location}, ${event.start_time.slice(0, 5)} – ${event.end_time.slice(0, 5)}`;
    const cancelled = `${result.cancelled_courts} ${pluralWord(result.cancelled_courts, 'court')}`;
    const message = result.event_cancelled
      ? `Unfortunately, the session on ${when} has been cancelled as no courts remain. Sorry for the inconvenience.`
      : `Unfortunately, I've had to cancel ${cancelled} for the session on ${when}. The session is still going ahead with ${result.remaining_courts} ${pluralWord(result.remaining_courts, 'court')}.` +
        (result.removed_count > 0
          ? '\n\nSome players have lost their spots because capacity has been reduced. Players who joined first have kept their places. Please check whether you are still on the list:'
          : '\n\nPlease check the updated event details:');
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share(result.event_cancelled ? { text: message } : { text: message, url: link });
        return;
      } catch (error) {
        if (error?.name === 'AbortError') return;
      }
    }
    const text = result.event_cancelled ? message : `${message}\n\n${link}`;
    try {
      await navigator.clipboard.writeText(text);
      toast('Update copied — ready to paste into your group chat.');
    } catch {
      setSheet(old => old?.type === 'cancellation-result' ? { ...old, manualMessage: text } : old);
    }
  }

  async function claimOrganiser(event) {
    const t = keyInput.trim();
    if (!t) throw new Error('Please enter your organiser key.');
    if (!event || !eventMatchesReference(event, eventReferenceFromUrl())) {
      throw new Error('This session is no longer open.');
    }

    const isShort = t.length === 5;
    let accessToken = isShort ? t.toUpperCase() : t;

    let ownCourts;
    if (supabase) {
      if (isShort) {
        const { data, error } = await supabase.rpc('claim_organiser_short_key', {
          p_event_id: event.id, p_code: accessToken
        });
        if (error) throw error;
        if (data?.reason === 'rate_limited') {
          const minutes = Math.max(1, Math.ceil(Number(data.retry_after || 900) / 60));
          throw new Error(`Too many incorrect keys. Please try again in ${minutes} ${pluralWord(minutes, 'minute')}.`);
        }
        if (data?.ok !== true || !data.organiser_token) {
          throw new Error('That organiser key is not valid.');
        }
        // Only this long credential is stored/sent to the existing management RPCs.
        accessToken = data.organiser_token;
      }
      const { data, error } = await supabase.rpc('organiser_contribution_details', {
        p_event_id: event.id, p_organiser_token: accessToken
      });
      if (error) throw error;
      if (!data?.ok) throw new Error('That organiser key is not valid or its courts have been cancelled.');
      ownCourts = Number(data.courts);
    } else {
      ownCourts = demoContribution(event, accessToken)?.courts;
      if (!ownCourts) throw new Error('That organiser key is not valid.');
    }

    localStorage.setItem(organiserKey(event.id), accessToken);
    if (eventMatchesReference(event, eventReferenceFromUrl())) {
      setOrganiserToken(accessToken);
      setVerifiedOrganiserEventId(event.id);
      setContributionCourts(ownCourts);
      toast('Organiser controls enabled.');
    }
  }

  function exitOrganiserMode() {
    if (active) {
      localStorage.removeItem(organiserKey(active.id));
    }

    setOrganiserToken('');
    setVerifiedOrganiserEventId(null);
    setContributionCourts(0);

    toast('Organiser mode disabled.');
  }

  return (
    <div className="app-shell">
      <style>{CREATE_WIZARD_CSS}</style>
      <main>
        {active ? (
          <section className="event-view">

            <button
              className="back-link"
              onClick={backToOverview}
            >
              <ArrowLeft size={16}/> All events
            </button>

            <div className="event-heading">
              <div>
                <div className="eyebrow">GAME DETAILS</div>
                <h1>{fmtDate(active.event_date)}</h1>

                <div className="hero-time">
                  <Clock3 size={20}/>
                  {active.start_time.slice(0, 5)} – {active.end_time.slice(0, 5)}
                </div>
              </div>

              <button
                className="icon-button"
                onClick={() => share(active)}
                title="Share event"
                aria-label="Share event"
              >
                <Share2/>
              </button>
            </div>

            <div className="detail-strip">
              <span><MapPin/>{active.location}</span>
              <span>
                <Users/>
                {active.courts} {pluralWord(active.courts, 'court')} · {activeCapacity.cap} capacity
              </span>
            </div>

            {supportsHalfSessions ? (
              <div className="capacity-grid">
                <div className={`capacity-card ${firstHalfFull ? 'capacity-full' : ''}`}>
                  <span>First half</span>
                  <strong>
                    {Math.max(0, activeCapacity.cap - activeCapacity.first)}
                    <small>
                      {' ' + pluralWord(Math.max(0, activeCapacity.cap - activeCapacity.first), 'space') + ' left'}
                    </small>
                  </strong>
                  <div className="meter">
                    <i
                      className={firstHalfFull ? 'meter-full' : ''}
                      style={{
                        width: `${Math.min(100, activeCapacity.first / activeCapacity.cap * 100)}%`
                      }}
                    />
                  </div>
                </div>

                <div className={`capacity-card ${secondHalfFull ? 'capacity-full' : ''}`}>
                  <span>Second half</span>
                  <strong>
                    {Math.max(0, activeCapacity.cap - activeCapacity.second)}
                    <small>
                      {' ' + pluralWord(Math.max(0, activeCapacity.cap - activeCapacity.second), 'space') + ' left'}
                    </small>
                  </strong>
                  <div className="meter">
                    <i
                      className={secondHalfFull ? 'meter-full' : ''}
                      style={{
                        width: `${Math.min(100, activeCapacity.second / activeCapacity.cap * 100)}%`
                      }}
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div className="capacity-grid" style={{ gridTemplateColumns: '1fr' }}>
                <div className={`capacity-card ${eventIsFull ? 'capacity-full' : ''}`}>
                  <strong>
                    {Math.max(0, activeCapacity.available)}
                    <small>
                      {' ' + pluralWord(Math.max(0, activeCapacity.available), 'space') + ' left'}
                    </small>
                  </strong>
                  <div className="meter">
                    <i
                      className={eventIsFull ? 'meter-full' : ''}
                      style={{
                        width: `${Math.min(100, Math.max(activeCapacity.first, activeCapacity.second) / activeCapacity.cap * 100)}%`
                      }}
                    />
                  </div>
                </div>
              </div>
            )}

            <section className="panel join-panel">
              {eventIsFull ? (
                <>
                  <div className="event-full-message">
                    <div className="event-full-icon">
                      <Users size={23}/>
                    </div>
                    <div>
                      <h2>Sorry, this event is full.</h2>
                      <p>All available spaces have been booked.</p>
                    </div>
                  </div>
                  {supabase && !active.bookings.some(b => localStorage.getItem(tokenKey(b.id))) && (
                    <button type="button" className="primary-button" disabled={watchBusy}
                      style={{width:'100%',justifyContent:'center',fontSize:16,minHeight:54,marginTop:16}}
                      onClick={() => changeEventWatch(active)}>
                      {watchedEvents.includes(active.id) ? <BellOff size={18}/> : <Bell size={18}/>}
                      {watchBusy ? 'Updating…' : watchedEvents.includes(active.id) ? 'Stop watching this event' : 'Notify me if a space becomes available'}
                    </button>
                  )}
                  {watchedEvents.includes(active.id) && <p style={{fontSize:16,marginBottom:0}}>You’re watching this event. We’ll send a one-off alert when a space opens.</p>}
                </>
              ) : (
                <>
                  <h2>Book your spot</h2>

                  <form onSubmit={addBooking}>
                    <label>
                      Your name
                      <input
                        value={join.name}
                        onFocus={() => {
                          if (join.name.trim()) bookingDraftEventRef.current = active.id;
                        }}
                        onChange={e => {
                          bookingDraftEventRef.current = active.id;
                          setJoin(old => ({ ...old, name: e.target.value }));
                        }}
                        maxLength="50"
                        placeholder="Enter your name"
                        required
                      />
                    </label>

                    {supportsHalfSessions && (
                      <>
                        <label>How long are you playing?</label>

                        <div className="slot-options">
                          <button
                            type="button"
                            disabled={firstHalfFull || secondHalfFull}
                            className={[
                              'slot',
                              join.slot === 'full' ? 'selected' : '',
                              firstHalfFull || secondHalfFull ? 'slot-full' : ''
                            ].filter(Boolean).join(' ')}
                            onClick={() => setJoin({ ...join, slot: 'full' })}
                          >
                            <strong>Full session</strong>
                            <span>
                              {firstHalfFull || secondHalfFull
                                ? 'Unavailable'
                                : `${active.start_time.slice(0, 5)} – ${active.end_time.slice(0, 5)}`}
                            </span>
                          </button>

                          <button
                            type="button"
                            disabled={firstHalfFull}
                            className={[
                              'slot',
                              join.slot === 'first' ? 'selected' : '',
                              firstHalfFull ? 'slot-full' : ''
                            ].filter(Boolean).join(' ')}
                            onClick={() => setJoin({ ...join, slot: 'first' })}
                          >
                            <strong>First half only</strong>
                            <span>
                              {firstHalfFull
                                ? 'Fully booked'
                                : `${active.start_time.slice(0, 5)} – ${addHour(active.start_time)}`}
                            </span>
                          </button>

                          <button
                            type="button"
                            disabled={secondHalfFull}
                            className={[
                              'slot',
                              join.slot === 'second' ? 'selected' : '',
                              secondHalfFull ? 'slot-full' : ''
                            ].filter(Boolean).join(' ')}
                            onClick={() => setJoin({ ...join, slot: 'second' })}
                          >
                            <strong>Second half only</strong>
                            <span>
                              {secondHalfFull
                                ? 'Fully booked'
                                : `${addHour(active.start_time)} – ${active.end_time.slice(0, 5)}`}
                            </span>
                          </button>
                        </div>
                      </>
                    )}

                    <button className="primary-button" type="submit" disabled={bookingInProgress}>
                      <Plus size={18}/> {bookingInProgress ? 'Adding you…' : 'Add me to the list'}
                    </button>
                  </form>
                </>
              )}
            </section>

            <section className="panel">
              <div className="section-head">
                <div>
                  <h2>Who's playing?</h2>
                </div>

                <span className="count-pill">
                  {active.bookings.length} booked
                </span>
              </div>

              {active.bookings.length === 0 ? (
                <div className="empty-lineup">
                  No players yet. Be the first to join.
                </div>
              ) : (
                <div className="player-list">
                  {active.bookings.map(b => (
                    <div className="player-row" key={b.id}>
                      <div className="avatar">
                        {b.player_name.trim().slice(0, 1).toUpperCase()}
                      </div>

                      <div className="player-info">
                        <strong>{b.player_name}</strong>
                        {supportsHalfSessions && (
                          <span>
                            {b.slot === 'full'
                              ? 'Entire session'
                              : b.slot === 'first'
                                ? 'First half'
                                : 'Second half'}
                          </span>
                        )}
                      </div>

                      {(organiserMode || !!localStorage.getItem(tokenKey(b.id))) && (
                        <button
                          type="button"
                          className="remove-button organiser-remove-button"
                          onClick={() => openSheet({ type: 'remove', event: active, booking: b, own: !!localStorage.getItem(tokenKey(b.id)) })}
                          title={localStorage.getItem(tokenKey(b.id)) ? 'Cancel your booking' : 'Remove this player'}
                          aria-label={localStorage.getItem(tokenKey(b.id)) ? 'Cancel your booking' : `Remove ${b.player_name}`}
                        >
                          <X size={15}/>
                          <span>{localStorage.getItem(tokenKey(b.id)) ? 'Cancel booking' : 'Remove'}</span>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {organiserMode && (
              <section className="organiser-active-panel" aria-label="Organiser controls" style={{ flexWrap: 'wrap' }}>
                <div className="organiser-active-copy">
                  <div className="organiserModeHeader">
                  <ShieldCheck size={20}/>
                    <h2>Organiser mode enabled</h2>
                    </div>
                    <span>You can remove players and manage your {contributionCourts} contributed {pluralWord(contributionCourts, 'court')}.</span>
                </div>

                <button
                  type="button"
                  className="organiser-exit-button"
                  onClick={exitOrganiserMode}
                >
                  <LogOut size={15}/>
                  Exit
                </button>

                <div style={{ display: 'grid', gap: 10, width: '100%' }}>
                  <button type="button" className="secondary-button"
                    style={{ width: '100%', justifyContent: 'center', minHeight: 54, opacity: editLockReason ? 0.6 : 1 }}
                    disabled={!!editLockReason} onClick={openEventEditor}>
                    {editLockReason ? <Lock size={16}/> : <Pencil size={16}/>} Edit event details
                  </button>
                  {editLockReason && <span style={{ fontSize: 16, color: '#222' }}>{editLockReason}</span>}
                  <button type="button" className="primary-button" onClick={openCourtManagement}
                    style={{ width: '100%' }}>
                    <Users size={18}/> Manage my courts
                  </button>
                </div>

                <div className="organiser-cancel-section">
                  <div className="organiser-cancel-copy">
                    <h2>Cancel your {pluralWord(contributionCourts, 'court')}</h2>
                    <span>
                      Only your contributed courts will be removed. Any other organisers' courts remain booked on this site.
                      If no courts remain, the event will be cancelled.
                    </span>
                  </div>

                  <button
                    type="button"
                    className="cancel-event-button"
                    onClick={() => openSheet({ type: 'cancel', event: active, courts: contributionCourts })}
                    disabled={cancelling}
                  >
                    <CalendarX size={16}/>
                    {cancelling ? 'Cancelling…' : `Cancel my ${pluralWord(contributionCourts, 'court')}`}
                  </button>
                </div>
              </section>
            )}

            <div className="share-footer">
              <button
                className="secondary-button"
                onClick={() => share(active)}
              >
                <Share2 size={16}/> Share event
              </button>
              <button
                type="button"
                className="secondary-button calendar-event-button"
                onClick={() => showCalendar(active)}
              >
                <CalendarPlus size={16}/> Add to calendar
              </button>

              <p>
                Share this event in your WhatsApp group so everyone can join.
              </p>
            </div>

            {!organiserMode && (
              <div className="organiser-footer">
                <ShieldCheck size={17}/>
                <span>Organising this session?</span>
                <button
                  className="secondary-button"
                  onClick={() => openSheet({ type: 'organiser', event: active })}
                >
                  Enter organiser key
                </button>
              </div>
            )}

          </section>
        ) : (
          <section className="events-section">
            <div className="section-head" style={{flexWrap:'wrap',gap:12}}>
              <div>
                <h2>Available sessions</h2>
              </div>
              <button className="secondary-button" style={{fontSize:16,minHeight:44,flexShrink:0}}
                onClick={() => openNotifications()} aria-label="Notification settings">
                <Bell size={18}/> Notifications{notificationsEnabled && <Check size={16} aria-label="Enabled"/>}
              </button>
            </div>

            {selected && !loading && !active && (
              <div className="empty-state" role="status" style={{ marginBottom: 15 }}>
                <CalendarX size={28}/>
                <strong>This event is no longer available.</strong>
                <span>It may have been cancelled, passed, or the link may be incorrect.</span>
                <button className="secondary-button" onClick={backToOverview}>
                  <ArrowLeft size={16}/> All events
                </button>
              </div>
            )}

            {loading ? (
              <div className="empty-state">Loading sessions…</div>
            ) : visible.length === 0 ? (
              <div className="empty-state">
                <CalendarDays size={28}/>
                <strong>No sessions available yet.</strong>
                <span>Be the first to organise a game.</span>
              </div>
            ) : (
              <div className="event-date-groups">
                {Object.entries(visible.reduce((groups, event) => {
                  (groups[event.event_date] ||= []).push(event);
                  return groups;
                }, {})).sort(([a], [b]) => a.localeCompare(b)).map(([date, dayEvents]) => (
                  <section className="event-date-group" key={date}>
                    <h3 className="event-date-heading"><CalendarDays size={20}/> {fmtDate(date)}</h3>
                    <div className="event-grid">
                {[...dayEvents].sort((a, b) => a.start_time.localeCompare(b.start_time)).map(e => {
                  const c = counts(e);
                  const firstFull = c.first >= c.cap;
                  const secondFull = c.second >= c.cap;
                  const hasHalfSessions = duration(e) >= 120;
                  const isFull = hasHalfSessions ? firstFull && secondFull : firstFull || secondFull;

                  return (
                    <article
                      className={`event-card ${isFull ? 'event-card-full' : ''}`}
                      key={e.id}
                      onClick={() => openEvent(e.id)}
                    >
                      <h3>
                        {e.start_time.slice(0, 5)} – {e.end_time.slice(0, 5)}
                      </h3>

                      <div className="card-location" style={{ flexWrap: 'wrap' }}>
                        <MapPin size={15}/>{e.location}
                        {e.bookings.some(b => {
                          try {
                            return !!localStorage.getItem(tokenKey(b.id));
                          } catch {
                            return false;
                          }
                        }) && (
                          <span style={{
                            marginLeft: 'auto',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            padding: '5px 10px',
                            borderRadius: 20,
                            background: '#eaf3eb',
                            color: '#1c5a40',
                            fontSize: '16px',
                            fontWeight: 700,
                            whiteSpace: 'nowrap'
                          }}>
                            <Check size={16} aria-hidden="true"/> You're in!
                          </span>
                        )}
                      </div>

                      <div className="card-bottom">
                        <span>
                          <Users size={15}/>{e.courts} {pluralWord(e.courts, 'court')}
                        </span>

                        <strong className={isFull ? 'full' : ''}>
                          {isFull
                            ? 'Full'
                            : hasHalfSessions && (firstFull || secondFull)
                              ? 'Half session available'
                              : `${c.available} ${pluralWord(c.available, 'space')} available`}
                        </strong>
                      </div>

                      {hasHalfSessions ? (
                        <>
                          <div className="dual-meter">
                            <div className="dual-meter-track">
                              <i
                                className={firstFull ? 'meter-full' : ''}
                                style={{
                                  width: `${Math.min(100, c.first / c.cap * 100)}%`
                                }}
                              />
                            </div>

                            <div className="dual-meter-track">
                              <i
                                className={secondFull ? 'meter-full' : ''}
                                style={{
                                  width: `${Math.min(100, c.second / c.cap * 100)}%`
                                }}
                              />
                            </div>
                          </div>

                          <div className="meter-labels">
                            <span className={firstFull ? 'capacity-label-full' : ''}>
                              1st half: {Math.max(0, c.cap - c.first)} free
                            </span>
                            <span className={secondFull ? 'capacity-label-full' : ''}>
                              2nd half: {Math.max(0, c.cap - c.second)} free
                            </span>
                          </div>
                        </>
                      ) : (
                        <div className="dual-meter">
                          <div className="dual-meter-track" style={{ flex: '1 1 100%', width: '100%' }}>
                            <i
                              className={isFull ? 'meter-full' : ''}
                              style={{
                                width: `${Math.min(100, Math.max(c.first, c.second) / c.cap * 100)}%`
                              }}
                            />
                          </div>
                        </div>
                      )}
                    </article>
                  );
                })}
                    </div>
                  </section>
                ))}
              </div>
            )}
          </section>
        )}
      </main>

      {!active && (
        <div className="fixed-create">
          <button
            className="primary-button"
            onClick={openCreateOverlay}
            disabled={creating || !!createdEvent || modal}
          >
            <Plus size={20}/>
            Create a new event
          </button>
        </div>
      )}

      {modal && (() => {
        const { step, editing } = createPosition;
        const draft = editing ? editDraft || form : form;
        const matching = matchingCreateEvent(events, draft);
        const limit = createCourtLimit(events, draft);
        const draftCourtCount = Number(draft.courts) || 0;
        const totalCourts = (matching?.courts || 0) + draftCourtCount;
        const proposedCapacity = matching?.public_code === '5PRMAP' ? Math.min(16, totalCourts * 5) : totalCourts * 5;
        const isSummary = step === CREATE_SUMMARY_STEP && !editing;
        const errors = isSummary ? createSummaryErrors(draft, events, placesConfirmed) : createStepErrors(step, draft, events);
        const shownErrors = createValidationAttempted ? errors : {};
        const prompt = createValidationMessage(shownErrors) + (isSummary && Object.keys(shownErrors).some(key => key !== 'placesConfirmed') ? ' Use Edit to correct the highlighted details.' : '');
        const hasError = (...keys) => keys.some(key => !!shownErrors[key]);
        const invalidProps = (...keys) => hasError(...keys) ? {
          'aria-invalid': true, 'aria-describedby': 'wizard-validation-prompt', 'data-wizard-invalid': 'true'
        } : {};
        const groupClass = (base, ...keys) => base + (hasError(...keys) ? ' wizard-invalid-group' : '');
        const inputClass = key => hasError(key) ? 'wizard-invalid' : undefined;
        const rowFields = [['event_date'], ['start_time','end_time'], ['location'], ['courts'], ['creator_name','playingSlot']];
        const showSlots = duration(draft) >= 120;
        const summaryRows = [
          { icon: CalendarDays, label: 'Date', value: draft.event_date ? fmtDate(draft.event_date) + ' ' + draft.event_date.slice(0, 4) : '', step: 0 },
          { icon: Clock3, label: 'Time', value: `${draft.start_time} – ${draft.end_time}`, step: 1 },
          { icon: MapPin, label: 'Location', value: draft.location, step: 2 },
          { icon: Users, label: 'Your courts', value: `${draft.courts} ${pluralWord(draft.courts, 'court')}`, step: 3 },
          { icon: ShieldCheck, label: 'Organiser', value: draft.creator_name,
            detail: draft.playing ? `Playing · ${playingSlotLabel(draft.playingSlot)}` : 'Not playing', step: 4 }
        ];
        return (
          <div className="modal-backdrop" onMouseDown={e => {
            if (e.target === e.currentTarget) closeCreateOverlay();
          }}>
            <div key={`${step}-${editing}`} className="modal create-wizard" role="dialog" aria-modal="true" aria-labelledby="create-wizard-heading">
              <div className="wizard-header">
                {step > 0 || editing ? (
                  <button type="button" className="icon-button" onClick={wizardBack}
                    disabled={creating} aria-label={editing ? 'Back to summary without saving' : 'Previous step'}>
                    <ArrowLeft size={20}/>
                  </button>
                ) : <span aria-hidden="true"/>}
                <span className="wizard-counter">{editing ? '' : `Step ${step + 1} of ${CREATE_STEPS.length}`}</span>
                <button type="button" className="icon-button" onClick={closeCreateOverlay} disabled={creating}
                  aria-label={editing ? 'Discard changes and return to summary' : 'Close create event'}>
                  <X/>
                </button>
              </div>
              {!editing && (
                <div className="wizard-progress" aria-hidden="true">
                  {CREATE_STEPS.map((_, i) => <i key={i} className={i <= step ? 'done' : ''}/>)}
                </div>
              )}
              <h2 className="wizard-heading" id="create-wizard-heading">{CREATE_STEPS[step]}</h2>

              <form noValidate onSubmit={submitCreateStep}>
                {step === 0 && (
                  <>
                    <p className="wizard-intro">Choose the date you've booked your courts for.</p>
                    {!editing && <div className="capacity-note book-courts">
                      <div><CalendarDays size={20} style={{ flexShrink: 0 }}/><h2>Book your courts first</h2></div>
                      <p>This website does not book courts. Please book your courts through the Places Leisure app before creating an event here. This website is only for letting the wider group know what has been booked and when.</p>
                    </div>}
                    <label>Event date
                      <input type="date" className={inputClass('event_date')} {...invalidProps('event_date')} min={ukDateKey()} value={draft.event_date}
                        onChange={e => changeCreateDraft({ event_date: e.target.value })} required disabled={creating}/>
                    </label>
                  </>
                )}

                {step === 1 && (
                  <>
                    <p className="wizard-intro">When does your session start and finish?</p>
                    <div className="form-row">
                      <label>From
                        <input type="time" className={inputClass('start_time')} {...invalidProps('start_time')} value={draft.start_time} required disabled={creating}
                          onChange={e => changeCreateDraft({ start_time: e.target.value })}/>
                      </label>
                      <label>Until
                        <input type="time" className={inputClass('end_time')} {...invalidProps('end_time')} value={draft.end_time} required disabled={creating}
                          onChange={e => changeCreateDraft({ end_time: e.target.value })}/>
                      </label>
                    </div>

                  </>
                )}

                {step === 2 && (
                  <>
                    <p className="wizard-intro">Where have you booked your courts?</p>
                    <div className={groupClass('wizard-venue-options', 'location')} role="group" aria-label="Location" {...invalidProps('location')}>
                      {Object.keys(LOCATIONS).map(name => (
                        <button type="button" key={name}
                          className={`court-option wizard-venue ${draft.location === name ? 'active' : ''}`}
                          aria-pressed={draft.location === name} disabled={creating}
                          onClick={() => changeCreateDraft({ location: name,
                            ...(!editing && draft.location !== name ? { courts: '' } : {}) })}>
                          <span><MapPin size={18}/>{name}</span>
                          {draft.location === name && <Check size={20}/>}
                        </button>
                      ))}
                    </div>
                  </>
                )}

                {step === 3 && (
                  <>
                    <p className="wizard-intro">How many courts have you booked at {draft.location}?</p>
                    {matching && <div className="capacity-note">
                      <Users size={20}/><span>This session already has {matching.courts} {pluralWord(matching.courts, 'court')}. You can add {limit} more.</span>
                    </div>}
                    <div className={groupClass('court-options', 'courts')} role="group" aria-label="Number of courts" {...invalidProps('courts')}>
                      {Array.from({ length: limit }, (_, i) => i + 1).map(n => (
                        <button type="button" key={n}
                          className={`court-option ${draftCourtCount === n ? 'active' : ''}`}
                          aria-pressed={draftCourtCount === n} disabled={creating}
                          onClick={() => changeCreateDraft({ courts: String(n) })}>{n}</button>
                      ))}
                    </div>
                    {limit === 0 && !hasError('courts') && <p className="wizard-error">No more courts can be added to this session. Go back and check your date, time and location.</p>}
                    {draftCourtCount > 0 && draftCourtCount <= limit &&
                      <div className="capacity-note"><Users size={18}/>
                        <span>Up to <strong>{proposedCapacity} {pluralWord(proposedCapacity, 'player')}</strong> at any one time across the session.</span>
                      </div>}
                  </>
                )}

                {step === 4 && (
                  <>
                    <label>Your name
                      <input className={inputClass('creator_name')} {...invalidProps('creator_name')} value={draft.creator_name} maxLength={50} required disabled={creating}
                        onChange={e => changeCreateDraft({ creator_name: e.target.value })} placeholder="Enter your name"/>
                    </label>
                    <label className="wizard-check">
                      <input type="checkbox" checked={draft.playing} disabled={creating}
                        onChange={e => changeCreateDraft({ playing: e.target.checked })}/>
                      <span>I'm playing in this session</span>
                    </label>
                    {draft.playing && (
                      <>
                        <label>How long are you playing?</label>
                        <div className={groupClass('slot-options', 'playingSlot')} role="group" aria-label="Playing time" {...invalidProps('playingSlot')}>
                          {(['full', ...(showSlots ? ['first','second'] : [])]).map(choice => (
                            <button type="button" key={choice} disabled={creating}
                              className={`slot ${draft.playingSlot === choice ? 'selected' : ''}`}
                              aria-pressed={draft.playingSlot === choice}
                              onClick={() => changeCreateDraft({ playingSlot: choice })}>
                              <strong>{playingSlotLabel(choice)}</strong>
                              <span>{choice === 'second' ? addHour(draft.start_time) : draft.start_time} – {choice === 'first' ? addHour(draft.start_time) : draft.end_time}</span>
                            </button>
                          ))}
                        </div>
                      </>
                    )}
                  </>
                )}

                {isSummary && (
                  <>
                    <p className="wizard-intro">Make sure everything matches your Places Leisure booking.</p>
                    <div className="wizard-summary">
                      {summaryRows.map(row => (
                        <div className={groupClass('wizard-summary-row', ...rowFields[row.step])} key={row.step} {...invalidProps(...rowFields[row.step])}>
                          <row.icon size={20}/>
                          <div><span>{row.label}</span><strong>{row.value}</strong>{row.detail && <span>{row.detail}</span>}</div>
                          <button type="button" className="secondary-button" onClick={() => startSummaryEdit(row.step)}
                            disabled={creating} aria-label={`Edit ${row.label.toLowerCase()}`}>Edit</button>
                        </div>
                      ))}
                    </div>
                    <div className="capacity-note"><Users size={20}/>
                      <span>{matching ? `Your courts will be added to an existing event. ${totalCourts} ${pluralWord(totalCourts, 'court')} in total.` : `New session: ${totalCourts} ${pluralWord(totalCourts, 'court')}.`} Capacity for {proposedCapacity} players at any one time.</span>
                    </div>
                    <label className={groupClass('wizard-check', 'placesConfirmed')} {...invalidProps('placesConfirmed')}>
                      <input type="checkbox" checked={placesConfirmed} disabled={creating} {...invalidProps('placesConfirmed')}
                        onChange={e => setPlacesConfirmed(e.target.checked)}/>
                      <span>I've already booked these courts in the Places Leisure app.</span>
                    </label>
                  </>
                )}

                {prompt && <p id="wizard-validation-prompt" className="wizard-validation-prompt" role="alert">{prompt}</p>}
                {createError && <p className="wizard-error" role="alert">{createError}</p>}
                <div className="wizard-actions">
                  <button type="submit" className="primary-button"
                    disabled={creating}>
                    {creating ? 'Creating event…' : editing ? 'Confirm change' : isSummary ? 'Create event' : 'Continue'}
                    {!creating && (editing ? <Check size={18}/> : <ArrowLeft className="arrow-flip" size={18}/>)}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {createdEvent && (
        <div className="modal-backdrop organiser-token-backdrop">
          <div className="modal organiser-token-modal create-wizard-success">
            <div className="modal-head">
              <div>
                <div className="eyebrow">
                  {createdEvent.merged ? 'SESSION UPDATED' : 'SUCCESS'}
                </div>
                <h2>
                  {createdEvent.merged
                    ? `${pluralWord(createdEvent.courts, 'Court', 'Courts')} added successfully`
                    : 'Event created successfully'}
                </h2>
              </div>

              <div className="success-icon">
                <ShieldCheck size={26}/>
              </div>
            </div>

            <p>
              {createdEvent.merged
                ? `Your ${createdEvent.courts} additional ${pluralWord(createdEvent.courts, 'court')} ${pluralWord(createdEvent.courts, 'has', 'have')} been added to the existing ${createdEvent.location} session.`
                : `Your ${createdEvent.location} session is ready to go.`}
            </p>

            {createdEvent.storageWarning && (
              <p role="alert">Your browser could not save your access credentials. Copy your organiser key before continuing; automatic booking cancellation may not be available on this device.</p>
            )}
            {createdEvent.bookingStatus === 'booked' && (
              <div className="capacity-note"><Check size={18}/><span>You’re on the list! ({playingSlotLabel(createdEvent.slot)})</span></div>
            )}
            {createdEvent.bookingStatus === 'already_booked' && (
              <p>A player with your name is already on the list. No duplicate was added. Your original booking has not changed.</p>
            )}
            {createdEvent.bookingStatus === 'full' && (
              <p>Your courts were added successfully, but the requested playing time is full. You have not been added to the player list.</p>
            )}

            <div className="token-heading">
              <strong>Your private organiser key</strong>
              <span>Keep this safe — you'll need it to manage the event.</span>
            </div>

            <div className="organiser-token-value">
              <code>{createdEvent.token}</code>
              <button
                type="button"
                className="icon-button"
                onClick={copyOrganiserToken}
                title="Copy organiser key"
              >
                <Copy size={18}/>
              </button>
            </div>

            <div className="token-warning">
              <ShieldCheck size={18}/>
              <span>
                Anyone with this key can remove players and cancel your contributed courts.
                Only a hash is stored in the database. Save your key somewhere safe,
                as it will not be shown again.
              </span>
            </div>

            {createdEvent.bookingStatus === 'booked' && (
              <button type="button" className="secondary-button wizard-calendar"
                onClick={() => openSheet({ type: 'calendar',
                  event: events.find(e => e.id === createdEvent.eventId) || createdEvent.event,
                  slot: createdEvent.slot, justBooked: true })}>
                <CalendarPlus size={18}/> Add to calendar
              </button>
            )}

            <button
              className="primary-button submit-button"
              onClick={continueToCreatedEvent}
            >
              Continue to event
              <ArrowLeft className="arrow-flip" size={17}/>
            </button>

            <p className="token-reminder">
              We recommend copying this key and saving it somewhere safe
              before continuing.
            </p>
          </div>
        </div>
      )}

      {sheet && (
        <BottomSheet
          key={sheet.type}
          extraClass={createdEvent && sheet.type === 'calendar' ? 'create-success-calendar' : ''}
          title={
            sheet.type === 'discard-create' ? 'Discard this event?'
              : sheet.type === 'remove'
              ? (sheet.own ? 'Cancel your booking?' : 'Remove player?')
              : sheet.type === 'notifications' ? (sheet.watchEvent ? 'Get a space alert' : 'Notifications')
              : sheet.type === 'booking-race' ? 'Someone beat you to it!'
              : sheet.type === 'booking-cancellation-result' ? 'A space has become available!'
              : sheet.type === 'cancel' ? `Cancel your ${pluralWord(sheet.courts, 'court')}?`
              : sheet.type === 'manage-courts' ? 'Manage my courts'
              : sheet.type === 'edit-event' ? 'Edit event details'
              : sheet.type === 'event-edit-result' ? 'Event details updated'
              : sheet.type === 'court-increase-result' ? 'Courts added successfully'
              : sheet.type === 'cancellation-result'
                ? (sheet.result.event_cancelled ? 'Event cancelled'
                  : sheet.result.removed_count > 0 ? 'This event was full'
                  : sheet.reduction ? 'Your court contribution has been updated'
                  : `Your ${pluralWord(sheet.result.cancelled_courts, 'court')} ${sheet.result.cancelled_courts === 1 ? 'has' : 'have'} been cancelled`)
              : sheet.type === 'organiser' ? 'Enter organiser key'
              : sheet.type === 'share' ? 'Share event'
              : sheet.justBooked ? 'You’re on the list!' : 'Add to calendar'
          }
          busy={sheetBusy || notificationBusy}
          onClose={closeSheet}
        >
          {sheet.type === 'notifications' && (() => {
            const support = pushSupport();
            const options = [
              ['new_events','New events'],
              ['vacancy','Spaces becoming available at any event'],
              ['courts','Additional courts added'],
              ['reminders','Reminders for my bookings'],
              ['changes','Changes or cancellations to my bookings']
            ];
            return (
              <>
                {sheet.watchEvent && <p className="court-sheet-copy" style={{fontSize:16}}>We’ll send you a one-off notification when a space becomes available for this session, even if general space alerts are switched off.</p>}
                {!support.standalone && (
                  <div style={{borderRadius:10,background:'#edf3ee',padding:14,marginBottom:14,fontSize:16,color:'#24633d'}}>
                    <strong>Install Pickleball</strong>
                    <p style={{margin:'7px 0 0',fontSize:16}}>
                      {support.ios ? 'On iPhone, tap Share in Safari, then Add to Home Screen. Open Pickleball from its icon to enable notifications (iOS 16.4 or later).'
                        : 'For an app-like experience, use your browser’s Add to Home screen or Install app option. Settings are shared with the installed app when it uses the same browser subscription.'}
                    </p>
                    {installAvailable && <button type="button" className="secondary-button" style={{fontSize:16,marginTop:12}} onClick={installPickleball}><Download size={18}/> Install app</button>}
                  </div>
                )}
                {!support.configured || !supabase ? (
                  <p className="court-sheet-copy" style={{fontSize:16}}>Push notifications are not configured yet.</p>
                ) : (!support.supported || (support.ios && !support.standalone)) ? (
                  <p className="court-sheet-copy" style={{fontSize:16}}>Notifications are not available in this browser. {support.ios ? 'Open the installed Home Screen app first.' : 'Try a supported browser such as Chrome.'}</p>
                ) : (
                  <>
                    <div role="status" style={{borderRadius:10,padding:12,background:notificationsEnabled?'#edf3ee':'#f3f5f3',fontSize:16,color:notificationsEnabled?'#24633d':'#52665a',marginBottom:12}}>
                      <strong>{notificationChecking?'Checking notifications…':notificationCheckError?'Notification status unavailable':notificationsEnabled?'Notifications enabled':support.permission==='denied'?'Notifications blocked':'Notifications not enabled'}</strong>
                      <p style={{margin:'6px 0 0',fontSize:16,lineHeight:1.4}}>
                        {notificationCheckError || (support.permission==='denied'?'Allow notifications for Pickleball in your browser or device settings, then return here.':notificationsEnabled?'Your saved preferences are shared wherever this browser subscription is used.':support.standalone?'Enable notifications for this installed app. Your browser or device may require separate permission.':'Enable notifications for this browser. If your installed app uses a separate subscription, enable them there too.')}
                      </p>
                      {notificationCheckError && <button type="button" className="secondary-button" style={{fontSize:16,marginTop:8}} disabled={notificationChecking} onClick={()=>notificationRefreshRef.current?.(true)}>Try again</button>}
                    </div>
                    <p className="court-sheet-copy" style={{fontSize:16}}>Choose the notifications you want.</p>
                    <div style={{display:'grid',gap:12,margin:'16px 0'}}>
                      {options.map(([key,caption]) => (
                        <label key={key} style={{display:'flex',flexDirection:'row',alignItems:'center',gap:12,fontSize:16,lineHeight:1.4,color:'#17251f',fontWeight:600}}>
                          <input type="checkbox" checked={notificationPrefs[key] === true}
                            disabled={notificationBusy || notificationChecking || !!notificationCheckError || support.permission==='denied'}
                            style={{width:23,height:23,flex:'0 0 23px',accentColor:'#1c5a40'}}
                            onChange={e=>{notificationDraftDirty.current=true;setNotificationPrefs(old=>({...old,[key]:e.target.checked}));}}/>
                          {caption}
                        </label>
                      ))}
                    </div>
                    {notificationsEnabled && watchedEvents.length > 0 && (
                      <div style={{margin:'12px 0',paddingTop:12,borderTop:'1px solid #dfe6df'}}>
                        <strong style={{fontSize:16}}>Watched sessions</strong>
                        {events.filter(e=>watchedEvents.includes(e.id)).map(e=>(
                          <div key={e.id} style={{display:'flex',flexWrap:'wrap',alignItems:'center',justifyContent:'space-between',gap:8,padding:'10px 0',fontSize:16}}>
                            <span>{fmtDate(e.event_date)} · {e.location} · {e.start_time.slice(0,5)}</span>
                            <button type="button" className="secondary-button" disabled={watchBusy || notificationBusy}
                              style={{fontSize:16}} onClick={()=>changeEventWatch(e)}>Stop watching</button>
                          </div>
                        ))}
                      </div>
                    )}
                    {notificationsEnabled && (
  <div className="notification-warning" role="note">
    <strong>Important</strong>
    <p>
      Clearing cookies and website data, resetting browser
      permissions or removing the installed app may disable
      notifications and remove your saved booking and
      organiser access. You may need to enable
      notifications again.
    </p>
  </div>
)}
                    {notificationFeedback && <p role="status" style={{fontSize:16,lineHeight:1.4}}>{notificationFeedback}</p>}
                    <div className="court-sheet-actions single">
                      <button type="button" className="primary-button" disabled={notificationBusy || notificationChecking || !!notificationCheckError || support.permission==='denied'}
                        style={{fontSize:16,minHeight:48}}
                        onClick={()=>notificationAction(notificationsEnabled?'save':'enable')}>
                        <Bell size={18}/>{notificationBusy?'Please wait…':notificationChecking?'Checking…':notificationsEnabled?(sheet.watchEvent?'Notify me':'Save preferences'):'Enable notifications'}
                      </button>
                      {notificationsEnabled && <>
                        <button type="button" className="secondary-button" disabled={notificationBusy || notificationChecking || !!notificationCheckError}
                          style={{fontSize:16,minHeight:44}} onClick={()=>notificationAction('test')}>Send a test notification</button>
                        <button type="button" className="secondary-button" disabled={notificationBusy || notificationChecking || !!notificationCheckError}
                          style={{fontSize:16,minHeight:44}} onClick={()=>notificationAction('disable')}>Turn off notifications</button>
                      </>}
                    </div>
                  </>
                )}
              </>
            );
          })()}

          {sheet.type === 'discard-create' && (
            <>
              <p className="court-sheet-copy create-discard-copy">Your entered details will be lost. The event has not been created.</p>
              <div className="court-sheet-actions create-discard-actions">
                <button type="button" className="secondary-button" onClick={closeSheet}>Keep editing</button>
                <button type="button" className="court-sheet-danger" onClick={discardCreateFlow}>Discard</button>
              </div>
            </>
          )}
          {sheet.type === 'remove' && (
            <>
              <p className="court-sheet-copy">
                {sheet.own
                  ? 'Are you sure you want to cancel your place? Your space will become available to someone else.'
                  : `Are you sure you want to remove ${sheet.booking.player_name} from this session? Their space will become available to someone else.`}
              </p>
              <div className="court-sheet-actions">
                <button type="button" className="secondary-button"
                  disabled={sheetBusy} onClick={closeSheet}>Keep booking</button>
                <button type="button" className="court-sheet-danger"
                  disabled={sheetBusy}
                  onClick={() => handleSheetAction(() => removeBooking(sheet.booking, sheet.event))}>
                  {sheetBusy ? 'Removing…' : sheet.own ? 'Cancel booking' : 'Remove player'}
                </button>
              </div>
            </>
          )}

          {sheet.type === 'booking-race' && (() => {
            const event = active?.id === sheet.eventId ? active : null;
            const slots = event && !sheet.availabilityUnknown ? availableBookingSlots(event) : null;
            const chosenAvailable = !!slots?.[sheet.slot];
            const options = slots
              ? (chosenAvailable ? [sheet.slot] : ['full', 'first', 'second'].filter(slot => slots[slot]))
              : [];
            return (
              <>
                <p className="court-sheet-copy">
                  {chosenAvailable
                    ? 'The space you were trying to book was taken, but your chosen time has become available again. You can try again.'
                    : options.length
                      ? 'The time you were trying to book is no longer available, but another part of the session has space. Your name has been kept so you can choose a different time.'
                      : 'Unfortunately, the space you were trying to book is no longer available. Keep an eye out in case a space becomes available.'}
                </p>
                <div className="court-sheet-actions single">
                  {options.map(slot => (
                    <button type="button" key={slot} className="primary-button"
                      style={{ fontSize: 16 }}
                      onClick={() => {
                        // Choose the alternative only; do not submit on the player's behalf.
                        setJoin(old => ({ ...old, slot }));
                        closeSheet();
                      }}>
                      {chosenAvailable ? 'Try again' : `Choose ${slot === 'first' ? 'first half' : slot === 'second' ? 'second half' : 'full session'}`}
                    </button>
                  ))}
                  <button type="button"
                    style={{ fontSize: 16 }}
                    className={options.length ? 'secondary-button' : 'primary-button'}
                    onClick={closeSheet}>Got it</button>
                </div>
              </>
            );
          })()}

          {sheet.type === 'booking-cancellation-result' && (
            <>
              <p className="court-sheet-copy">
                {sheet.own ? 'Your booking has been cancelled.' : 'The player has been removed.'}
                {' '}A space has become available for someone else to join. Let the group know.
              </p>
              <div className="court-sheet-actions single">
                <button type="button" className="primary-button" disabled={sheetBusy}
                  onClick={() => shareBookingCancellation(sheet)}>
                  <Share2 size={18}/> Let the group know
                </button>
                <button type="button" className="secondary-button" onClick={closeSheet}
                  disabled={sheetBusy}>No thanks</button>
              </div>
              {sheet.manualMessage && (
                <textarea className="court-sheet-share" value={sheet.manualMessage}
                  readOnly rows={5} aria-label="Share message" onFocus={e => e.target.select()}/>
              )}
            </>
          )}

          {sheet.type === 'cancel' && (
            <>
              <p className="court-sheet-copy">
                Cancel your {sheet.courts} {pluralWord(sheet.courts, 'court')} at {sheet.event.location} on {fmtDate(sheet.event.event_date)}
                {' '}({sheet.event.start_time.slice(0, 5)} – {sheet.event.end_time.slice(0, 5)})?
              </p>
              <p className="court-sheet-copy">
                {sheet.courts === sheet.event.courts
                  ? 'These are the last courts. The event will be removed from the public list.'
                  : 'Other organisers’ courts will remain. If the new capacity is too low, players who joined first will keep their places, subject to their chosen playing times.'}
                {' '}This cannot be undone in the app. Remember to cancel your courts separately in the Places Leisure app.
              </p>
              <div className="court-sheet-actions">
                <button type="button" className="secondary-button"
                  onClick={closeSheet} disabled={sheetBusy}>Keep my {pluralWord(sheet.courts, 'court')}</button>
                <button type="button" className="court-sheet-danger" disabled={sheetBusy}
                  onClick={() => handleSheetAction(() => cancelEvent(sheet.event))}>
                  {sheetBusy ? 'Cancelling…' : `Cancel my ${pluralWord(sheet.courts, 'court')}`}
                </button>
              </div>
            </>
          )}

          {sheet.type === 'cancellation-result' && (
            <>
              <p className="court-sheet-copy">
                {sheet.result.event_cancelled
                  ? 'There are no courts remaining, so the entire event has been cancelled. Please let the group know.'
                  : sheet.result.removed_count > 0
                    ? "The cancellation of your contributed courts means we're now over capacity for this event. Some players have lost their spots — players who joined first have kept theirs, subject to their chosen playing times. Inform the group to check whether they’re still on the list."
                    : `${sheet.reduction ? 'Your court contribution has been reduced.' : 'Your contribution has been cancelled.'} The session is still going ahead with ${sheet.result.remaining_courts} ${pluralWord(sheet.result.remaining_courts, 'court')}. No players have lost their spots.`}
              </p>
              {sheet.result.removed_count > 0 && (
                <p className="court-sheet-copy">
                  {sheet.result.removed_count} {pluralWord(sheet.result.removed_count, 'player')} {sheet.result.removed_count === 1 ? 'has' : 'have'} lost their place.
                </p>
              )}
              <div className="court-sheet-actions single">
                <button type="button" className="primary-button" disabled={sheetBusy}
                  onClick={() => shareCancellation(sheet)}>
                  <Share2 size={18}/> Let the group know
                </button>
              </div>
              {sheet.manualMessage && (
                <textarea className="court-sheet-share" value={sheet.manualMessage}
                  readOnly rows={6} onFocus={e => e.target.select()}/>
              )}
            </>
          )}

          {sheet.type === 'manage-courts' && (() => {
            const event = active?.id === sheet.event.id ? active : sheet.event;
            const otherCourts = Math.max(0, event.courts - contributionCourts);
            const maxOwn = Math.max(contributionCourts, (LOCATIONS[event.location] || 0) - otherCourts);
            const total = otherCourts + sheet.courts;
            const previous = counts(event).cap;
            const cap = counts({ ...event, courts: total }).cap;
            const reducing = sheet.courts < sheet.originalCourts;
            const stale = contributionCourts !== sheet.originalCourts;
            const c = counts(event);
            return (
              <form className="court-sheet-form" onSubmit={e => {
                e.preventDefault();
                handleSheetAction(() => resizeCourts(sheet));
              }}>
                <p className="court-sheet-copy">
                  Change only the courts you have personally booked. Changes on this website do not book or cancel courts in the Places Leisure app.
                </p>
                <label>Your contributed courts</label>
                <div className="court-options">
                  {Array.from({ length: maxOwn }, (_, i) => i + 1).map(n => (
                    <button type="button" key={n} disabled={sheetBusy || stale}
                      className={n === sheet.courts ? 'court-option active' : 'court-option'}
                      aria-pressed={n === sheet.courts}
                      onClick={() => setSheet(old => ({ ...old, courts: n }))}>{n}</button>
                  ))}
                </div>
                <div className="capacity-note"><Users size={18}/>
                  <span><strong>{total} {pluralWord(total, 'court')} · {cap}-player capacity</strong></span>
                </div>
                {reducing && <p className="court-sheet-copy" style={{ color: '#a53636' }}>
                  {c.first > cap || c.second > cap
                    ? 'This reduction will remove bookings that no longer fit. Players who joined first retain priority for their chosen playing times.'
                    : 'Reducing your courts lowers available capacity. Other organisers’ courts remain unchanged.'}
                </p>}
                {!reducing && cap > previous && <p className="court-sheet-copy">
                  This increases capacity by {cap - previous} {pluralWord(cap - previous, 'space')} at any one time.
                </p>}
                {stale && <p className="court-sheet-error">Your contribution has changed. Close this window and try again.</p>}
                <div className="court-sheet-actions single">
                  <button type="submit" className="primary-button"
                    disabled={sheetBusy || stale || sheet.courts === sheet.originalCourts}>
                    <Check size={18}/> {sheetBusy ? 'Saving…' : 'Save changes'}
                  </button>
                </div>
              </form>
            );
          })()}

          {sheet.type === 'edit-event' && (
            <form className="court-sheet-form" onSubmit={e => {
              e.preventDefault();
              handleSheetAction(() => saveEventDetails(sheet));
            }}>
              <p className="court-sheet-copy">You can change these details while no other players or organisers have committed. Update your actual court booking in the Places Leisure app first.</p>
              <label>Date
                <input type="date" min={ukDateKey()} value={sheet.draft.event_date} required disabled={sheetBusy}
                  onChange={e => setSheet(old => ({ ...old, draft: { ...old.draft, event_date: e.target.value } }))}/>
              </label>
              <div className="form-row">
                <label>From
                  <input type="time" value={sheet.draft.start_time} required disabled={sheetBusy}
                    onChange={e => setSheet(old => ({ ...old, draft: { ...old.draft, start_time: e.target.value } }))}/>
                </label>
                <label>Until
                  <input type="time" value={sheet.draft.end_time} required disabled={sheetBusy}
                    onChange={e => setSheet(old => ({ ...old, draft: { ...old.draft, end_time: e.target.value } }))}/>
                </label>
              </div>
              <label>Location
                <select value={sheet.draft.location} disabled={sheetBusy}
                  onChange={e => setSheet(old => ({ ...old, draft: { ...old.draft, location: e.target.value } }))}>
                  {Object.keys(LOCATIONS).map(name => <option key={name} value={name}>{name}</option>)}
                </select>
              </label>
              {editLockReason && <p className="court-sheet-error">{editLockReason}</p>}
              <div className="court-sheet-actions single">
                <button type="submit" className="primary-button"
                  disabled={sheetBusy || !!editLockReason || sameEventSchedule(sheet.event, sheet.draft)}>
                  <Check size={18}/> {sheetBusy ? 'Saving…' : 'Save changes'}
                </button>
              </div>
            </form>
          )}

          {(sheet.type === 'court-increase-result' || sheet.type === 'event-edit-result') && (
            <>
              <p className="court-sheet-copy">
                {sheet.type === 'event-edit-result'
                  ? 'The session details have been updated. Please let the group know and update any existing calendar entries. The event link and organiser key remain the same.'
                  : `The session now has ${sheet.result.remaining_courts} ${pluralWord(sheet.result.remaining_courts, 'court')} and capacity for ${sheet.result.new_capacity} players at any one time. All existing bookings have been kept.`}
              </p>
              {sheet.type === 'event-edit-result' && (
                <div className="court-sheet-event">
                  <p>{fmtDate(sheet.event.event_date)}</p>
                  <p>{sheet.event.start_time.slice(0, 5)} – {sheet.event.end_time.slice(0, 5)} · {sheet.event.location}</p>
                </div>
              )}
              <div className="court-sheet-actions single">
                <button type="button" className="primary-button" disabled={sheetBusy}
                  onClick={() => shareManagementUpdate(sheet)}>
                  <Share2 size={18}/> Let the group know
                </button>
              </div>
              {sheet.manualMessage && (
                <textarea className="court-sheet-share" value={sheet.manualMessage}
                  readOnly rows={6} onFocus={e => e.target.select()}/>
              )}
            </>
          )}

          {sheet.type === 'organiser' && (
            <form className="court-sheet-form" onSubmit={e => {
              e.preventDefault();
              handleSheetAction(() => claimOrganiser(sheet.event));
            }}>
              <p className="court-sheet-copy">
                Enter the five-character organiser key, or the original longer key you received when you created this event.
                Only a verified organiser can remove other players or cancel their contributed courts.
              </p>
              <label>
                Organiser key
                <input type="text" value={keyInput}
                  onChange={e => { setKeyInput(e.target.value); setSheetError(''); }}
                  autoCapitalize="none" autoCorrect="off" spellCheck={false}
                  autoComplete="off" placeholder="Enter organiser key"
                  disabled={sheetBusy} required/>
              </label>
              <div className="court-sheet-actions single">
                <button type="submit" className="primary-button"
                  disabled={sheetBusy || !keyInput.trim()}>
                  <ShieldCheck size={18}/>{sheetBusy ? 'Verifying…' : 'Unlock organiser controls'}
                </button>
              </div>
            </form>
          )}

          {sheet.type === 'calendar' && (() => {
            const details = calendarDetails(sheet.event, sheet.slot);
            const platform = calendarPlatform();
            const choices = calendarChoices(platform);
            function chooseCalendar(kind) {
              setSheetError('');
              try {
                if (kind === 'ics') {
                  downloadCalendar(details);
                  closeSheet();
                  toast('Calendar invitation downloaded. Open it to save the event.');
                } else {
                  const url = kind === 'outlook'
                    ? outlookCalendarUrl(details) : googleCalendarUrl(details);
                  window.open(url, '_blank', 'noopener,noreferrer');
                }
              } catch (error) {
                setSheetError(error.message || 'Could not open your calendar.');
              }
            }
            return (
              <>
                <p className="court-sheet-copy">
                  {sheet.justBooked
                    ? 'Your place is confirmed. Add this session to your calendar so you don’t forget.'
                    : 'Save this session to your preferred calendar.'}
                </p>
                {!sheet.justBooked && duration(sheet.event) >= 120 && (
                  <label>
                    Playing time
                    <select value={sheet.slot} onChange={e =>
                      setSheet(old => ({ ...old, slot: e.target.value }))}>
                      <option value="full">Full session</option>
                      <option value="first">First half only</option>
                      <option value="second">Second half only</option>
                    </select>
                  </label>
                )}
                <div className="court-sheet-event">
                  <span><CalendarDays size={18}/>{fmtDate(details.date)}</span>
                  <span><Clock3 size={18}/>{details.startTime} – {details.endTime}</span>
                  <span><MapPin size={18}/>{details.location}</span>
                </div>
                <div className="court-sheet-actions single">
                  <button type="button" className="primary-button"
                    onClick={() => chooseCalendar(choices[0].kind)}>
                    <CalendarPlus size={18} style={{ flexShrink: 0 }}/>
                    {choices[0].label}
                  </button>

                  {choices.slice(1).map(choice => (
                    <button type="button" key={choice.kind}
                      className="text-button"
                      style={{
                        width: '100%',
                        justifyContent: 'center',
                        textDecoration: 'underline',
                        minHeight: 44,
                        padding: '4px 0',
                        border: 0,
                        background: 'transparent',
                        color: '#42664e'
                      }}
                      onClick={() => chooseCalendar(choice.kind)}>
                      {choice.label}
                    </button>
                  ))}
                </div>
                {platform === 'ios' && (
                  <p className="court-sheet-copy" style={{ fontSize: '16px' }}>
                    Apple Calendar uses a calendar invitation. If it downloads instead
                    of opening, open the file to save it, or try opening this page in Safari.
                  </p>
                )}
              </>
            );
          })()}

          {sheet.type === 'share' && (
            <>
              <p className="court-sheet-copy">Copy the invitation below to share it in your group chat.</p>
              <textarea className="court-sheet-share" value={sheet.message}
                readOnly rows={5} onFocus={e => e.target.select()}/>
              <div className="court-sheet-actions single">
                <button type="button" className="primary-button" onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(sheet.message);
                    closeSheet();
                    toast('Invitation copied.');
                  } catch {
                    setSheetError('Select the invitation text and copy it manually.');
                  }
                }}><Copy size={16}/> Copy invitation</button>
              </div>
            </>
          )}
          {sheetError && <p className="court-sheet-error" role="alert">{sheetError}</p>}
        </BottomSheet>
      )}

      {notice && (
        <div className="toast">
          <Check size={16}/>{notice}
        </div>
      )}
    </div>
  );
}

function addHour(t) {
  const [h, m] = t.split(':').map(Number);

  return `${String((h + 1) % 24).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

createRoot(document.getElementById('root')).render(
  <>
    <App />
    <Analytics />
  </>
);
