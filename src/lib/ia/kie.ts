import 'server-only';

import { claveKie, SIN_CLAVE } from '@/lib/ia/clave';

/**
 * Adaptador de Kie.ai (único punto de contacto con el proveedor).
 * Verificado en docs.kie.ai:
 *  - POST https://api.kie.ai/api/v1/jobs/createTask   { model, input }
 *  - GET  https://api.kie.ai/api/v1/jobs/recordInfo?taskId=...
 *  - Auth: header  Authorization: Bearer <clave de Kie de la cuenta>
 *  - La generación es asíncrona: createTask devuelve un taskId y hay que
 *    consultar recordInfo hasta que data.state sea "success" o "fail".
 */
const BASE = 'https://api.kie.ai/api/v1';

/** Encabezados con la clave de Kie de la cuenta del pedido (ver ia/clave.ts). */
function authHeaders(clave: string): Record<string, string> {
  return {
    Authorization: `Bearer ${clave}`,
    'Content-Type': 'application/json',
  };
}

export type CreateResult =
  | { ok: true; taskId: string }
  | { ok: false; error: string };

/** Crea una tarea de generación y devuelve su taskId. */
export async function createTask(
  model: string,
  input: Record<string, unknown>,
  callBackUrl?: string,
): Promise<CreateResult> {
  const clave = await claveKie();
  if (!clave) return { ok: false, error: SIN_CLAVE };

  let res: Response;
  try {
    res = await fetch(`${BASE}/jobs/createTask`, {
      method: 'POST',
      headers: authHeaders(clave),
      cache: 'no-store',
      body: JSON.stringify(callBackUrl ? { model, callBackUrl, input } : { model, input }),
    });
  } catch {
    return { ok: false, error: 'No se pudo conectar con Kie.ai. Probá de nuevo.' };
  }

  const data = (await res.json().catch(() => null)) as
    | { code?: number; msg?: string; data?: { taskId?: string; task_id?: string } }
    | null;

  if (res.status === 401 || res.status === 403) {
    return { ok: false, error: 'La clave de Kie no es válida.' };
  }
  if (res.status === 429) {
    return { ok: false, error: 'Kie está recibiendo muchos pedidos. Esperá unos segundos y reintentá.' };
  }
  if (!res.ok || !data || (typeof data.code === 'number' && data.code !== 200)) {
    return { ok: false, error: friendlyMessage(data?.msg) };
  }

  const taskId = data.data?.taskId ?? data.data?.task_id;
  if (!taskId) {
    return { ok: false, error: 'Kie no devolvió un identificador de tarea.' };
  }
  return { ok: true, taskId };
}

export type TaskStatus =
  | { state: 'running' }
  | { state: 'success'; imageUrl: string; credits?: number; costoClave?: string }
  | { state: 'fail'; error: string };

/** Consulta el estado de una tarea. */
export async function getTask(taskId: string, creada?: number): Promise<TaskStatus> {
  const clave = await claveKie();
  if (!clave) return { state: 'fail', error: SIN_CLAVE };
  let res: Response;
  try {
    res = await fetch(`${BASE}/jobs/recordInfo?taskId=${encodeURIComponent(taskId)}`, {
      headers: { Authorization: `Bearer ${clave}` },
      cache: 'no-store',
    });
  } catch {
    // Fallo de red puntual: seguimos consultando.
    return { state: 'running' };
  }

  const data = (await res.json().catch(() => null)) as
    | { code?: number; msg?: string; data?: { state?: string; resultJson?: string; failCode?: string; failMsg?: string; creditsConsumed?: number; model?: string; param?: string } }
    | null;
  const d = data?.data;
  if (!d) {
    // Kie contestó con un error (no un corte de red): sin esto la caja quedaba "trabajando" para siempre.
    const code = typeof data?.code === 'number' && data.code !== 200 ? data.code : res.ok ? undefined : res.status;
    const msg = data?.msg ? ` Kie respondió: "${data.msg}" (código ${code}).` : code ? ` (código ${code})` : '';
    if (code === 401 || code === 403) return { state: 'fail', error: `La clave de Kie no es válida.${msg}` };
    // 429 y 5xx: Kie saturado o caído un momento, se sigue consultando.
    // Recién pedida, Kie puede tardar unos segundos en registrarla: los primeros 3 minutos se sigue esperando.
    const reciente = typeof creada === 'number' && Date.now() - creada < 3 * 60 * 1000;
    if (code && code !== 429 && code < 500 && !reciente) return { state: 'fail', error: `Kie no encuentra esta creación: puede haberse pedido con otra cuenta de Kie (otra clave).${msg}` };
    return { state: 'running' };
  }

  if (d.state === 'success') {
    let url = '';
    try {
      const parsed = JSON.parse(d.resultJson ?? '{}') as { resultUrls?: string[]; resultUrl?: string };
      url = parsed.resultUrls?.[0] ?? parsed.resultUrl ?? '';
    } catch {
      url = '';
    }
    if (!url) return { state: 'fail', error: 'La generación terminó pero no vino la imagen.' };
    return { state: 'success', imageUrl: url, credits: d.creditsConsumed, costoClave: claveDeCosto(d.model, d.param) };
  }

  if (d.state === 'fail') {
    return { state: 'fail', error: friendlyFail(d.failMsg) };
  }

  // waiting | queuing | generating
  return { state: 'running' };
}

/**
 * Datos con los que se pidió una tarea (modelo, parámetros y fecha), para saber
 * si un video es un borrador de Seedance que todavía se puede pasar a 1080p.
 * Devuelve null si no se pudo consultar.
 */
export async function infoTarea(taskId: string): Promise<{ model: string; input: Record<string, unknown>; creado: number } | null> {
  const clave = await claveKie();
  if (!clave) return null;
  try {
    const res = await fetch(`${BASE}/jobs/recordInfo?taskId=${encodeURIComponent(taskId)}`, {
      headers: { Authorization: `Bearer ${clave}` },
      cache: 'no-store',
    });
    const d = ((await res.json().catch(() => null)) as { data?: { model?: string; param?: string; createTime?: number } } | null)?.data;
    if (!res.ok || !d?.model) return null;
    let input: Record<string, unknown> = {};
    try {
      const p = JSON.parse(d.param ?? '{}') as { input?: unknown };
      input = ((typeof p.input === 'string' ? JSON.parse(p.input) : p.input) ?? {}) as Record<string, unknown>;
    } catch { /* sin parámetros */ }
    // createTime viene en milisegundos (o en segundos en tareas viejas).
    const t = Number(d.createTime) || 0;
    return { model: d.model, input, creado: t > 0 && t < 1e12 ? t * 1000 : t };
  } catch {
    return null;
  }
}

/** Traduce mensajes de error del proveedor a español claro. */
function friendlyMessage(msg?: string): string {
  const m = (msg ?? '').toLowerCase();
  if (m.includes('credit') || m.includes('balance') || m.includes('insufficient')) {
    return 'Te quedaste sin crédito en Kie. Cargá saldo y reintentá.';
  }
  if (m.includes('unauthorized') || m.includes('api key') || m.includes('token')) {
    return 'La clave de Kie no es válida.';
  }
  return msg ? `Kie devolvió un error: ${msg}` : 'Kie devolvió un error al crear la tarea.';
}

function friendlyFail(failMsg?: string): string {
  const m = (failMsg ?? '').toLowerCase();
  // Motion control: no encontró una persona en el video o en la foto.
  if (m.includes('character') && m.includes('video')) {
    return 'La IA no encontró a una persona en el video de referencia. Usá un video donde se vea UNA sola persona, clara y de frente, de la cabeza a la cintura (no muy lejos, bien iluminada, sin textos ni partes de la pantalla de TikTok/Instagram encima).';
  }
  if (m.includes('character') && (m.includes('image') || m.includes('picture') || m.includes('photo'))) {
    return 'La IA no encontró a tu modelo en la foto. Elegí una foto donde se la vea clara, de la cabeza a la cintura (mejor medio cuerpo o cuerpo entero).';
  }
  if (m.includes('nsfw') || m.includes('sensitive') || m.includes('content') || m.includes('policy')) {
    return 'La IA rechazó la imagen por su contenido. Probá con otra descripción.';
  }
  if (m.includes('credit') || m.includes('balance') || m.includes('insufficient')) {
    return 'Te quedaste sin crédito en Kie. Cargá saldo y reintentá.';
  }
  if (m.includes('timeout')) {
    return 'Se tardó demasiado. Probá de nuevo.';
  }
  return failMsg ? `La generación falló: ${failMsg}` : 'La generación falló. Probá de nuevo.';
}

/**
 * Clave para recordar cuánto cuesta cada tipo de generación: modelo + su
 * calidad (mode / resolution / quality). Ej: "seedream/4.5-edit|basic",
 * "kling-3.0/motion-control|720p". La app arma la misma clave para estimar.
 */
export function claveDeCosto(model?: string, param?: string): string | undefined {
  if (!model) return undefined;
  let calidad = '';
  try {
    const p = JSON.parse(param ?? '{}') as { input?: unknown };
    const input = (typeof p.input === 'string' ? JSON.parse(p.input) : p.input) as Record<string, unknown> | undefined;
    const v = input?.mode ?? input?.resolution ?? input?.quality;
    if (typeof v === 'string') calidad = v;
    // Con video de referencia (nuevos ángulos) Kie cobra distinto: va aparte para no mezclar los precios.
    if (Array.isArray(input?.reference_video_urls) && input.reference_video_urls.length) calidad += '+video';
  } catch { /* sin calidad */ }
  return `${model}|${calidad}`;
}

/**
 * Gemini Omni: registra una voz del catálogo (gratis, al instante) y devuelve
 * su audioId para pasarlo en audio_ids del video. Así la voz es siempre la misma.
 */
export async function crearVozOmni(preset: string, nombre: string, descripcion: string): Promise<{ ok: true; audioId: string } | { ok: false; error: string }> {
  const clave = await claveKie();
  if (!clave) return { ok: false, error: SIN_CLAVE };
  try {
    const res = await fetch(`${BASE}/omni/audio/create`, {
      method: 'POST', headers: authHeaders(clave), cache: 'no-store',
      body: JSON.stringify({ audio_id: preset, name: nombre.slice(0, 200), voice_description: descripcion.slice(0, 2000) }),
    });
    const d = (await res.json().catch(() => null)) as { code?: number; msg?: string; data?: { audioId?: string } } | null;
    if (res.ok && d?.code === 200 && d.data?.audioId) return { ok: true, audioId: d.data.audioId };
    return { ok: false, error: friendlyMessage(d?.msg) };
  } catch {
    return { ok: false, error: 'No se pudo conectar con Kie.ai. Probá de nuevo.' };
  }
}

/**
 * Saldo de créditos de la cuenta de Kie del pedido, o de la clave indicada
 * (null si no hay clave o no se pudo consultar).
 */
export async function getCredits(claveDada?: string): Promise<number | null> {
  const clave = claveDada ?? (await claveKie());
  if (!clave) return null;
  try {
    const res = await fetch(`${BASE}/chat/credit`, { headers: authHeaders(clave), cache: 'no-store' });
    const data = (await res.json().catch(() => null)) as { code?: number; data?: unknown } | null;
    const n = Number(data?.data);
    return res.ok && Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}
