import 'server-only';

import { cuentaActual, esAdmin } from '@/lib/cuenta';
import { readJsonEn, writeJsonEn } from '@/lib/storage';

/**
 * La clave de Kie de cada cuenta. Cada persona pega la suya y todo lo que crea
 * se cobra en SU cuenta de Kie: nunca se usa la clave de otra persona.
 *  - Una persona: solo su clave. Sin clave, no puede crear.
 *  - El administrador: la que pegó en la app y, si no pegó ninguna, la de
 *    Vercel (KIE_API_KEY).
 * Se guarda cifrada (AES-GCM, con una llave sacada de APP_PASSWORD) en
 * claves/<cuenta>.json: si alguien encontrara el archivo, no puede leerla.
 * Si se cambia APP_PASSWORD, las claves guardadas dejan de leerse y cada
 * persona tiene que volver a pegar la suya.
 */
const ruta = (cuenta: string) => `claves/${cuenta}.json`;
type Ficha = { kie?: string; ts?: number };

export const SIN_CLAVE = 'Para crear necesitás conectar tu clave de Kie: tocá "🔑 Mi clave de Kie" arriba y pegala.';

const enc = new TextEncoder();
const b64 = (u: Uint8Array) => Buffer.from(u).toString('base64');
const deB64 = (s: string) => new Uint8Array(Buffer.from(s, 'base64'));

async function llave(): Promise<CryptoKey | null> {
  const secreto = process.env.APP_PASSWORD;
  if (!secreto) return null;
  const h = await crypto.subtle.digest('SHA-256', enc.encode(`musa-kie-v1|${secreto}`));
  return crypto.subtle.importKey('raw', h, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

async function cifrar(texto: string): Promise<string | null> {
  const k = await llave();
  if (!k) return null;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, enc.encode(texto)));
  return `v1:${b64(iv)}:${b64(ct)}`;
}

async function descifrar(guardado: string): Promise<string> {
  const [v, iv, ct] = guardado.split(':');
  const k = await llave();
  if (v !== 'v1' || !iv || !ct || !k) return '';
  try {
    const plano = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: deB64(iv) }, k, deB64(ct));
    return new TextDecoder().decode(plano);
  } catch {
    return ''; // se cambió APP_PASSWORD: hay que volver a pegarla
  }
}

// Para no leer el archivo en cada pedido a Kie (un video hace varios).
const memoria = new Map<string, { clave: string; t: number }>();
const DURA_MS = 60 * 1000;

/** La clave guardada de una cuenta ('' si no tiene). */
async function guardadaDe(cuenta: string): Promise<string> {
  const m = memoria.get(cuenta);
  // Sin clave se vuelve a mirar antes (puede ser un corte al leer, o recién la pegó en otra pestaña).
  if (m && Date.now() - m.t < (m.clave ? DURA_MS : 10 * 1000)) return m.clave;
  const f = await readJsonEn<Ficha | null>(ruta(cuenta), null);
  const clave = f?.kie ? await descifrar(f.kie) : '';
  memoria.set(cuenta, { clave, t: Date.now() });
  return clave;
}

/** Clave de Kie con la que se cobra el pedido actual ('' si no hay). */
export async function claveKie(cuenta = cuentaActual()): Promise<string> {
  if (!cuenta) return '';
  const propia = await guardadaDe(cuenta);
  if (propia) return propia;
  return esAdmin(cuenta) ? (process.env.KIE_API_KEY ?? '').trim() : '';
}

/** Lo que pega la persona, sin espacios ni saltos de línea (pasa al copiar de más). */
export function limpiarClave(texto: string): string {
  return texto.replace(/\s+/g, '').replace(/^Bearer/i, '');
}
export const claveConForma = (c: string) => /^[A-Za-z0-9_-]{16,200}$/.test(c);

/** Últimos 4 caracteres, para mostrar cuál está conectada sin mostrarla. */
export const finalDe = (c: string) => (c ? `…${c.slice(-4)}` : '');

export async function guardarClave(cuenta: string, clave: string): Promise<{ ok: boolean; error?: string }> {
  const cifrada = await cifrar(clave);
  if (!cifrada) return { ok: false, error: 'La app no tiene contraseña configurada (APP_PASSWORD): no se puede guardar la clave segura.' };
  const r = await writeJsonEn(ruta(cuenta), { kie: cifrada, ts: Date.now() } satisfies Ficha);
  if (r.ok) memoria.set(cuenta, { clave, t: Date.now() });
  return r;
}

export async function borrarClave(cuenta: string): Promise<{ ok: boolean; error?: string }> {
  const r = await writeJsonEn(ruta(cuenta), { ts: Date.now() } satisfies Ficha);
  if (r.ok) memoria.set(cuenta, { clave: '', t: Date.now() });
  return r;
}

/** ¿De dónde sale la clave de esta cuenta? (para la pantalla "Mi clave de Kie"). */
export async function estadoClave(cuenta = cuentaActual()): Promise<{ origen: 'propia' | 'vercel' | 'ninguna'; final: string }> {
  const propia = await guardadaDe(cuenta);
  if (propia) return { origen: 'propia', final: finalDe(propia) };
  const vercel = esAdmin(cuenta) ? (process.env.KIE_API_KEY ?? '').trim() : '';
  return vercel ? { origen: 'vercel', final: finalDe(vercel) } : { origen: 'ninguna', final: '' };
}
