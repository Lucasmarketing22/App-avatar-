import 'server-only';

import { readJsonEn, writeJsonEn } from '@/lib/storage';

/**
 * Registro de ingresos de cada cuenta (para ver si alguien comparte su
 * usuario): fecha, dispositivo y ciudad aproximada. La ciudad la da Vercel
 * por la conexión (no es exacta: un celular con datos puede salir en otra
 * ciudad cercana). No se guarda la IP. Se guardan los últimos 40.
 */
export type Ingreso = { ts: number; disp: string; lugar: string };
const ruta = (id: string) => `ingresos/${id}.json`;
const MAX = 40;

/** "iPhone · Safari", "Windows · Chrome"… a partir del navegador. */
export function dispositivoDe(ua: string): string {
  const so = /iPhone/i.test(ua) ? 'iPhone' : /iPad/i.test(ua) ? 'iPad' : /Android/i.test(ua) ? 'Android'
    : /Windows/i.test(ua) ? 'Windows' : /Macintosh|Mac OS/i.test(ua) ? 'Mac' : /Linux/i.test(ua) ? 'Linux' : 'Otro';
  const nav = /Edg\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /SamsungBrowser/.test(ua) ? 'Samsung'
    : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /FxiOS|Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'otro navegador';
  return `${so} · ${nav}`;
}

/** Ciudad y país según Vercel ('' si no viene, por ejemplo al probar fuera de Vercel). */
export function lugarDe(h: Headers): string {
  const dec = (v: string | null) => { try { return v ? decodeURIComponent(v) : ''; } catch { return v ?? ''; } };
  return [dec(h.get('x-vercel-ip-city')), dec(h.get('x-vercel-ip-country'))].filter(Boolean).join(', ');
}

export async function leerIngresos(id: string): Promise<Ingreso[]> {
  const l = await readJsonEn<Ingreso[]>(ruta(id), []);
  return Array.isArray(l) ? l : [];
}

export async function anotarIngreso(id: string, request: Request): Promise<void> {
  const nuevo: Ingreso = { ts: Date.now(), disp: dispositivoDe(request.headers.get('user-agent') ?? ''), lugar: lugarDe(request.headers) };
  const lista = [nuevo, ...(await leerIngresos(id))].slice(0, MAX);
  await writeJsonEn(ruta(id), lista);
}

const SEMANA = 7 * 24 * 60 * 60 * 1000;

/**
 * Resumen para el panel: ingresos de los últimos 7 días, cuántos
 * dispositivos y lugares distintos, y si parece compartida (3 o más
 * dispositivos distintos, o 3 o más lugares distintos, en 7 días).
 */
export function resumenIngresos(lista: Ingreso[]): { semana: number; dispositivos: number; lugares: number; sospecha: boolean; ultimos: Ingreso[] } {
  const recientes = lista.filter((i) => Date.now() - i.ts < SEMANA);
  const dispositivos = new Set(recientes.map((i) => i.disp)).size;
  const lugares = new Set(recientes.map((i) => i.lugar).filter(Boolean)).size;
  return { semana: recientes.length, dispositivos, lugares, sospecha: dispositivos >= 3 || lugares >= 3, ultimos: lista.slice(0, 10) };
}
