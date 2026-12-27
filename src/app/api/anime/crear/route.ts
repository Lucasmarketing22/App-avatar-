import { NextResponse } from 'next/server';

import {
  DURACIONES, MAX_ACCION, promptImagen, promptPersonaje, promptVideo,
  type Linea, type Personaje,
} from '@/lib/estudio/anime';
import { esDeLaCuenta, readJson } from '@/lib/storage';
import { pedirTarea } from '@/lib/tareas';

export const runtime = 'nodejs';
export const maxDuration = 60;

type Pedido = {
  que?: 'personaje' | 'imagen' | 'video';
  nombre?: string; descripcion?: string; accion?: string; estilo?: string;
  personajes?: string[]; dialogo?: Linea[];
  /** Con estilo "otro": descripción y/o imagen de referencia. */
  estiloLibre?: string; estiloImagen?: string;
  /** Animar esta imagen (video desde imagen). */
  imagen?: string;
  dur?: number; calidad?: string; aspect?: string;
};

const txt = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const error = (mensaje: string, status = 400) => NextResponse.json({ error: mensaje }, { status });

/** Anime → pide una imagen o un video (el resultado se consulta con /api/status). */
export async function POST(request: Request) {
  const b = (await request.json().catch(() => null)) as Pedido | null;
  const estilo = txt(b?.estilo, 20);
  const aspect = b?.aspect === '16:9' ? '16:9' : '9:16';
  const libre = estilo === 'otro' ? txt(b?.estiloLibre, 300) : '';
  // La imagen de estilo tiene que ser una que subió esta cuenta.
  const subida = estilo === 'otro' ? txt(b?.estiloImagen, 600) : '';
  const estiloRef = subida.startsWith('https://') && esDeLaCuenta(subida) ? subida : '';
  if (estilo === 'otro' && !libre && !estiloRef) return error('Escribí cómo es el estilo o subí una imagen de referencia.');

  if (b?.que === 'personaje') {
    const descripcion = txt(b.descripcion, 2000);
    if (!descripcion) return error('Describí cómo es tu personaje.');
    const prompt = promptPersonaje({ nombre: txt(b.nombre, 40), descripcion }, estilo, libre, !!estiloRef);
    const input = estiloRef
      ? { prompt, image_urls: [estiloRef], aspect_ratio: '3:4', output_format: 'jpeg' }
      : { prompt, aspect_ratio: '3:4', output_format: 'jpeg', nsfw_checker: true };
    return responder(await pedirTarea(request, estiloRef ? 'google/nano-banana-edit' : 'google/nano-banana', input, { tipo: 'foto', prompt, aspect: '3:4', sinGrano: true }));
  }

  // Los personajes se leen de la cuenta (nunca se aceptan imágenes ajenas como referencia).
  const { items } = await readJson<{ items: Personaje[] }>('anime', { items: [] });
  const ids = Array.isArray(b?.personajes) ? b!.personajes : [];
  const personajes = ids.map((id) => (items ?? []).find((p) => p.id === id)).filter((p): p is Personaje => !!p).slice(0, 4);
  const accion = txt(b?.accion, MAX_ACCION);
  if (!accion) return error('Escribí qué pasa en la escena.');
  // Con personajes guardados, ellos ya traen el estilo: la foto de estilo no se manda (así no se cuela quien aparece en ella).
  const fotoEstilo = personajes.length ? '' : estiloRef;
  const estiloTxt = libre || (personajes.length && estilo === 'otro' ? 'exactly the same drawing style as the character reference images' : '');
  const refs = [...personajes.map((p) => p.imagen), ...(fotoEstilo ? [fotoEstilo] : [])];

  if (b?.que === 'imagen') {
    const prompt = promptImagen(accion, personajes, estilo, estiloTxt, !!fotoEstilo);
    const modelo = refs.length ? 'google/nano-banana-edit' : 'google/nano-banana';
    const input = refs.length
      ? { prompt, image_urls: refs, aspect_ratio: aspect, output_format: 'jpeg' }
      : { prompt, aspect_ratio: aspect, output_format: 'jpeg', nsfw_checker: true };
    return responder(await pedirTarea(request, modelo, input, { tipo: 'foto', prompt, refs, aspect, sinGrano: true }));
  }

  if (b?.que !== 'video') return error('Pedido no válido.');
  const dur = DURACIONES.includes(Number(b.dur)) ? Number(b.dur) : 8;
  const resolution = b.calidad === '1080p' ? '1080p' : '480p';
  const imagen = txt(b.imagen, 600);
  const dialogo = Array.isArray(b.dialogo) ? b.dialogo.slice(0, 2).map((l) => ({ quien: txt(l?.quien, 40), linea: txt(l?.linea, 160) })) : [];
  const animar = imagen.startsWith('https://');
  const conRefs = !animar && refs.length > 0;
  const prompt = promptVideo({ accion, dialogo, personajes, estilo, libre: estiloTxt, conEstiloRef: !!fotoEstilo, conReferencias: conRefs });
  const modelo = `kling-4.5-preview/${animar ? 'image-to-video' : conRefs ? 'reference-to-video' : 'text-to-video'}`;
  const input: Record<string, unknown> = {
    prompt, duration: dur, resolution,
    ...(animar ? { first_frame_url: imagen } : { aspect_ratio: aspect }),
    ...(conRefs ? { image_urls: refs } : {}),
  };
  return responder(await pedirTarea(request, modelo, input, { tipo: 'video', prompt, refs: animar ? [imagen] : refs, aspect, dur }));
}

function responder(r: Awaited<ReturnType<typeof pedirTarea>>) {
  return r.ok ? NextResponse.json({ taskId: r.taskId }) : NextResponse.json({ error: r.error }, { status: r.status });
}
