import { NextResponse } from 'next/server';

import type { Personaje } from '@/lib/estudio/anime';
import { readJson, writeJson } from '@/lib/storage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Personajes de anime de cada cuenta: config/anime.json. */
type Catalogo = { items: Personaje[] };
const VACIO: Catalogo = { items: [] };
const txt = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export async function GET() {
  const c = await readJson<Catalogo>('anime', VACIO);
  return NextResponse.json({ items: c.items ?? [] });
}

/** Crea o actualiza un personaje (si trae id, lo reemplaza). */
export async function POST(request: Request) {
  const b = (await request.json().catch(() => null)) as Partial<Personaje> | null;
  const nombre = txt(b?.nombre, 40);
  const imagen = txt(b?.imagen, 600);
  if (!nombre) return NextResponse.json({ error: 'Poné el nombre del personaje.' }, { status: 400 });
  if (!imagen.startsWith('https://')) return NextResponse.json({ error: 'Primero creá la imagen del personaje.' }, { status: 400 });
  const personaje: Personaje = {
    id: txt(b?.id, 40).replace(/[^a-zA-Z0-9-]/g, '') || crypto.randomUUID(),
    nombre,
    descripcion: txt(b?.descripcion, 2000),
    imagen,
    ts: Date.now(),
  };
  const c = await readJson<Catalogo>('anime', VACIO);
  c.items = [personaje, ...(c.items ?? []).filter((p) => p.id !== personaje.id)].slice(0, 60);
  const { ok, error } = await writeJson('anime', c);
  if (!ok) return NextResponse.json({ error: error ?? 'No se pudo guardar el personaje.' }, { status: 500 });
  return NextResponse.json(personaje);
}

export async function DELETE(request: Request) {
  const id = new URL(request.url).searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'Falta el identificador.' }, { status: 400 });
  const c = await readJson<Catalogo>('anime', VACIO);
  c.items = (c.items ?? []).filter((p) => p.id !== id);
  const { ok, error } = await writeJson('anime', c);
  if (!ok) return NextResponse.json({ error: error ?? 'No se pudo borrar.' }, { status: 500 });
  return NextResponse.json({ ok: true });
}
