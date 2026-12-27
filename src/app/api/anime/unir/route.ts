import { promises as fs } from 'node:fs';
import path from 'node:path';

import { NextResponse } from 'next/server';

import { conCarpetaTemporal, correrFfmpeg, duracionDeLog, urlDeVideoPropio } from '@/lib/ffmpeg';
import { esDeLaCuenta, uploadPublic } from '@/lib/storage';

export const runtime = 'nodejs';
export const maxDuration = 300;

/** Anime → une las escenas (videos de la Galería de la cuenta) en un solo episodio. No gasta créditos. */
export async function POST(request: Request) {
  const b = (await request.json().catch(() => null)) as { urls?: unknown } | null;
  const urls = (Array.isArray(b?.urls) ? b!.urls : []).slice(0, 12).map(urlDeVideoPropio);
  if (urls.length < 2 || urls.some((u) => !u || !esDeLaCuenta(u.href))) {
    return NextResponse.json({ error: 'Hacen falta al menos 2 escenas creadas (los videos se borran a los 2 días).' }, { status: 400 });
  }

  const r = await conCarpetaTemporal(async (dir) => {
    const archivos: string[] = [];
    for (let i = 0; i < urls.length; i++) {
      const res = await fetch(urls[i]!, { cache: 'no-store' });
      if (!res.ok) return { error: `La escena ${i + 1} ya no está (los videos se borran a los 2 días). Volvé a crearla.` };
      const archivo = path.join(dir, `e${i}.mp4`);
      await fs.writeFile(archivo, new Uint8Array(await res.arrayBuffer()));
      archivos.push(archivo);
    }
    // Todas al tamaño de la primera (por si alguna salió en otra medida).
    const info = (await correrFfmpeg(['-hide_banner', '-i', archivos[0]])).log;
    const m = /Video: [^\n]*?, (\d{2,5})x(\d{2,5})/.exec(info);
    const w = m ? Number(m[1]) : 480;
    const h = m ? Number(m[2]) : 848;
    const infos = await Promise.all(archivos.map(async (a) => (await correrFfmpeg(['-hide_banner', '-i', a])).log));
    const audio = (i: number) => (/Stream #[^\n]*Audio:/.test(infos[i])
      ? `[${i}:a]aresample=48000,aformat=channel_layouts=stereo[a${i}]`
      : `anullsrc=r=48000:cl=stereo,atrim=0:${duracionDeLog(infos[i]).toFixed(3)}[a${i}]`);
    const filtros = archivos.map((_, i) => `[${i}:v]scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p[v${i}];${audio(i)}`);
    filtros.push(`${archivos.map((_, i) => `[v${i}][a${i}]`).join('')}concat=n=${archivos.length}:v=1:a=1[v][a]`);
    const salida = path.join(dir, 'episodio.mp4');
    const { code } = await correrFfmpeg([
      '-hide_banner', '-y', ...archivos.flatMap((a) => ['-i', a]),
      '-filter_complex', filtros.join(';'), '-map', '[v]', '-map', '[a]',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', salida,
    ]);
    if (code !== 0) return { error: 'No se pudieron unir las escenas. Probá de nuevo.' };
    return { bytes: new Uint8Array(await fs.readFile(salida)) };
  }).catch(() => ({ error: 'No se pudieron unir las escenas. Probá de nuevo.' }));

  if (!('bytes' in r) || !r.bytes) return NextResponse.json({ error: ('error' in r && r.error) || 'No se pudo unir.' }, { status: 500 });
  const { url, error } = await uploadPublic(`videos/anime-${crypto.randomUUID()}.mp4`, r.bytes, 'video/mp4');
  if (!url) return NextResponse.json({ error: error ?? 'No se pudo guardar el episodio.' }, { status: 500 });
  return NextResponse.json({ url });
}
