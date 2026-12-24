import { NextResponse } from 'next/server';

import { CUENTA_ADMIN, DURACION_SESION_S, SESSION_COOKIE, crearToken } from '@/lib/auth';
import { guardarCuenta, normalizarUsuario, verificarClave } from '@/lib/cuentas';
import { anotarIngreso } from '@/lib/ingresos';

export const runtime = 'nodejs';

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Entrar a la app.
 *  - Sin usuario (o "admin"): contraseña de la app → administrador.
 *  - Con usuario: la cuenta que creó el administrador, con su contraseña.
 *    Una sola sesión por cuenta: al entrar sube la versión de la cuenta y la
 *    sesión que estaba abierta en otro lugar deja de servir (así no conviene
 *    compartir el usuario: se sacan uno al otro).
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { usuario?: string; password?: string } | null;
  const password = typeof body?.password === 'string' ? body.password : '';
  const usuario = normalizarUsuario(typeof body?.usuario === 'string' ? body.usuario : '');
  const secreto = process.env.APP_PASSWORD;

  if (!secreto) {
    return NextResponse.json(
      { error: 'La app todavía no tiene contraseña configurada (falta APP_PASSWORD).' },
      { status: 500 },
    );
  }

  let token = '';
  if (!usuario || usuario === CUENTA_ADMIN) {
    if (password === secreto) token = await crearToken(CUENTA_ADMIN, 0, secreto);
  } else {
    const cuenta = await verificarClave(usuario, password);
    if (cuenta) {
      const nueva = { ...cuenta, version: (cuenta.version || 0) + 1 };
      const g = await guardarCuenta(nueva);
      if (!g.ok) return NextResponse.json({ error: 'No se pudo entrar: falló el almacenamiento. Probá de nuevo.' }, { status: 503 });
      token = await crearToken(nueva.id, nueva.version, secreto);
      // Fecha, dispositivo y ciudad: para ver en Cuentas si alguien la comparte.
      await anotarIngreso(nueva.id, request).catch(() => undefined);
    }
  }
  if (!token) {
    await esperar(600); // frena a quien prueba contraseñas al azar
    return NextResponse.json({ error: usuario ? 'Usuario o contraseña incorrectos (o la cuenta está pausada).' : 'Contraseña incorrecta.' }, { status: 401 });
  }

  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
    maxAge: DURACION_SESION_S,
  });
  return res;
}
