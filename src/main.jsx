import React, {
  useEffect,
  useMemo,
  useState,
  useRef,
  useLayoutEffect
} from 'react';
import { createRoot } from 'react-dom/client';
import { createClient } from '@supabase/supabase-js';
import {
  CalendarDays, Clock3, MapPin, Plus, Users, ArrowLeft,
  Share2, X, Check, Copy, ShieldCheck, LogOut, CalendarX
} from 'lucide-react';
import './style.css';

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

const fmtDate = d =>
  new Date(d + 'T12:00:00').toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long'
  });

const fmtShort = d =>
  new Date(d + 'T12:00:00').toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short'
  });

const mins = t => {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};

const duration = e => mins(e.end_time) - mins(e.start_time);

const counts = e => {
  const first = e.bookings.filter(
    b => b.slot === 'full' || b.slot === 'first'
  ).length;

  const second = e.bookings.filter(
    b => b.slot === 'full' || b.slot === 'second'
  ).length;

  const cap = e.courts * 5;

  return {
    first,
    second,
    cap,
    available: Math.min(cap - first, cap - second)
  };
};

const tokenKey = id => `court-booking-token-${id}`;
const organiserKey = id => `court-organiser-${id}`;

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

function App() {
  const [events, setEvents] = useState(supabase ? [] : demo);
  const [selected, setSelected] = useState(eventReferenceFromUrl);
  const [modal, setModal] = useState(false);
  const [createdEvent, setCreatedEvent] = useState(null);
  const [loading, setLoading] = useState(!!supabase);
  const [creating, setCreating] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [notice, setNotice] = useState('');

  const [filter] = useState('upcoming');

  const [form, setForm] = useState({
    event_date: futureDate(3),
    start_time: '18:00',
    end_time: '20:00',
    location: 'Alfreton',
    courts: '2',
    creator_name: ''
  });

  const [join, setJoin] = useState({
    name: '',
    slot: 'full'
  });

  const [organiserToken, setOrganiserToken] = useState('');
  const [organiserMode, setOrganiserMode] = useState(false);
  const [audit, setAudit] = useState([]);

  // Keep the overview underneath directly opened event links. Do not add
  // another overview entry when refreshing an event that is already in history.
  useEffect(() => {
    const reference = eventReferenceFromUrl();

    if (reference && window.history.state?.courtClubView !== 'event') {
      const originalUrl = window.location.pathname + window.location.search + window.location.hash;
      window.history.replaceState({ courtClubView: 'overview' }, '', '/');
      window.history.pushState({ courtClubView: 'event' }, '', originalUrl);
    } else if (!reference) {
      window.history.replaceState({ courtClubView: 'overview' }, '', '/');
    }

    function handlePopState() {
      setSelected(eventReferenceFromUrl());
      setOrganiserToken('');
      setOrganiserMode(false);
      setModal(false);
    }

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const active = events.find(e => eventMatchesReference(e, selected));

  const overviewScrollPosition = useRef(0);

// Let the app manage browser scroll restoration.
useLayoutEffect(() => {
  const previous = window.history.scrollRestoration;

  window.history.scrollRestoration = 'manual';

  return () => {
    window.history.scrollRestoration = previous;
  };
}, []);

// Scroll to the top of an event, or restore the overview position.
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
      window.history.replaceState({ courtClubView: 'event' }, '', path);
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
    !!active && firstHalfFull && secondHalfFull;

  useEffect(() => {
    if (!active || !activeCapacity) return;

    setJoin(old => {
      if (old.slot === 'full' && (firstHalfFull || secondHalfFull)) {
        if (!firstHalfFull && supportsHalfSessions) {
          return { ...old, slot: 'first' };
        }

        if (!secondHalfFull && supportsHalfSessions) {
          return { ...old, slot: 'second' };
        }
      }

      if (old.slot === 'first' && firstHalfFull && supportsHalfSessions) {
        return { ...old, slot: 'second' };
      }

      if (old.slot === 'second' && secondHalfFull && supportsHalfSessions) {
        return { ...old, slot: 'first' };
      }

      return old;
    });
  }, [
    active?.id,
    activeCapacity?.first,
    activeCapacity?.second,
    activeCapacity?.cap,
    firstHalfFull,
    secondHalfFull,
    supportsHalfSessions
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
      .gte('event_date', new Date().toISOString().slice(0, 10))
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

    setEvents(
      (eventRows || []).map(e => ({
        ...e,
        bookings: (bookingRows || []).filter(
          b => b.event_id === e.id
        )
      }))
    );

    setLoading(false);

  }

  useEffect(() => {
    if (!active) {
      setOrganiserMode(false);
      setOrganiserToken('');
      return;
    }

    const savedToken = localStorage.getItem(organiserKey(active.id));

    if (!savedToken) {
      setOrganiserMode(false);
      setOrganiserToken('');
      return;
    }

    let disposed = false;
    async function verifySavedToken() {
      if (supabase) {
        const { data, error } = await supabase.rpc('verify_organiser', {
          p_event_id: active.id,
          p_token: savedToken
        });

        if (disposed) return;
        if (error || !data) {
          localStorage.removeItem(organiserKey(active.id));
          setOrganiserMode(false);
          setOrganiserToken('');
          return;
        }
      } else {
        const tokens = active.organiser_tokens || [];

        if (!tokens.includes(savedToken)) {
          setOrganiserMode(false);
          setOrganiserToken('');
          return;
        }
      }

      setOrganiserToken(savedToken);
      setOrganiserMode(true);
    }

    verifySavedToken();
    return () => { disposed = true; };
  }, [active?.id]);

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
      events.filter(
        e => filter === 'upcoming' || e.event_date === futureDate(0)
      ),
    [events, filter]
  );

  function toast(s) {
    setNotice(s);
    setTimeout(() => setNotice(''), 3500);
  }

  async function copyOrganiserToken() {
    if (!createdEvent?.token) return;

    try {
      await navigator.clipboard.writeText(createdEvent.token);
      toast('Organiser token copied.');
    } catch {
      toast('Please select and copy the token manually.');
    }
  }

  function continueToCreatedEvent() {
    if (!createdEvent) return;
    const eventId = createdEvent.eventId;
    setCreatedEvent(null);
    openEvent(eventId);
  }

function openEvent(eventId) {
  // Remember where the user was on the event list.
  if (!active) {
    overviewScrollPosition.current = window.scrollY;
  }

  const event = events.find(e => e.id === eventId);
  const path = eventPath(event || { id: eventId });

  setSelected(eventId);

  window.history.pushState(
    { courtClubView: 'event' },
    '',
    path
  );
}

  function backToOverview() {
    if (window.history.state?.courtClubView === 'event') {
      window.history.back();
      return;
    }

    setSelected(null);
    setOrganiserToken('');
    setOrganiserMode(false);
    window.history.replaceState({ courtClubView: 'overview' }, '', '/');
  }

  async function share(e) {
    const link = new URL(eventPath(e), window.location.origin).href;
    const date = new Date(e.event_date + 'T12:00:00');
    const day = date.getDate();
    const suffix = day >= 11 && day <= 13
      ? 'th'
      : ({ 1: 'st', 2: 'nd', 3: 'rd' }[day % 10] || 'th');
    const weekday = date.toLocaleDateString('en-GB', { weekday: 'long' });
    const month = date.toLocaleDateString('en-GB', { month: 'long' });
    const shareDate = `${weekday} ${day}${suffix} ${month}`;
    const courtLabel = Number(e.courts) === 1 ? 'court' : 'courts';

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
      window.prompt('Copy this invitation to share:', clipboardMessage);
    }
  }

  function changeLocation(value) {
    const maxCourts = LOCATIONS[value];

    setForm(old => ({
      ...old,
      location: value,
      courts: String(
        Math.min(Number(old.courts) || 1, maxCourts)
      )
    }));
  }

  async function createEvent(ev) {
    ev.preventDefault();

    if (creating) return;

    if (mins(form.end_time) <= mins(form.start_time)) {
      toast('End time must be after start time.');
      return;
    }

    if (!form.location || !LOCATIONS[form.location]) {
      toast('Please select a valid location.');
      return;
    }

    if (!form.creator_name.trim()) {
      toast('Please enter your name.');
      return;
    }

    const maxCourts = LOCATIONS[form.location];
    const requestedCourts = Number(form.courts);

    if (
      requestedCourts < 1 ||
      requestedCourts > maxCourts
    ) {
      toast(`You can select between 1 and ${maxCourts} courts at ${form.location}.`);
      return;
    }

    const payload = {
      event_date: form.event_date,
      start_time: form.start_time,
      end_time: form.end_time,
      location: form.location,
      courts: requestedCourts,
      creator_name: form.creator_name.trim()
    };

    setCreating(true);

    let merged = false;
    let eventId;
    let newOrganiserToken;

    try {
      if (supabase) {
        const { data, error } = await supabase.rpc(
          'create_event',
          payload
        );

        if (error) {
          toast(error.message);
          return;
        }

        eventId = data.event_id;
        newOrganiserToken = data.organiser_token;
        merged = !!data.merged;

        if (!eventId || !newOrganiserToken) {
          toast('The event was created, but the organiser token was not returned. Please contact the app administrator.');
          return;
        }

        localStorage.setItem(
          organiserKey(eventId),
          newOrganiserToken
        );

        setOrganiserToken(newOrganiserToken);
        setOrganiserMode(true);

        await loadEvents();

      } else {
        const existing = events.find(e =>
          e.event_date === payload.event_date &&
          e.start_time.slice(0, 5) === payload.start_time &&
          e.end_time.slice(0, 5) === payload.end_time &&
          e.location.toLowerCase() === payload.location.toLowerCase()
        );

        newOrganiserToken = crypto.randomUUID();

        if (existing) {
          if (existing.courts + requestedCourts > maxCourts) {
            toast(
              `This session already has ${existing.courts} courts. You can only add ${maxCourts - existing.courts} more.`
            );
            return;
          }

          eventId = existing.id;
          merged = true;

          setEvents(old =>
            old.map(e =>
              e.id === existing.id
                ? {
                    ...e,
                    courts: e.courts + requestedCourts,
                    organiser_tokens: [
                      ...(e.organiser_tokens || []),
                      newOrganiserToken
                    ]
                  }
                : e
            )
          );

        } else {
          eventId = crypto.randomUUID();

          const newEvent = {
            id: eventId,
            public_code: demoEventCode(events),
            ...payload,
            organiser_tokens: [newOrganiserToken],
            bookings: []
          };

          setEvents(old => [...old, newEvent]);
        }

        localStorage.setItem(
          organiserKey(eventId),
          newOrganiserToken
        );

        setOrganiserToken(newOrganiserToken);
        setOrganiserMode(true);
      }

      setModal(false);

      setForm(old => ({
        ...old,
        location: 'Alfreton',
        courts: '2',
        creator_name: ''
      }));

      setCreatedEvent({
        eventId,
        token: newOrganiserToken,
        merged,
        courts: requestedCourts,
        location: payload.location,
        date: payload.event_date,
        startTime: payload.start_time,
        endTime: payload.end_time
      });

    } finally {
      setCreating(false);
    }
  }

  async function addBooking(ev) {
    ev.preventDefault();

    if (!active || !join.name.trim()) return;

    if (eventIsFull) {
      toast('Sorry, this event is full.');
      return;
    }

    if (join.slot !== 'full' && duration(active) < 120) {
      toast('Half-session bookings need an event of at least 2 hours.');
      return;
    }

    const c = counts(active);
    const slot = join.slot;

    if (
      (slot === 'full' && (c.first >= c.cap || c.second >= c.cap)) ||
      (slot === 'first' && c.first >= c.cap) ||
      (slot === 'second' && c.second >= c.cap)
    ) {
      toast('Sorry, there are no spaces left for that time.');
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

    const token = crypto.randomUUID();

    if (supabase) {
      const { data, error } = await supabase.rpc('book_event', {
        p_event_id: active.id,
        p_player_name: join.name.trim(),
        p_slot: slot,
        p_cancel_token: token
      });

      if (error) {
        toast(error.message);
        return;
      }

      const bookingId = data.booking_id;
      localStorage.setItem(tokenKey(bookingId), token);

    } else {
      const b = {
        id: crypto.randomUUID(),
        player_name: join.name.trim(),
        slot,
        cancel_token: token
      };

      setEvents(old =>
        old.map(e =>
          e.id === active.id
            ? { ...e, bookings: [...e.bookings, b] }
            : e
        )
      );

      localStorage.setItem(tokenKey(b.id), token);
    }

    setJoin({ name: '', slot: 'full' });

    toast('You’re on the list!');

    if (supabase) loadEvents();
  }

  async function removeBooking(b) {
    const confirmed = window.confirm(
      `Are you sure you want to remove ${b.player_name} from this session?`
    );

    if (!confirmed) return;

    if (supabase) {
      const { error } = await supabase.rpc('remove_booking', {
        p_booking_id: b.id,
        p_cancel_token: null,
        p_organiser_token: null,
        p_reason: 'Public removal'
      });

      if (error) {
        toast(error.message);
        return;
      }
    } else {
      setEvents(old =>
        old.map(e =>
          e.id === active.id
            ? {
                ...e,
                bookings: e.bookings.filter(x => x.id !== b.id)
              }
            : e
        )
      );

      setAudit(old => [
        {
          person: b.player_name,
          by: 'Public',
          reason: 'Public removal',
          at: new Date().toLocaleString()
        },
        ...old
      ]);
    }

    localStorage.removeItem(tokenKey(b.id));

    toast(`${b.player_name} removed.`);

    if (supabase) await loadEvents();
  }

  async function cancelEvent() {
    if (!active || !organiserMode || cancelling) return;

    const confirmed = window.confirm(
      `Cancel the entire ${active.location} session on ${fmtDate(active.event_date)}?\n\n` +
      `This will remove the event from the public sessions list and prevent any more bookings.\n\n` +
      `Existing player bookings and the event history will be retained in the database.\n\n` +
      `This action cannot be undone.`
    );

    if (!confirmed) return;

    const eventId = active.id;

    const savedOrganiser =
      localStorage.getItem(organiserKey(eventId)) ||
      organiserToken;

    if (!savedOrganiser) {
      toast('Your organiser token could not be found. Please verify your organiser access again.');
      return;
    }

    setCancelling(true);

    try {
      if (supabase) {
        const { data, error } = await supabase.rpc('cancel_event', {
          p_event_id: eventId,
          p_organiser_token: savedOrganiser
        });

        if (error) {
          toast(error.message);
          return;
        }

        if (!data) {
          toast('This event may already have been cancelled.');
          await loadEvents();
          return;
        }
      }

      setEvents(old => old.filter(e => e.id !== eventId));

      localStorage.removeItem(organiserKey(eventId));

      setOrganiserToken('');
      setOrganiserMode(false);
      setSelected(null);

      if (eventMatchesReference(active, eventReferenceFromUrl())) {
        backToOverview();
      }

      toast('Event cancelled. Its booking history has been retained.');

      if (supabase) {
        await loadEvents();
      }

    } catch (error) {
      toast(error.message || 'Could not cancel this event.');
    } finally {
      setCancelling(false);
    }
  }

  async function claimOrganiser() {
    const t = prompt('Paste your private organiser token');

    if (!t) return;

    if (supabase) {
      const { data, error } = await supabase.rpc('verify_organiser', {
        p_event_id: active.id,
        p_token: t.trim()
      });

      if (error || !data) {
        toast('That organiser token is not valid.');
        return;
      }

    } else {
      const tokens = active.organiser_tokens || [];

      if (!tokens.includes(t.trim())) {
        toast('That organiser token is not valid.');
        return;
      }
    }

    setOrganiserToken(t.trim());
    setOrganiserMode(true);

    localStorage.setItem(
      organiserKey(active.id),
      t.trim()
    );

    toast('Organiser controls enabled.');
  }

  function exitOrganiserMode() {
    if (active) {
      localStorage.removeItem(organiserKey(active.id));
    }

    setOrganiserToken('');
    setOrganiserMode(false);

    toast('Organiser mode disabled.');
  }

  return (
    <div className="app-shell">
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
                {active.courts} courts · {activeCapacity.cap} capacity
              </span>
            </div>

            <div className="capacity-grid">
              <div className={`capacity-card ${firstHalfFull ? 'capacity-full' : ''}`}>
                <span>First half</span>
                <strong>
                  {Math.max(0, activeCapacity.cap - activeCapacity.first)}
                  <small>
                    {firstHalfFull ? ' fully booked' : ' spaces left'}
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
                    {secondHalfFull ? ' fully booked' : ' spaces left'}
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

            <section className="panel join-panel">
              {eventIsFull ? (
                <div className="event-full-message">
                  <div className="event-full-icon">
                    <Users size={23}/>
                  </div>
                  <div>
                    <h2>Sorry, this event is full.</h2>
                    <p>
                      All available spaces have been booked. Keep an eye out
                      for other upcoming sessions.
                    </p>
                  </div>
                </div>
              ) : (
                <>
                  <h2>Book your spot</h2>

                  <form onSubmit={addBooking}>
                    <label>
                      Your name
                      <input
                        value={join.name}
                        onChange={e =>
                          setJoin({ ...join, name: e.target.value })
                        }
                        maxLength="50"
                        placeholder="Enter your name"
                        required
                      />
                    </label>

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

                      {supportsHalfSessions && (
                        <>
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
                        </>
                      )}
                    </div>

                    <button className="primary-button" type="submit">
                      <Plus size={18}/> Add me to the list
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

              {organiserMode && (
                <div className="organiser-active-panel">
                  <div className="organiser-active-copy">
                    <ShieldCheck size={20}/>
                    <div>
                      <strong>Organiser mode enabled</strong>
                      <span>You have permission to cancel this entire event.</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    className="organiser-exit-button"
                    onClick={exitOrganiserMode}
                  >
                    <LogOut size={15}/>
                    Exit
                  </button>

                  <div className="organiser-cancel-section">
                    <div className="organiser-cancel-copy">
                      <strong>Cancel entire event</strong>
                      <span>
                        Remove this session from the public list and prevent further bookings.
                        Existing bookings and history will be retained.
                      </span>
                    </div>

                    <button
                      type="button"
                      className="cancel-event-button"
                      onClick={cancelEvent}
                      disabled={cancelling}
                    >
                      <CalendarX size={16}/>
                      {cancelling ? 'Cancelling event…' : 'Cancel event'}
                    </button>
                  </div>
                </div>
              )}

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
                        <span>
                          {b.slot === 'full'
                            ? 'Entire session'
                            : b.slot === 'first'
                              ? 'First half'
                              : 'Second half'}
                        </span>
                      </div>

                      <button
                        type="button"
                        className="remove-button organiser-remove-button"
                        onClick={() => removeBooking(b)}
                        title="Remove this player"
                        aria-label={`Remove ${b.player_name}`}
                      >
                        <X size={15}/>
                        <span>Remove</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <div className="share-footer">
              <button
                className="secondary-button"
                onClick={() => share(active)}
              >
                <Share2 size={16}/> Share event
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
                  onClick={claimOrganiser}
                >
                  Enter organiser key
                </button>
              </div>
            )}

          </section>
        ) : (
          <section className="events-section">
            <div className="section-head">
              <div>
                <h2>Available sessions</h2>
              </div>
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
  {Object.entries(
    visible.reduce((groups, event) => {
      if (!groups[event.event_date]) {
        groups[event.event_date] = [];
      }

      groups[event.event_date].push(event);

      return groups;
    }, {})
  )
    .sort(([dateA], [dateB]) => dateA.localeCompare(dateB))
    .map(([date, dayEvents]) => (
      <section className="event-date-group" key={date}>

        <h3 className="event-date-heading">
          <CalendarDays size={20}/>
          {fmtDate(date)}
        </h3>

        <div className="event-grid">
          {[...dayEvents]
            .sort((a, b) =>
              a.start_time.localeCompare(b.start_time)
            )
            .map(e => {
              const c = counts(e);
              const firstFull = c.first >= c.cap;
              const secondFull = c.second >= c.cap;
              const isFull = firstFull && secondFull;

              return (
                <article
                  className={`event-card ${isFull ? 'event-card-full' : ''}`}
                  key={e.id}
                  onClick={() => openEvent(e.id)}
                >
                  <h3>
                    {e.start_time.slice(0, 5)} – {e.end_time.slice(0, 5)}
                  </h3>

                  <div className="card-location">
                    <MapPin size={15}/>
                    {e.location}
                  </div>

                  <div className="card-bottom">
                    <span>
                      <Users size={15}/>
                      {e.courts} courts
                    </span>

                    <strong className={isFull ? 'full' : ''}>
                      {isFull
                        ? 'Full'
                        : firstFull || secondFull
                          ? 'Half session available'
                          : `${c.available} spaces available`}
                    </strong>
                  </div>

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
            onClick={() => setModal(true)}
          >
            <Plus size={20}/>
            Create a new event
          </button>
        </div>
      )}

      {modal && (
        <div
          className="modal-backdrop"
          onMouseDown={e => {
            if (e.target === e.currentTarget && !creating) setModal(false);
          }}
        >
          <div className="modal">
            <div className="modal-head">
              <div>
                <h2>Create an event</h2>
              </div>

              <button
                className="icon-button"
                onClick={() => !creating && setModal(false)}
                disabled={creating}
              >
                <X/>
              </button>
            </div>


            <form onSubmit={createEvent}>
            <div
    className="capacity-note book-courts"
  >
    <div>
    <CalendarDays
      size={20}
      style={{ flexShrink: 0 }}
    />

      <h2>Book your courts first</h2>

    </div>

      <p>
        This does not book courts. Please book your courts through the Places Leisure app before creating an event here. This website is only for letting the wider group know what has been booked and when.
      </p>
    </div>
              <label>
                Your name
                <input
                  value={form.creator_name}
                  onChange={e =>
                    setForm({ ...form, creator_name: e.target.value })
                  }
                  placeholder="Who is organising?"
                  required
                />
              </label>

              <label>
                Date
                <input
                  type="date"
                  min={futureDate(0)}
                  value={form.event_date}
                  onChange={e =>
                    setForm({ ...form, event_date: e.target.value })
                  }
                  required
                />
              </label>

              <div className="form-row">
                <label>
                  From
                  <input
                    type="time"
                    value={form.start_time}
                    onChange={e =>
                      setForm({ ...form, start_time: e.target.value })
                    }
                    required
                  />
                </label>

                <label>
                  Until
                  <input
                    type="time"
                    value={form.end_time}
                    onChange={e =>
                      setForm({ ...form, end_time: e.target.value })
                    }
                    required
                  />
                </label>
              </div>

              <label>
                Location
                <select
                  value={form.location}
                  onChange={e => changeLocation(e.target.value)}
                  required
                >
                  <option value="">Choose a location</option>
                  {Object.entries(LOCATIONS).map(([name]) => (
                    <option value={name} key={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>

              <label>Number of courts</label>

              <div className="court-options">
                {Array.from(
                  { length: LOCATIONS[form.location] || 0 },
                  (_, i) => i + 1
                ).map(n => (
                  <button
                    type="button"
                    key={n}
                    className={
                      Number(form.courts) === n
                        ? 'court-option active'
                        : 'court-option'
                    }
                    onClick={() =>
                      setForm({ ...form, courts: String(n) })
                    }
                  >
                    {n}
                  </button>
                ))}
              </div>

              <div className="capacity-note">
                <Users size={16}/>
                <span>
                  Up to <strong>{Number(form.courts) * 5} players</strong> at any one time
                </span>
              </div>

              <button
                className="primary-button submit-button"
                type="submit"
                disabled={creating}
              >
                {creating ? 'Creating event…' : 'Create event'}
                {!creating && <ArrowLeft className="arrow-flip" size={17}/>}
              </button>
            </form>
          </div>
        </div>
      )}

      {createdEvent && (
        <div className="modal-backdrop organiser-token-backdrop">
          <div className="modal organiser-token-modal">
            <div className="modal-head">
              <div>
                <div className="eyebrow">
                  {createdEvent.merged ? 'SESSION UPDATED' : 'SUCCESS'}
                </div>
                <h2>
                  {createdEvent.merged
                    ? 'Courts added successfully'
                    : 'Event created successfully'}
                </h2>
              </div>

              <div className="success-icon">
                <ShieldCheck size={26}/>
              </div>
            </div>

            <p>
              {createdEvent.merged
                ? `Your ${createdEvent.courts} additional court${createdEvent.courts === 1 ? '' : 's'} have been added to the existing ${createdEvent.location} session.`
                : `Your ${createdEvent.location} session is ready to go.`}
            </p>

            <div className="token-heading">
              <strong>Your private organiser token</strong>
              <span>Keep this safe — you'll need it to manage the event.</span>
            </div>

            <div className="organiser-token-value">
              <code>{createdEvent.token}</code>
              <button
                type="button"
                className="icon-button"
                onClick={copyOrganiserToken}
                title="Copy organiser token"
              >
                <Copy size={18}/>
              </button>
            </div>

            <div className="token-warning">
              <ShieldCheck size={18}/>
              <span>
                Anyone with this token can cancel the entire event.
                It is stored as a secure hash in the database, so it cannot be
                retrieved if you lose it.
              </span>
            </div>

            <button
              className="primary-button submit-button"
              onClick={continueToCreatedEvent}
            >
              Continue to event
              <ArrowLeft className="arrow-flip" size={17}/>
            </button>

            <p className="token-reminder">
              We recommend copying this token and saving it somewhere safe
              before continuing.
            </p>
          </div>
        </div>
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

createRoot(document.getElementById('root')).render(<App/>);
