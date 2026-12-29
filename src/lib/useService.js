import { useEffect, useRef, useState } from 'react';
import { call, SERVICES } from './api.js';

// Free-tier services sleep after 15 idle minutes and take about a minute to wake. Every page
// wakes all four on load, so by the time a visitor opens a project it is usually ready.
// status: checking -> waking -> ready, or down after ~3 minutes without an answer.

const store = {};
const listeners = new Set();
const GIVE_UP_MS = 180_000;

function set(key, value) {
  store[key] = { ...store[key], ...value };
  listeners.forEach((fn) => fn());
}

async function wake(key) {
  const svc = SERVICES[key];
  const started = Date.now();
  set(key, { status: 'checking', started });
  let first = true;
  while (Date.now() - started < GIVE_UP_MS) {
    const res = await call(svc.url, svc.health, { timeoutMs: 20000 });
    // Only a JSON health body counts: while a free service wakes, Render can answer with an
    // HTML loading page, which must not be mistaken for a live service.
    const healthy = res.ok && res.data && typeof res.data === 'object'
      && (res.data.status === 'ok' || res.data.status === 'UP');
    if (healthy) {
      set(key, { status: 'ready', wokeInMs: first ? null : Date.now() - started });
      return;
    }
    first = false;
    set(key, { status: 'waking' });
    await new Promise((r) => setTimeout(r, 4000));
  }
  set(key, { status: 'down' });
}

export function wakeAll() {
  Object.keys(SERVICES).forEach((key) => {
    if (!store[key] || store[key].status === 'down') wake(key);
  });
}

export function retry(key) {
  wake(key);
}

export function useServices() {
  const [, force] = useState(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    const fn = () => mounted.current && force((n) => n + 1);
    listeners.add(fn);
    return () => {
      mounted.current = false;
      listeners.delete(fn);
    };
  }, []);
  return store;
}

export function useElapsed(since, active) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return since ? Math.max(0, Math.round((now - since) / 1000)) : 0;
}
