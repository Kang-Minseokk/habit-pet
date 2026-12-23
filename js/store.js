// localStorage 저장. 실제 데이터와 디버그 데이터는 서로 다른 키에 둔다.
// 저장소를 못 쓰는 환경에서도 앱은 메모리로 계속 동작한다.

import { normalizeState } from './model.js';

const KEYS = {
  real: 'habitpet:v1',
  debug: 'habitpet:debug:v1',
  debugMeta: 'habitpet:debug:meta',
};
const memory = {};
let storageOk = true;

function read(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    storageOk = false;
    return memory[key] ?? null;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    storageOk = false;
    memory[key] = value;
    return false;
  }
}

export const isStorageOk = () => storageOk;

export function loadState(debug) {
  const key = debug ? KEYS.debug : KEYS.real;
  const raw = read(key);
  if (!raw) return null;
  let parsed = null;
  try {
    parsed = normalizeState(JSON.parse(raw));
  } catch {
    parsed = null;
  }
  // 읽을 수 없는 데이터는 덮어쓰기 전에 따로 보관해 둔다
  if (!parsed) write(`${key}:broken:${Date.now()}`, raw);
  return parsed;
}

export function saveState(state, debug) {
  return write(debug ? KEYS.debug : KEYS.real, JSON.stringify(state));
}

export function loadDebugMeta() {
  try {
    const m = JSON.parse(read(KEYS.debugMeta) || '{}');
    return { dayOffset: Number.isInteger(m.dayOffset) ? m.dayOffset : 0 };
  } catch {
    return { dayOffset: 0 };
  }
}

export function saveDebugMeta(meta) {
  write(KEYS.debugMeta, JSON.stringify(meta));
}

/** 브라우저가 저장 공간을 함부로 지우지 않도록 요청. 실패해도 무시. */
export async function requestPersist() {
  try {
    if (!navigator.storage?.persist) return false;
    if (await navigator.storage.persisted?.()) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}
