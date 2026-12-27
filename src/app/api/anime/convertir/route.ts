import { promises as fs } from 'node:fs';
import path from 'node:path';

import { NextResponse } from 'next/server';

import { MAX_PARTE, MAX_VIDEO_REF } from '@/lib/estudio/anime';
import { conCarpetaTemporal, correrFfmpeg, duracionDeLog, urlDeMotion } from '@/lib/ffmpeg';
import { uploadPublic } from '@/lib/storage';

export const runtime = 'nodejs';
export const maxDuration = 300;

/**
 * Anime → "Video a anime": prepara el video subido. Lo corta en partes iguales
 * de hasta 10 s (lo que acepta el modelo) en MP4. No gasta créditos.
 */
export async function POST(request: Request) {
  const b = (await request.json().catch(() => null)) as { url?: unknown; hasta?: unknown } | null;
  const origen = urlDeMotion(b?.url);
  if (!origen) return NextResponse.json({ error: 'Subí un video.' }, { status: 400 });

  const r = await conCarpetaTemporal(async (dir) => {
    const res = await fetch(origen, { cache: 'no-store' });
    if (!res.ok) return { error: 'No se pudo leer el video. Subilo de nuevo.' };
    const entrada = path.join(dir, 'entrada');
    await fs.writeFile(entrada, new Uint8Array(await res.arrayBuffer()));
    const total = duracionDeLog((await correrFfmpeg(['-hide_banner', '-i', entrada])).log);
    if (!(total >= 2)) return { error: 'El video tiene que durar al menos 2 segundos.' };
    if (total > MAX_VIDEO_REF + 0.5) return { error: `El video puede durar hasta ${MAX_VIDEO_REF} segundos (este dura ${Math.round(total)}). Recortalo y volvé a subirlo.` };

    // "hasta": convertir solo los primeros N segundos (para gastar menos).
    const hasta = Number(b?.hasta) > 0 ? Math.max(2, Number(b?.hasta)) : total;
    const usar = Math.min(total, MAX_VIDEO_REF, hasta);
    const n = Math.max(1, Math.ceil((usar - 0.2) / MAX_PARTE));
    const largo = Math.min(MAX_PARTE, usar / n);
    const partes: { url: string; dur: number }[] = [];
    for (let i = 0; i < n; i++) {
      const salida = path.join(dir, `p${i}.mp4`);
      // Lado corto de hasta 720 px y medidas pares: liviano y alcanza para redibujarlo.
      const { code } = await correrFfmpeg([
        '-hide_banner', '-y', '-ss', (i * largo).toFixed(3), '-i', entrada, '-t', largo.toFixed(3),
        '-vf', "scale='if(gt(iw,ih),-2,min(720,iw))':'if(gt(iw,ih),min(720,ih),-2)',scale=trunc(iw/2)*2:trunc(ih/2)*2,fps=30,format=yuv420p",
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', salida,
      ]);
      if (code !== 0) return { error: 'No se pudo preparar el video. Probá con otro archivo.' };
      const { url, error } = await uploadPublic(`motion/anime-${crypto.randomUUID()}.mp4`, new Uint8Array(await fs.readFile(salida)), 'video/mp4');
      if (!url) return { error: error ?? 'No se pudo guardar el video.' };
      partes.push({ url, dur: Math.round(largo * 10) / 10 });
    }
    return { partes, total: Math.round(total * 10) / 10 };
  }).catch(() => ({ error: 'No se pudo preparar el video. Probá de nuevo.' }));

  if (!('partes' in r)) return NextResponse.json({ error: r.error }, { status: 400 });
  return NextResponse.json({ partes: r.partes, total: r.total });
}
