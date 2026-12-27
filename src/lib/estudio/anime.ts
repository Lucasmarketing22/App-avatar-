/**
 * Sección Anime: personajes propios, imágenes, videos y novelas por escenas.
 * Este archivo lo usan la pantalla y el servidor (sin nada privado).
 *
 * Modelos (docs.kie.ai, verificados el 27/12/2026):
 *  - google/nano-banana       imagen desde texto (el personaje)
 *  - google/nano-banana-edit  imagen con personajes de referencia (una escena)
 *  - kling-4.5-preview/{text-to-video, reference-to-video, image-to-video}
 *    11,8 créditos por segundo en 480p y 44,2 en 1080p; trae voces y sonido.
 */
export type Personaje = { id: string; nombre: string; descripcion: string; imagen: string; ts: number };

export type Calidad = '480p' | '1080p';
export const KLING45_SEG: Record<Calidad, number> = { '480p': 11.8, '1080p': 44.2 };
/** "Video a anime" (wan/2-7-videoedit, docs.kie.ai): partes de 2 a 10 s; 16 créditos por segundo en 720p y 24 en 1080p. */
export const MAX_PARTE = 10;
export const MAX_VIDEO_REF = 30;
export type CalidadConv = '720p' | '1080p';
export const WAN_SEG: Record<CalidadConv, number> = { '720p': 16, '1080p': 24 };

export function promptConvertir(o: { personajes: Personaje[]; quien: string[]; estilo: string; libre?: string; conHoja: boolean; extra?: string }): string {
  const { personajes, quien, estilo, libre = '', conHoja, extra = '' } = o;
  const partes = [`Redraw the whole input video. ${estiloEn(estilo, libre)}. Keep exactly the same motion, timing, choreography, camera movement, framing and background layout as the input video.`];
  if (conHoja) partes.push(`The reference image shows ${personajes.map((p, i) => `${p.nombre} ${i === 0 ? 'on the left' : 'on the right'}`).join(' and ')}.`);
  personajes.forEach((p, i) => {
    const cual = quien[i]?.trim() || (personajes.length === 1 ? 'the main person' : i === 0 ? 'the person on the left' : 'the person on the right');
    partes.push(`In the input video, ${cual} becomes ${p.nombre}${p.descripcion ? `: ${p.descripcion}` : ''}. Keep this same face, hair, body and clothes for ${p.nombre} in every frame.`);
  });
  if (extra.trim()) partes.push(extra.trim());
  partes.push(REGLAS);
  return partes.join('\n').slice(0, 5000);
}

export const DURACIONES = [5, 8, 10, 15, 20, 30];
/** Letras que entran en "qué pasa" (para pegar un plano completo, toma por toma). */
export const MAX_ACCION = 15000;
/** Créditos de una imagen Nano Banana (kie.ai/pricing). */
export const CREDITOS_IMAGEN = 4;

export const ESTILOS = [
  { id: 'cine', label: '🎬 Cine', en: 'cinematic 2D anime film style, detailed painted backgrounds, soft volumetric lighting, clean line art' },
  { id: 'accion', label: '⚔️ Acción', en: 'dynamic action 2D anime style, bold line art, strong contrast, speed lines and ink impact frames' },
  { id: 'romance', label: '💗 Romance', en: 'soft romantic 2D anime style, pastel light, delicate line art, gentle bloom' },
  { id: 'fantasia', label: '✨ Fantasía', en: 'fantasy 2D anime style, rich colors, magical light, painterly backgrounds' },
  { id: 'chibi', label: '🧸 Chibi', en: 'cute chibi anime style, big heads and small bodies, flat bright colors, thick clean lines' },
  { id: 'webtoon', label: '📱 Webtoon', en: 'Korean webtoon style 2D illustration, clean fine dark outlines, soft warm pastel colors, minimal cel shading with rosy cheeks, cute semi-realistic proportions, simple uncluttered backgrounds, limited motion-comic animation' },
  { id: 'tres-d', label: '🧊 3D de película', en: 'stylized 3D animated feature film look, expressive faces, soft global illumination, rich materials' },
  { id: 'real', label: '📷 Realista (UGC)', en: 'photorealistic live-action video, natural smartphone footage look, real skin texture, natural light; not animated, not a drawing' },
  { id: 'otro', label: '✏️ Otro estilo', en: '' },
] as const;
export type EstiloId = (typeof ESTILOS)[number]['id'];
/** El estilo en inglés; con "otro" va lo que escribió la persona (o el de su imagen de referencia). */
export function estiloEn(id: string, libre = ''): string {
  if (id === 'otro') return libre.trim() ? `Art style: ${libre.trim()}` : 'Animated art style';
  return (ESTILOS.find((e) => e.id === id) ?? ESTILOS[0]).en;
}

/** Imagen de referencia del estilo: se copia el dibujo, no lo que aparece. */
const soloEstilo = (etiqueta: string) => `${etiqueta} is only the art style reference: copy its drawing style, colors, shading and proportions, but do not copy its characters, objects or text`;

/** Reglas que van en todos los pedidos. */
const REGLAS = 'Original characters, not from any existing anime, game or franchise. All characters are adults. No nudity, no gore.';

export function promptPersonaje(p: { nombre: string; descripcion: string }, estilo: string, libre = '', conEstiloRef = false): string {
  const base = 'Single character, waist-up, facing the camera, neutral expression, plain light background, even lighting, no text, no watermark.';
  if (!conEstiloRef) return `${estiloEn(estilo, libre)}. Character design of one original adult character: ${p.descripcion.trim()}. ${base} ${REGLAS}`;
  // Con foto de estilo: primero quién es (la descripción manda) y la foto solo dice cómo dibujarlo.
  const extra = libre.trim() ? ` ${estiloEn(estilo, libre)}.` : '';
  return `Draw a completely NEW original adult character following this description exactly: ${p.descripcion.trim()}. Use reference image 1 ONLY to copy its drawing style: line work, shading, color palette treatment, level of detail and proportions.${extra} The new character must NOT look like anyone in the reference image: different face, hair, eyes and clothes, only as described. Do not copy its characters, poses, objects, background or text. ${base} ${REGLAS}`;
}

/** ¿El texto de la acción ya trae diálogo? (una línea "DIÁLOGO: …" o frases entre comillas). */
export function traeDialogo(accion: string): boolean {
  if (/["“«][^"”»]{2,}["”»]/.test(accion)) return true;
  return [...accion.matchAll(/di[áa]logo\s*:\s*([^\n]*)/gi)].some((m) => m[1].trim() !== '' && !/^["']?\s*(sin di[áa]logo|ninguno|nadie habla|no hay)/i.test(m[1].trim()));
}

/**
 * Un plano que dice "Personaje A / Personaje B" sin que ningún personaje se
 * llame así: A es el primero elegido y B el segundo.
 */
function letras(accion: string, ps: Personaje[], etiqueta: (i: number) => string): string {
  return ['A', 'B', 'C', 'D'].map((l, i) => {
    const nombre = `personaje ${l.toLowerCase()}`;
    const usa = new RegExp(`${nombre}(?![a-záéíóúñ])`, 'i').test(accion);
    return usa && ps[i] && !ps.some((p) => p.nombre.trim().toLowerCase() === nombre) ? `Personaje ${l} is ${etiqueta(i)}. ` : '';
  }).join('').trim();
}

/** "@image_1 is Lía: …" en el mismo orden que las imágenes que se mandan. */
function quienEsQuien(ps: Personaje[], etiqueta: (i: number) => string): string {
  return ps.map((p, i) => `${etiqueta(i)} is ${p.nombre}: keep exactly the same face, hair and clothes`).join('. ');
}

export function promptImagen(escena: string, ps: Personaje[], estilo: string, libre = '', conEstiloRef = false): string {
  const refs = (ps.length ? `${quienEsQuien(ps, (i) => `Reference image ${i + 1}`)}. ` : '')
    + (conEstiloRef ? `${soloEstilo(`Reference image ${ps.length + 1}`)}. ` : '');
  return `${estiloEn(estilo, libre)}. ${refs}Scene: ${escena.trim()}. No text, no watermark. ${REGLAS}`;
}

export type Linea = { quien: string; linea: string };

export function promptVideo(o: { accion: string; dialogo?: Linea[]; personajes: Personaje[]; estilo: string; libre?: string; conEstiloRef?: boolean; conReferencias: boolean }): string {
  const { accion, dialogo = [], personajes, estilo, libre = '', conEstiloRef = false, conReferencias } = o;
  const partes = [`${estiloEn(estilo, libre)}.`];
  if (conReferencias && personajes.length) {
    partes.push(`${quienEsQuien(personajes, (i) => `@image_${i + 1}`)}.`);
    const mapa = letras(accion, personajes, (i) => `@image_${i + 1}`);
    if (mapa) partes.push(mapa);
  }
  if (conReferencias && conEstiloRef) partes.push(`${soloEstilo(`@image_${personajes.length + 1}`)}.`);
  partes.push(`Action: ${accion.trim()}`);
  const lineas = dialogo.filter((d) => d.linea.trim());
  if (lineas.length) {
    partes.push(`Dialogue, spoken in neutral Latin American Spanish, in this order: ${lineas.map((d) => `${d.quien || 'Narrator'} says: "${d.linea.trim()}"`).join(' then ')}`);
  } else if (traeDialogo(accion)) {
    partes.push('Speak only the dialogue written in the action, in neutral Latin American Spanish.');
  } else {
    partes.push('No dialogue: mouths closed, no lip movement.');
  }
  partes.push('Natural ambient sound and effects, no music. No subtitles, no on-screen text.');
  partes.push(REGLAS);
  return partes.join('\n');
}

/* ---------- Novela ---------- */

export type EscenaNovela = {
  titulo: string;
  /** Qué se ve, en español (la persona lo corrige antes de crear). */
  accion: string;
  /** ids de los personajes que aparecen. */
  personajes: string[];
  dialogo: Linea[];
  dur: number;
};

export function pedidoGuion(idea: string, personajes: Personaje[], escenas: number): string {
  return [
    `Sos guionista de novelas cortas de anime para redes (video vertical). Escribí UN episodio de ${escenas} escenas con esta idea: "${idea.trim()}".`,
    `Personajes disponibles (usá solo estos nombres, escritos igual):`,
    ...personajes.map((p) => `- ${p.nombre}: ${p.descripcion}`),
    'Reglas:',
    '- Español neutro (sin voseo ni modismos).',
    '- Si la idea es cómica, contala con gestos y reacciones ("dialogo" vacío) y terminá con un remate inesperado.',
    '- La primera escena engancha en los primeros 3 segundos y la última deja intriga para el próximo episodio.',
    '- Cada escena es una sola toma de 5 a 10 segundos, con como máximo 2 personajes y 2 frases cortas (una frase de hasta 8 palabras).',
    '- "accion": qué se ve (lugar, plano, gesto, cámara), concreto, sin diálogo.',
    '- Sin sangre explícita ni desnudos. Personajes adultos. Nada de series o personajes que ya existen.',
  ].join('\n');
}

export function limpiarGuion(datos: unknown, personajes: Personaje[]): { titulo: string; escenas: EscenaNovela[] } {
  const d = (datos ?? {}) as { titulo?: unknown; escenas?: unknown };
  const txt = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const porNombre = new Map(personajes.map((p) => [p.nombre.toLowerCase(), p]));
  const escenas = (Array.isArray(d.escenas) ? d.escenas : []).slice(0, 12).map((x, i) => {
    const e = (x ?? {}) as { titulo?: unknown; accion?: unknown; personajes?: unknown; dialogo?: unknown; duracion?: unknown };
    const ids = (Array.isArray(e.personajes) ? e.personajes : [])
      .map((n) => porNombre.get(String(n).trim().toLowerCase())?.id)
      .filter((v): v is string => !!v);
    const dialogo = (Array.isArray(e.dialogo) ? e.dialogo : []).slice(0, 2).map((l) => {
      const y = (l ?? {}) as { quien?: unknown; linea?: unknown };
      return { quien: txt(y.quien, 40), linea: txt(y.linea, 160) };
    }).filter((l) => l.linea);
    const dur = Number(e.duracion) || 8;
    return {
      titulo: txt(e.titulo, 60) || `Escena ${i + 1}`,
      accion: txt(e.accion, 800),
      personajes: [...new Set(ids)].slice(0, 4),
      dialogo,
      dur: DURACIONES.reduce((a, b) => (Math.abs(b - dur) < Math.abs(a - dur) ? b : a)),
    };
  }).filter((e) => e.accion);
  return { titulo: txt(d.titulo, 80) || 'Episodio', escenas };
}
