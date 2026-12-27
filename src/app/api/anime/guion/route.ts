import { NextResponse } from 'next/server';

import { limpiarGuion, pedidoGuion, type Personaje } from '@/lib/estudio/anime';
import { pedirDatos } from '@/lib/ia/texto';
import { cobrarAhora, puedeGastar, TEXTO_ESTIMADO } from '@/lib/saldo';
import { readJson } from '@/lib/storage';

export const runtime = 'nodejs';
export const maxDuration = 60;

const TEXTO = { type: 'string' };
const HERRAMIENTA = {
  name: 'entregar_episodio',
  description: 'Entrega el episodio escrito por escenas.',
  input_schema: {
    type: 'object',
    required: ['titulo', 'escenas'],
    properties: {
      titulo: TEXTO,
      escenas: {
        type: 'array',
        items: {
          type: 'object',
          required: ['titulo', 'accion', 'personajes', 'dialogo', 'duracion'],
          properties: {
            titulo: TEXTO,
            accion: { ...TEXTO, description: 'Qué se ve, en español neutro, sin el diálogo.' },
            personajes: { type: 'array', items: TEXTO, description: 'Nombres de los personajes que aparecen.' },
            dialogo: { type: 'array', maxItems: 2, items: { type: 'object', required: ['quien', 'linea'], properties: { quien: TEXTO, linea: TEXTO } } },
            duracion: { type: 'number', description: '5, 8 o 10 segundos.' },
          },
        },
      },
    },
  },
};

/** Anime → escribe un episodio por escenas (todavía no crea videos). */
export async function POST(request: Request) {
  const b = (await request.json().catch(() => null)) as { idea?: string; personajes?: string[]; escenas?: number } | null;
  const idea = typeof b?.idea === 'string' ? b.idea.trim().slice(0, 800) : '';
  if (!idea) return NextResponse.json({ error: 'Contá de qué trata tu historia.' }, { status: 400 });
  const { items } = await readJson<{ items: Personaje[] }>('anime', { items: [] });
  const ids = new Set(Array.isArray(b?.personajes) ? b!.personajes : []);
  const personajes = (items ?? []).filter((p) => ids.has(p.id)).slice(0, 4);
  if (!personajes.length) return NextResponse.json({ error: 'Elegí al menos un personaje guardado.' }, { status: 400 });
  const escenas = Math.min(10, Math.max(3, Math.round(Number(b?.escenas) || 6)));

  const permiso = await puedeGastar(TEXTO_ESTIMADO);
  if (!permiso.ok) return NextResponse.json({ error: permiso.error }, { status: permiso.status });
  const r = await pedirDatos(pedidoGuion(idea, personajes, escenas), HERRAMIENTA);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 502 });
  await cobrarAhora(permiso, r.credits);
  const guion = limpiarGuion(r.datos, personajes);
  if (!guion.escenas.length) return NextResponse.json({ error: 'La IA no devolvió escenas. Probá de nuevo.' }, { status: 502 });
  return NextResponse.json(guion);
}
