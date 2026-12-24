import { NextResponse } from 'next/server';

import { cuentaActual, esAdmin, versionSesion } from '@/lib/cuenta';
import { leerCuenta } from '@/lib/cuentas';
import { borrarClave, claveConForma, estadoClave, finalDe, guardarClave, limpiarClave } from '@/lib/ia/clave';
import { getCredits } from '@/lib/ia/kie';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * "Mi clave de Kie": cada cuenta conecta la suya. La clave nunca vuelve al
 * navegador: solo se muestran sus últimos 4 caracteres y el saldo de Kie.
 *  GET    → { origen: 'propia' | 'vercel' | 'ninguna', final, credits }
 *  POST   { clave } → la prueba en Kie y, si sirve, la guarda cifrada.
 *  DELETE → la desconecta.
 */
async function quien(): Promise<{ cuenta: string } | { error: string; status: number }> {
  const cuenta = cuentaActual();
  if (!cuenta) return { error: 'No autorizado.', status: 401 };
  if (esAdmin(cuenta)) return { cuenta };
  const c = await leerCuenta(cuenta);
  if (!c || c.bloqueada || c.version !== versionSesion()) return { error: 'Tu sesión venció o entraste desde otro lugar. Volvé a entrar.', status: 401 };
  return { cuenta };
}

export async function GET() {
  const q = await quien();
  if ('error' in q) return NextResponse.json({ error: q.error }, { status: q.status });
  const estado = await estadoClave(q.cuenta);
  const credits = estado.origen === 'ninguna' ? null : await getCredits();
  return NextResponse.json({ ...estado, credits });
}

export async function POST(request: Request) {
  const q = await quien();
  if ('error' in q) return NextResponse.json({ error: q.error }, { status: q.status });
  const body = (await request.json().catch(() => null)) as { clave?: unknown } | null;
  const clave = limpiarClave(typeof body?.clave === 'string' ? body.clave : '');
  if (!claveConForma(clave)) {
    return NextResponse.json({ error: 'Eso no parece una clave de Kie. En kie.ai entrá a "API Key", tocá el botón de copiar y pegala acá.' }, { status: 400 });
  }
  // Se prueba antes de guardar: si Kie no la acepta, no se guarda.
  const credits = await getCredits(clave);
  if (credits === null) {
    return NextResponse.json({ error: 'Kie no aceptó esta clave. Revisá que esté completa (usá el botón de copiar de kie.ai) o creá una nueva.' }, { status: 400 });
  }
  const r = await guardarClave(q.cuenta, clave);
  if (!r.ok) return NextResponse.json({ error: r.error ?? 'No se pudo guardar la clave. Probá de nuevo.' }, { status: 500 });
  return NextResponse.json({ origen: 'propia', final: finalDe(clave), credits });
}

export async function DELETE() {
  const q = await quien();
  if ('error' in q) return NextResponse.json({ error: q.error }, { status: q.status });
  const r = await borrarClave(q.cuenta);
  if (!r.ok) return NextResponse.json({ error: r.error ?? 'No se pudo borrar la clave.' }, { status: 500 });
  const estado = await estadoClave(q.cuenta);
  return NextResponse.json({ ...estado, credits: estado.origen === 'ninguna' ? null : await getCredits() });
}
