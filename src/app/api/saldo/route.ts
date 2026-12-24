import { NextResponse } from 'next/server';

import { leerCostos } from '@/lib/costos';
import { cuentaActual, esAdmin } from '@/lib/cuenta';
import { getCredits } from '@/lib/ia/kie';
import { CADA_CUENTA_PAGA_SU_KIE, leerPrecios, saldoDe } from '@/lib/saldo';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Saldo + último costo conocido de cada tipo de generación.
 *  - Administrador: el saldo real de Kie y lo que cobra Kie.
 *  - Cada persona que paga su Kie: el saldo de SU cuenta de Kie y lo que cobra Kie.
 *  - Si se vendiera saldo en la app: su saldo y los costos con su precio (Kie × multiplicador).
 * `kie: true` = el saldo son créditos de Kie (se muestra igual que al administrador).
 */
export async function GET() {
  const cuenta = cuentaActual();
  if (esAdmin(cuenta) || CADA_CUENTA_PAGA_SU_KIE) {
    const [credits, costos] = await Promise.all([getCredits(), leerCostos()]);
    return NextResponse.json({ credits, costos, mult: 1, admin: esAdmin(cuenta), kie: true });
  }
  const [{ saldo, reservado }, costosKie, { multiplicador }] = await Promise.all([saldoDe(cuenta), leerCostos(), leerPrecios()]);
  const costos = Object.fromEntries(Object.entries(costosKie).map(([k, v]) => [k, { ...v, credits: v.credits * multiplicador }]));
  return NextResponse.json({ credits: Math.max(0, saldo), reservado, costos, mult: multiplicador, admin: false });
}
