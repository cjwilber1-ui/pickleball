const DEVICE_KEY = 'pickleball-push-device-v1';
const PREF_KEY = 'pickleball-push-prefs-v1';
const ENABLED_KEY = 'pickleball-push-enabled-v1';
const publicKey = import.meta.env.VITE_VAPID_PUBLIC_KEY?.trim();

export const DEFAULT_PREFS = {new_events:true, vacancy:true, courts:true, reminders:true, changes:true};

function localJson(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch { return fallback; }
}

export function getPushPreferences() { return {...DEFAULT_PREFS, ...localJson(PREF_KEY,{})}; }

export function pushSupport() {
  const ios = /iPad|iPhone|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const supported = window.isSecureContext && 'serviceWorker' in navigator &&
    'PushManager' in window && 'Notification' in window;
  return { ios, standalone, supported, configured: !!publicKey,
    permission: 'Notification' in window ? Notification.permission : 'unsupported' };
}

export function registerWorker() {
  if (!window.isSecureContext || !('serviceWorker' in navigator)) return Promise.resolve(null);
  return navigator.serviceWorker.register('/sw.js', {scope:'/'});
}

// Install metadata is injected once, preserving the existing index.html.
export function installMetadata() {
  const append = (tag, attrs, selector) => {
    let el = document.head.querySelector(selector);
    if (!el) { el = document.createElement(tag); document.head.appendChild(el); }
    Object.entries(attrs).forEach(([k,v]) => el.setAttribute(k,v));
  };
  append('link',{rel:'manifest',href:'/manifest.webmanifest'},'link[rel="manifest"]');
  append('link',{rel:'apple-touch-icon',href:'/icons/apple-touch-icon.png'},'link[rel="apple-touch-icon"]');
  append('link',{rel:'icon',href:'/icons/icon-192.png',type:'image/png'},'link[rel="icon"]');
  append('meta',{name:'theme-color',content:'#f7f8f6'},'meta[name="theme-color"]');
  append('meta',{name:'apple-mobile-web-app-capable',content:'yes'},'meta[name="apple-mobile-web-app-capable"]');
}

function device(create = false) {
  let d = localJson(DEVICE_KEY,null);
  if (!d && create) {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    d = { id:crypto.randomUUID(), secret:Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('') };
    localStorage.setItem(DEVICE_KEY,JSON.stringify(d));
  }
  return d;
}

function args(d) { return { p_device_id:d.id, p_secret:d.secret }; }
async function rpc(db,name,params) {
  if (!db) throw new Error('Shared events are not configured.');
  const {data,error} = await db.rpc(name,params);
  if (error) throw new Error(error.message);
  if (data === false) throw new Error('This notification subscription is not valid. Please enable notifications again.');
  return data;
}
function applicationKey() {
  const input = publicKey.replace(/-/g,'+').replace(/_/g,'/');
  return Uint8Array.from(atob(input.padEnd(Math.ceil(input.length/4)*4,'=')),c=>c.charCodeAt(0));
}

// The local flag is a cache for older booking-sync callers, not proof of delivery.
let statusRevision = 0;

export async function getPushState(db) {
  const revision = statusRevision;
  const info = pushSupport();
  const d = device();
  const disabled = {enabled:false, prefs:getPushPreferences(), watches:[]};
  if (!db || !info.configured || !info.supported || (info.ios && !info.standalone) ||
      info.permission !== 'granted' || !d) return disabled;
  const reg = await navigator.serviceWorker.getRegistration('/');
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return disabled;
  const state = await rpc(db,'pickleball_push_status',{
    ...args(d),p_subscription:sub.toJSON()
  });
  if (revision !== statusRevision) return null;
  if (!state?.enabled) {
    localStorage.removeItem(ENABLED_KEY);
    lastSync = '';
    return disabled;
  }
  const prefs = {...DEFAULT_PREFS,...state.prefs};
  // Avoid triggering storage events when nothing actually changed.
  const encoded = JSON.stringify(prefs);
  if (localStorage.getItem(PREF_KEY) !== encoded) localStorage.setItem(PREF_KEY,encoded);
  if (localStorage.getItem(ENABLED_KEY) !== 'yes') localStorage.setItem(ENABLED_KEY,'yes');
  return {enabled:true,prefs,watches:state.watches || []};
}

export async function pushEnabled() {
  if (!device() || !pushSupport().supported || Notification.permission !== 'granted' ||
      localStorage.getItem(ENABLED_KEY) !== 'yes') return false;
  try {
    const reg = await navigator.serviceWorker.getRegistration('/');
    return !!(await reg?.pushManager.getSubscription());
  } catch { return false; }
}

export async function enablePush(db, prefs, events) {
  const info = pushSupport();
  if (info.ios && !info.standalone) throw new Error('Add Pickleball to your Home Screen first, then open it using its icon.');
  if (!info.supported || !info.configured || !db) throw new Error('Notifications are not available on this device yet.');
  statusRevision++;
  // Must be invoked directly by the user's button press.
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Notifications were not allowed. You can change this in your device settings.');
  await registerWorker();
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({userVisibleOnly:true, applicationServerKey:applicationKey()});
  const d = device(true);
  // Reuse the same device and endpoint. The existing unique endpoint constraint
  // prevents a second record from being created for the same subscription.
  try {
    await rpc(db,'pickleball_push_register',{...args(d),p_subscription:sub.toJSON(),p_prefs:prefs});
  } catch (error) {
    if (error.message.includes('duplicate key')) {
      throw new Error('This browser subscription is already registered under a different local identity. Open the original browser or app to manage it.');
    }
    throw error;
  }
  localStorage.setItem(PREF_KEY,JSON.stringify(prefs));
  localStorage.setItem(ENABLED_KEY,'yes');
  // Registration succeeded; booking association failure must not misreport that.
  try { await syncPushBookings(db,events); } catch (err) { console.warn('Booking notification sync will retry.'); }
}

export async function disablePush(db) {
  statusRevision++;
  const d = device();
  // Server first; a transient failure should not claim success.
  if (d) await rpc(db,'pickleball_push_disable',args(d));
  localStorage.removeItem(ENABLED_KEY);
  lastSync = '';
  const reg = await navigator.serviceWorker.getRegistration('/');
  const sub = await reg?.pushManager.getSubscription();
  if (sub) { try { await sub.unsubscribe(); } catch {} }
}

let lastSync = '';
let syncTail = Promise.resolve();
export function syncPushBookings(db, events) {
  if (!db || !device() || localStorage.getItem(ENABLED_KEY) !== 'yes') return Promise.resolve();
  const bookings = events.flatMap(e => e.bookings.flatMap(b => {
    const token = localStorage.getItem('court-booking-token-'+b.id);
    return token ? [{id:b.id,token}] : [];
  }));
  // Serialize concurrent realtime loads; don't repeatedly send unchanged lists.
  const signature = JSON.stringify(bookings.sort((a,b)=>a.id.localeCompare(b.id)));
  const operation = syncTail.catch(()=>{}).then(async () => {
    if (lastSync === signature || localStorage.getItem(ENABLED_KEY) !== 'yes' || !await pushEnabled()) return;
    const d = device();
    for (let i=0;i<bookings.length;i+=100) {
      await rpc(db,'pickleball_push_link_bookings',{...args(d),p_bookings:bookings.slice(i,i+100)});
    }
    lastSync = signature;
  });
  syncTail = operation;
  return operation;
}

export async function savePushPreferences(db,prefs) {
  statusRevision++;
  const d = device();
  if (!d || !await pushEnabled()) throw new Error('Enable notifications first.');
  await rpc(db,'pickleball_push_preferences',{...args(d),p_prefs:prefs});
  localStorage.setItem(PREF_KEY,JSON.stringify(prefs));
}

export async function testPush(db) {
  const d = device();
  if (!d || !await pushEnabled()) throw new Error('Enable notifications first.');
  await rpc(db,'pickleball_push_test',args(d));
}

export async function getPushWatches(db) {
  if (!db || !await pushEnabled()) return [];
  return (await rpc(db,'pickleball_push_watches',args(device()))) || [];
}

export async function setPushWatch(db,eventId,watching) {
  if (!await pushEnabled()) throw new Error('Enable notifications first.');
  await rpc(db,'pickleball_push_watch',{...args(device()),p_event_id:eventId,p_watching:watching});
  return getPushWatches(db);
}
