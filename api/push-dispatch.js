import { timingSafeEqual } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import * as webPushModule from 'web-push';

const webpush = webPushModule.default ?? webPushModule;

function authorised(header, secret) {
  if (!secret || secret.length < 32 || typeof header !== 'string') return false;
  const a = Buffer.from(header), b = Buffer.from('Bearer '+secret);
  return a.length === b.length && timingSafeEqual(a,b);
}

// Only known browser push services. No arbitrary request destinations.
function allowedEndpoint(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && !u.username && !u.password && !u.port && !u.hash &&
      /^(fcm\.googleapis\.com|android\.googleapis\.com|([a-z0-9-]+\.)*push\.apple\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/.test(u.hostname);
  } catch { return false; }
}

export default async function handler(req,res) {
  res.setHeader('Cache-Control','no-store');
  if (req.method !== 'POST') { res.setHeader('Allow','POST'); return res.status(405).json({error:'Method not allowed'}); }
  const env = process.env;
  if (!authorised(req.headers.authorization,env.PUSH_DISPATCH_SECRET)) return res.status(401).json({error:'Unauthorised'});
  if (!env.VITE_SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY || !env.VITE_VAPID_PUBLIC_KEY ||
      !env.VAPID_PRIVATE_KEY || !env.VAPID_SUBJECT) return res.status(503).json({error:'Notification sender is not configured'});
  try {
    webpush.setVapidDetails(env.VAPID_SUBJECT,env.VITE_VAPID_PUBLIC_KEY,env.VAPID_PRIVATE_KEY);
    const db = createClient(env.VITE_SUPABASE_URL,env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
    const {data:jobs,error} = await db.rpc('pickleball_push_claim');
    if (error) throw error;
    let sent=0,failed=0;
    const run = async job => {
      let outcome='invalid';
      if (allowedEndpoint(job.subscription?.endpoint)) {
        try {
          await webpush.sendNotification(job.subscription,JSON.stringify(job.payload),{
            TTL:900, urgency:'normal', timeout:7000
          });
          outcome='sent';
        } catch (err) {
          // Never log endpoints, keys, payloads or credentials.
          outcome=[404,410].includes(err.statusCode)?'gone':
            err.statusCode===400||err.statusCode===413?'invalid':'retry';
          console.warn('Push delivery failed',err.statusCode || 'network');
        }
      }
      const {error:finishError}=await db.rpc('pickleball_push_finish',{p_id:job.id,p_lease_id:job.lease_id,p_result:outcome});
      if (finishError) console.warn('Push job acknowledgement failed');
      if (outcome==='sent') sent++; else failed++;
    };
    for(let i=0;i<jobs.length;i+=5) await Promise.all(jobs.slice(i,i+5).map(run));
    return res.status(200).json({sent,failed});
  } catch (err) {
    let message = String(err?.message || 'Unknown error');

for (const value of [
  env.VAPID_PRIVATE_KEY,
  env.VITE_VAPID_PUBLIC_KEY,
  env.PUSH_DISPATCH_SECRET,
  env.SUPABASE_SERVICE_ROLE_KEY,
  env.VAPID_SUBJECT
]) {
  if (value) {
    message = message.split(value).join('[REDACTED]');
  }
}

message = message.replace(/[A-Za-z0-9_-]{32,}/g, '[REDACTED]');

console.error('Notification dispatch failed:', message);
    return res.status(500).json({error:'Notification dispatch failed'});
  }
}
