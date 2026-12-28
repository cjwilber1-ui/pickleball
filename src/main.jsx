import React, { useEffect, useMemo, useState } from 'react';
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
  Alfreton: 6,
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
    event_date: futureDate(4),
    start_time: '18:00',
    end_time: '20:00',
    location: 'Ripley',
