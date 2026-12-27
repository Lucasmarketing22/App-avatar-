'use client';

import Image from 'next/image';
import { useCallback, useEffect, useRef, useState } from 'react';

import { duracionArchivo, esperarTarea, subirAMotion, subirImagen } from '@/lib/cliente/video';
import {
  CREDITOS_IMAGEN, DURACIONES, ESTILOS, KLING45_SEG, MAX_ACCION, MAX_PARTE, MAX_VIDEO_REF, WAN_SEG,
  type Calidad, type CalidadConv, type EscenaNovela, type EstiloId, type Linea, type Personaje,
} from '@/lib/estudio/anime';

const fmt = (n: number) => Math.round(n).toLocaleString('es-AR');
const usd = (n: number) => `US$ ${(n * 0.005).toFixed(2).replace('.', ',')}`;
const costoTxt = (creditos: number) => `≈ ${fmt(creditos)} créditos (${usd(creditos)})`;
const SIN_LINEAS = (): Linea[] => [{ quien: '', linea: '' }, { quien: '', linea: '' }];

type Escena = EscenaNovela & { uid: string };

/** Lo que se recuerda en este dispositivo (incluye lo que se está creando, para no perderlo al cerrar). */
type Estado = {
  seccion: 'escena' | 'novela' | 'convertir';
  /** "Video a anime": las partes del video subido y cómo redibujarlas. */
  partes: { url: string; dur: number }[];
  quien: string[];
  sonido: 'original' | 'nuevo';
  calidadConv: CalidadConv;
  convertido: string;
  estilo: EstiloId;
  /** Con "Otro estilo": cómo es y/o una imagen de referencia. */
  estiloLibre: string;
  estiloImagen: string;
  calidad: Calidad;
  /** Vertical (9:16) u horizontal (16:9), para imágenes y videos. */
  formato: '9:16' | '16:9';
  /** Casilleros A, B, C, D: el personaje guardado de cada uno ('' = vacío) y lo que se está armando. */
  casilleros: string[];
  borradores: { nombre: string; descripcion: string }[];
  /** Cuántos casilleros se muestran (2 a 4). */
  cuantos: number;
  /** Escena suelta. */
  accion: string;
  dialogo: Linea[];
  dur: number;
  /** Novela. */
  idea: string;
  cuantas: number;
  titulo: string;
  escenas: Escena[];
  /** Por clave ('personaje:0', 'imagen', 'video', 'escena:<uid>'): la tarea en curso y el resultado. */
  pendientes: Record<string, string>;
  hechas: Record<string, string>;
  episodio: string;
};
const VACIO: Estado = {
  seccion: 'escena', partes: [], quien: ['', ''], sonido: 'original', calidadConv: '720p', convertido: '', estilo: 'cine', estiloLibre: '', estiloImagen: '', calidad: '480p', formato: '9:16',
  casilleros: ['', '', '', ''], borradores: [], cuantos: 2,
  accion: '', dialogo: SIN_LINEAS(), dur: 8,
  idea: '', cuantas: 6, titulo: '', escenas: [], pendientes: {}, hechas: {}, episodio: '',
};
const CLAVE = 'musa-anime-v1';

const LETRAS = ['A', 'B', 'C', 'D'];

/** El video solo acepta JPG o PNG de 300 px o más: las WEBP se convierten en el celular. */
async function comoJpg(file: File): Promise<File> {
  const img = await createImageBitmap(file).catch(() => null);
  if (!img) return file;
  if (Math.min(img.width, img.height) < 300) throw new Error('La foto es muy chica: usá una de 300 píxeles o más de cada lado.');
  if (file.type !== 'image/webp') return file;
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  c.getContext('2d')?.drawImage(img, 0, 0);
  const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', 0.92));
  return blob ? new File([blob], 'personaje.jpg', { type: 'image/jpeg' }) : file;
}

const sinClave = <T,>(o: Record<string, T>, k: string) => Object.fromEntries(Object.entries(o).filter(([x]) => x !== k));

export default function Anime(p: {
  onImagen: (c: { url: string; prompt: string; refs: string[]; aspect: string; credits?: number }) => void;
  onVideo: (url: string) => void;
  onPublicar: (url: string, tipo: 'foto' | 'video') => void;
  onGuardar: (url: string, tipo: 'foto' | 'video') => void;
  onTrabajo: (msg: string) => void;
  onSaldo: () => void;
}) {
  const [personajes, setPersonajes] = useState<Personaje[]>([]);
  const [cargando, setCargando] = useState(true);
  const [e, setE] = useState<Estado>(VACIO);
  const [listo, setListo] = useState(false);
  const [enviando, setEnviando] = useState<string[]>([]);
  const [escribiendo, setEscribiendo] = useState(false);
  const [uniendo, setUniendo] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [subiendo, setSubiendo] = useState(false);
  const [subiendoEn, setSubiendoEn] = useState(-1);
  const [preparando, setPreparando] = useState('');
  const [errores, setErrores] = useState<Record<string, string>>({});
  const vivo = useRef(true);
  const siguiendo = useRef(new Set<string>());
  /** Tareas que la persona dejó de esperar: su resultado ya no se muestra acá. */
  const soltadas = useRef(new Set<string>());
  const props = useRef(p);
  props.current = p;
  const formatoRef = useRef<string>('9:16');
  formatoRef.current = e.formato;
  useEffect(() => { vivo.current = true; return () => { vivo.current = false; }; }, []);

  const set = (x: Partial<Estado>) => setE((v) => ({ ...v, ...x }));
  const falla = (k: string, m: string) => setErrores((v) => ({ ...v, [k]: m }));

  useEffect(() => {
    try {
      const g = localStorage.getItem(CLAVE);
      if (g) {
        const v = JSON.parse(g) as Partial<Estado> & { elegidos?: string[] };
        const casilleros = v.casilleros ?? LETRAS.map((_, i) => v.elegidos?.[i] ?? '');
        setE({ ...VACIO, ...v, casilleros, cuantos: v.cuantos ?? Math.max(2, casilleros.filter(Boolean).length) });
      }
    } catch { /* */ }
    setListo(true);
    fetch('/api/anime/personajes').then((r) => r.json()).then((d) => setPersonajes(Array.isArray(d.items) ? d.items : [])).catch(() => undefined).finally(() => setCargando(false));
  }, []);
  useEffect(() => { if (listo) { try { localStorage.setItem(CLAVE, JSON.stringify(e)); } catch { /* */ } } }, [e, listo]);

  /** Espera una tarea y deja el resultado en su lugar. */
  const seguir = useCallback(async (k: string, taskId: string) => {
    if (siguiendo.current.has(taskId)) return;
    siguiendo.current.add(taskId);
    try {
      let r: Awaited<ReturnType<typeof esperarTarea>> | null = null;
      for (let vuelta = 0; !r; vuelta++) {
        try { r = await esperarTarea(taskId, () => vivo.current && !soltadas.current.has(taskId)); }
        catch (er) { if (vuelta >= 2 || !(er instanceof Error) || !er.message.startsWith('Tardó demasiado')) throw er; }
      }
      if (soltadas.current.has(taskId)) return;
      setE((v) => ({ ...v, pendientes: sinClave(v.pendientes, k), hechas: { ...v.hechas, [k]: r.url } }));
      if (k === 'imagen' || k.startsWith('personaje')) props.current.onImagen({ url: r.url, prompt: 'Anime', refs: [], aspect: k === 'imagen' ? formatoRef.current : '3:4', credits: r.credits });
      else props.current.onVideo(r.url);
      props.current.onSaldo();
    } catch (er) {
      const m = er instanceof Error ? er.message : 'No se pudo crear.';
      if (m === 'cancelado' || soltadas.current.has(taskId)) return;
      // Si solo tardó mucho, la tarea sigue anotada: se retoma al volver a abrir.
      if (!m.startsWith('Tardó demasiado')) setE((v) => ({ ...v, pendientes: sinClave(v.pendientes, k) }));
      falla(k, m);
    } finally { siguiendo.current.delete(taskId); }
  }, []);

  // Al abrir, retoma lo que había quedado creándose.
  useEffect(() => { if (listo) Object.entries(e.pendientes).forEach(([k, id]) => { void seguir(k, id); }); }, [listo, e.pendientes, seguir]);

  const trabajando = Object.keys(e.pendientes).length + enviando.length;
  const onTrabajo = p.onTrabajo;
  useEffect(() => {
    onTrabajo(uniendo ? '🌸 Anime: uniendo las partes…' : preparando ? '🌸 Anime: preparando tu video…' : escribiendo ? '🌸 Anime: escribiendo el episodio…' : trabajando ? `🌸 Anime: creando ${trabajando === 1 ? '1 cosa' : `${trabajando} cosas`}…` : '');
  }, [trabajando, escribiendo, uniendo, preparando, onTrabajo]);

  const ocupada = (k: string) => !!e.pendientes[k] || enviando.includes(k);

  /** Libera el botón si una creación no termina. No la cancela en Kie. */
  function soltar(k: string) {
    const id = e.pendientes[k];
    if (!id || !window.confirm('¿Dejar de esperar esta creación?\n\nNo se cancela en Kie: si termina después, se cobra igual y aparece en la Galería.')) return;
    soltadas.current.add(id);
    falla(k, '');
    setE((v) => ({ ...v, pendientes: sinClave(v.pendientes, k) }));
  }

  async function pedir(k: string, cuerpo: Record<string, unknown>) {
    if (ocupada(k)) return;
    falla(k, ''); setEnviando((l) => [...l, k]);
    setE((v) => ({ ...v, hechas: sinClave(v.hechas, k) }));
    try {
      const res = await fetch('/api/anime/crear', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ estilo: e.estilo, estiloLibre: e.estiloLibre, estiloImagen: e.estiloImagen, calidad: e.calidad, aspect: e.formato, ...cuerpo }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.taskId) throw new Error(d.error ?? 'No se pudo crear.');
      setE((v) => ({ ...v, pendientes: { ...v.pendientes, [k]: d.taskId as string } }));
    } catch (er) {
      falla(k, er instanceof Error ? er.message : 'No se pudo crear.');
    } finally { setEnviando((l) => l.filter((x) => x !== k)); }
  }

  const confirmar = (que: string, creditos: number) => window.confirm(`Crear ${que}.\n\nCuesta ${costoTxt(creditos)} en tu cuenta de Kie.\n\n¿Seguimos?`);
  const costoVideo = (dur: number) => dur * KLING45_SEG[e.calidad];

  async function subirEstilo(ev: React.ChangeEvent<HTMLInputElement>) {
    const file = ev.target.files?.[0]; ev.target.value = '';
    if (!file) return;
    setSubiendo(true); falla('estilo', '');
    try {
      const url = await subirImagen(file, 'refs');
      // La foto manda: el estilo pasa a "Otro", así los videos salen igual que el personaje.
      set({ estilo: 'otro', estiloImagen: url });
    } catch (er) {
      falla('estilo', er instanceof Error ? er.message : 'No se pudo subir la imagen.');
    } finally { setSubiendo(false); }
  }

  /* ---------- Personajes ---------- */

  const borrador = (i: number) => e.borradores[i] ?? { nombre: `Personaje ${LETRAS[i]}`, descripcion: '' };
  const cambiarBorrador = (i: number, x: Partial<{ nombre: string; descripcion: string }>) => setE((v) => {
    const borradores = LETRAS.map((l, j) => v.borradores[j] ?? { nombre: `Personaje ${l}`, descripcion: '' });
    borradores[i] = { ...borradores[i], ...x };
    return { ...v, borradores };
  });
  const ponerEn = (i: number, id: string) => setE((v) => ({ ...v, casilleros: LETRAS.map((_, j) => (j === i ? id : v.casilleros[j] === id && id ? '' : v.casilleros[j] ?? '')), cuantos: Math.max(v.cuantos, i + 1) }));

  function crearPersonaje(i: number) {
    if (!confirmar(`la imagen del personaje ${LETRAS[i]}`, CREDITOS_IMAGEN)) return;
    const x = borrador(i);
    void pedir(`personaje:${i}`, { que: 'personaje', nombre: x.nombre, descripcion: x.descripcion });
  }

  async function guardarPersonaje(i: number) {
    const k = `personaje:${i}`;
    const imagen = e.hechas[k];
    const x = borrador(i);
    if (!imagen || guardando) return;
    if (!x.nombre.trim()) { falla(k, 'Poné el nombre del personaje.'); return; }
    setGuardando(true); falla(k, '');
    try {
      const res = await fetch('/api/anime/personajes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nombre: x.nombre, descripcion: x.descripcion, imagen }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.id) throw new Error(d.error ?? 'No se pudo guardar.');
      setPersonajes((l) => [d as Personaje, ...l]);
      ponerEn(i, d.id as string);
      setE((v) => ({ ...v, hechas: sinClave(v.hechas, k) }));
    } catch (er) {
      falla(k, er instanceof Error ? er.message : 'No se pudo guardar.');
    } finally { setGuardando(false); }
  }

  async function subirPersonaje(i: number, ev: React.ChangeEvent<HTMLInputElement>) {
    const file = ev.target.files?.[0]; ev.target.value = '';
    const k = `personaje:${i}`;
    if (!file || guardando) return;
    const x = borrador(i);
    setGuardando(true); setSubiendoEn(i); falla(k, '');
    try {
      const url = await subirImagen(await comoJpg(file), 'refs');
      const res = await fetch('/api/anime/personajes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nombre: x.nombre.trim() || `Personaje ${LETRAS[i]}`, descripcion: x.descripcion, imagen: url }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.id) throw new Error(d.error ?? 'No se pudo guardar.');
      setPersonajes((l) => [d as Personaje, ...l]);
      ponerEn(i, d.id as string);
    } catch (er) {
      falla(k, er instanceof Error ? er.message : 'No se pudo subir la foto.');
    } finally { setGuardando(false); setSubiendoEn(-1); }
  }

  async function borrarPersonaje(x: Personaje) {
    if (!window.confirm(`¿Borrar a ${x.nombre} para siempre?`)) return;
    await fetch(`/api/anime/personajes?id=${encodeURIComponent(x.id)}`, { method: 'DELETE' }).catch(() => undefined);
    setPersonajes((l) => l.filter((y) => y.id !== x.id));
    setE((v) => ({ ...v, casilleros: v.casilleros.map((id) => (id === x.id ? '' : id)) }));
  }

  const alternar = (l: string[], id: string) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id].slice(-4));
  const enCasillero = (i: number) => personajes.find((x) => x.id === e.casilleros[i]);
  /** Los que aparecen en la escena, en orden A, B, C, D. */
  const elegidos = LETRAS.map((_, i) => enCasillero(i)?.id).filter((id): id is string => !!id);
  const sueltos = personajes.filter((x) => !elegidos.includes(x.id));

  /* ---------- Novela ---------- */

  async function escribir() {
    if (escribiendo) return;
    if (e.escenas.some((x) => e.hechas[`escena:${x.uid}`] || e.pendientes[`escena:${x.uid}`]) && !window.confirm('Ya hay escenas creadas. Si escribís otro episodio se reemplazan (los videos quedan en la Galería). ¿Seguimos?')) return;
    setEscribiendo(true); falla('guion', '');
    try {
      const res = await fetch('/api/anime/guion', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idea: e.idea, personajes: elegidos, escenas: e.cuantas }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !Array.isArray(d.escenas)) throw new Error(d.error ?? 'No se pudo escribir el episodio.');
      const escenas: Escena[] = (d.escenas as EscenaNovela[]).map((x) => ({ ...x, uid: Math.random().toString(36).slice(2, 10) }));
      setE((v) => ({ ...v, titulo: String(d.titulo ?? ''), escenas, episodio: '' }));
      p.onSaldo();
    } catch (er) {
      falla('guion', er instanceof Error ? er.message : 'No se pudo escribir el episodio.');
    } finally { if (vivo.current) setEscribiendo(false); }
  }

  const cambiarEscena = (uid: string, x: Partial<Escena>) => setE((v) => ({ ...v, escenas: v.escenas.map((s) => (s.uid === uid ? { ...s, ...x } : s)) }));
  const pedidoEscena = (s: Escena) => ({ que: 'video', accion: s.accion, personajes: s.personajes, dialogo: s.dialogo, dur: s.dur });

  function crearEscenas(cuales: Escena[]) {
    if (!cuales.length) return;
    const total = cuales.reduce((n, s) => n + costoVideo(s.dur), 0);
    if (!confirmar(cuales.length === 1 ? `la escena "${cuales[0].titulo}"` : `${cuales.length} escenas`, total)) return;
    set({ episodio: '' });
    cuales.forEach((s) => { void pedir(`escena:${s.uid}`, pedidoEscena(s)); });
  }

  const listas = e.escenas.map((s) => e.hechas[`escena:${s.uid}`]).filter((u): u is string => !!u);
  const faltan = e.escenas.filter((s) => !e.hechas[`escena:${s.uid}`] && !ocupada(`escena:${s.uid}`));

  async function unir() {
    if (uniendo || listas.length < 2) return;
    if (listas.length < e.escenas.length && !window.confirm(`Hay ${e.escenas.length - listas.length} escenas sin crear. ¿Unir solo las ${listas.length} listas?`)) return;
    setUniendo(true); falla('unir', '');
    try {
      const res = await fetch('/api/anime/unir', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ urls: listas }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.url) throw new Error(d.error ?? 'No se pudieron unir las escenas.');
      set({ episodio: d.url as string });
      p.onVideo(d.url as string);
    } catch (er) {
      falla('unir', er instanceof Error ? er.message : 'No se pudieron unir las escenas.');
    } finally { if (vivo.current) setUniendo(false); }
  }

  /* ---------- Video a anime ---------- */

  async function subirReferencia(ev: React.ChangeEvent<HTMLInputElement>) {
    const file = ev.target.files?.[0]; ev.target.value = '';
    if (!file || preparando) return;
    falla('conv', '');
    try {
      setPreparando('Revisando el video…');
      const dur = await duracionArchivo(file);
      if (dur > MAX_VIDEO_REF + 0.5) throw new Error(`El video puede durar hasta ${MAX_VIDEO_REF} segundos (este dura ${Math.round(dur)}). Recortalo y volvé a subirlo.`);
      if (file.size > 100 * 1024 * 1024) throw new Error('El video pesa más de 100 MB.');
      setPreparando('Subiendo el video…');
      const url = await subirAMotion(file, 'anime', (pct) => setPreparando(`Subiendo el video… ${pct}%`));
      setPreparando('Preparando las partes…');
      const res = await fetch('/api/anime/convertir', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !Array.isArray(d.partes)) throw new Error(d.error ?? 'No se pudo preparar el video.');
      // Video nuevo: se borra lo del anterior.
      Object.entries(e.pendientes).forEach(([k, id]) => { if (k.startsWith('conv:')) soltadas.current.add(id); });
      const limpiar = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).filter(([k]) => !k.startsWith('conv:')));
      setErrores({});
      setE((v) => ({ ...v, partes: d.partes, convertido: '', pendientes: limpiar(v.pendientes), hechas: limpiar(v.hechas) }));
    } catch (er) {
      falla('conv', er instanceof Error ? er.message : 'No se pudo subir el video.');
    } finally { if (vivo.current) setPreparando(''); }
  }

  const costoParte = (dur: number) => dur * WAN_SEG[e.calidadConv];
  const convertidas = e.partes.map((_, i) => e.hechas[`conv:${i}`]).filter((u): u is string => !!u);
  const porConvertir = e.partes.map((x, i) => ({ ...x, i })).filter((x) => !e.hechas[`conv:${x.i}`] && !ocupada(`conv:${x.i}`));

  function convertir(cuales: { url: string; dur: number; i: number }[]) {
    if (!cuales.length) return;
    const total = cuales.reduce((n, x) => n + costoParte(x.dur), 0);
    if (!confirmar(cuales.length === 1 ? 'el video en anime' : `${cuales.length} partes en anime`, total)) return;
    set({ convertido: '' });
    cuales.forEach((x) => { void pedir(`conv:${x.i}`, { que: 'convertir', parte: x.url, segundos: x.dur, calidad: e.calidadConv, personajes: elegidos.slice(0, 2), quien: e.quien, sonido: e.sonido }); });
  }

  async function unirConvertido() {
    if (uniendo || convertidas.length < 2) return;
    setUniendo(true); falla('unirconv', '');
    try {
      const res = await fetch('/api/anime/unir', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ urls: convertidas }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.url) throw new Error(d.error ?? 'No se pudieron unir las partes.');
      set({ convertido: d.url as string });
      p.onVideo(d.url as string);
    } catch (er) {
      falla('unirconv', er instanceof Error ? er.message : 'No se pudieron unir las partes.');
    } finally { if (vivo.current) setUniendo(false); }
  }

  /* ---------- Pantalla ---------- */

  const error = (k: string) => (
    <>
      {e.pendientes[k] ? <button className="btn-ghost" style={{ width: '100%', marginTop: 8 }} onClick={() => soltar(k)}>✋ Dejar de esperar</button> : null}
      {errores[k] ? <p className="errbox" style={{ marginTop: 8 }}>{errores[k]}</p> : null}
    </>
  );

  const video = (url: string) => (
    <div style={{ marginTop: 10 }}>
      <video src={url} controls playsInline preload="metadata" style={{ width: '100%', maxHeight: 440, borderRadius: 12, background: '#000' }} />
      <div className="vr-fila">
        <button className="btn-soft" style={{ flex: 1 }} onClick={() => p.onGuardar(url, 'video')}>⬇ Guardar</button>
        <button className="btn-soft" style={{ flex: 1 }} onClick={() => p.onPublicar(url, 'video')}>📤 Publicar</button>
      </div>
    </div>
  );

  const quienes = (sel: string[], onSel: (ids: string[]) => void) => (
    <div className="lz-chips">
      {personajes.map((x) => <button key={x.id} className={`opt ${sel.includes(x.id) ? 'on' : ''}`} onClick={() => onSel(alternar(sel, x.id))}>{x.nombre}{sel.includes(x.id) ? ` · ${'ABCD'[sel.indexOf(x.id)] ?? ''}` : ''}</button>)}
    </div>
  );

  const lineas = (dialogo: Linea[], onDialogo: (d: Linea[]) => void) => (
    <>
      {[0, 1].map((i) => {
        const l = dialogo[i] ?? { quien: '', linea: '' };
        const cambiar = (x: Partial<Linea>) => { const d = [dialogo[0] ?? { quien: '', linea: '' }, dialogo[1] ?? { quien: '', linea: '' }]; d[i] = { ...l, ...x }; onDialogo(d); };
        return (
          <div key={i} style={{ display: 'flex', gap: 6, marginTop: 6 }}>
            <input className="input" style={{ width: 96, flex: 'none' }} placeholder="Quién" maxLength={40} value={l.quien} onChange={(ev) => cambiar({ quien: ev.target.value })} />
            <input className="input" style={{ flex: 1, minWidth: 0 }} placeholder={i === 0 ? 'Qué dice (opcional)' : 'Segunda frase (opcional)'} maxLength={160} value={l.linea} onChange={(ev) => cambiar({ linea: ev.target.value })} />
          </div>
        );
      })}
    </>
  );

  const duraciones = (dur: number, onDur: (d: number) => void) => (
    <div className="lz-chips">
      {DURACIONES.map((d) => <button key={d} className={`opt ${dur === d ? 'on' : ''}`} onClick={() => onDur(d)}>{d} s</button>)}
    </div>
  );

  const formatos = (
    <div className="lz-chips">
      <button className={`opt ${e.formato === '9:16' ? 'on' : ''}`} onClick={() => set({ formato: '9:16' })}>📱 Vertical 9:16</button>
      <button className={`opt ${e.formato === '16:9' ? 'on' : ''}`} onClick={() => set({ formato: '16:9' })}>🖥️ Horizontal 16:9</button>
    </div>
  );

  return (
    <div className="vr">
      <p className="sub" style={{ marginTop: 0 }}>Creá tus propios personajes de anime, imágenes, videos con voz y episodios de novela. Todo se cobra en tu cuenta de Kie.</p>

      <div className="panel vr-paso">
        <div className="vr-tit"><span className="vr-n">1</span> Estilo y calidad</div>
        <div className="lz-chips">
          {ESTILOS.map((x) => <button key={x.id} className={`opt ${e.estilo === x.id ? 'on' : ''}`} onClick={() => set({ estilo: x.id })}>{x.label}</button>)}
        </div>
        {e.estilo === 'otro' ? (
          <textarea className="textarea" rows={2} maxLength={300} placeholder="Cómo es el estilo (opcional si subís una foto). Ej: caricatura 3D, ojos grandes, colores cálidos" value={e.estiloLibre} onChange={(ev) => set({ estiloLibre: ev.target.value })} />
        ) : null}
        <div className="vr-fila">
          {e.estilo === 'otro' && e.estiloImagen ? <span className="vr-th"><Image src={e.estiloImagen} alt="Foto de referencia del estilo" fill sizes="54px" /></span> : null}
          <label className="btn-soft vr-lbl" style={{ flex: 1, padding: '10px 12px' }}>
            <input type="file" accept="image/png,image/jpeg,image/webp" style={{ display: 'none' }} disabled={subiendo} onChange={subirEstilo} />
            {subiendo ? 'Subiendo…' : e.estilo === 'otro' && e.estiloImagen ? '🔄 Cambiar la foto de estilo' : '📷 Copiar el estilo de una foto'}
          </label>
          {e.estilo === 'otro' && e.estiloImagen ? <button className="btn-ghost" onClick={() => set({ estiloImagen: '', ...(e.estiloLibre.trim() ? {} : { estilo: 'cine' as EstiloId }) })}>Quitar</button> : null}
        </div>
        <p className="vr-nota">De la foto se copia solo la forma de dibujar. Los personajes salen según lo que escribas de cada uno.</p>
        {error('estilo')}
        <div className="lz-chips">
          <button className={`opt ${e.calidad === '480p' ? 'on' : ''}`} onClick={() => set({ calidad: '480p' })}>480p · {usd(KLING45_SEG['480p'] * 60)} el minuto</button>
          <button className={`opt ${e.calidad === '1080p' ? 'on' : ''}`} onClick={() => set({ calidad: '1080p' })}>1080p · {usd(KLING45_SEG['1080p'] * 60)} el minuto</button>
        </div>
      </div>

      <div className="panel vr-paso">
        <div className="vr-tit"><span className="vr-n">2</span> Tus personajes</div>
        <p className="vr-nota" style={{ marginTop: 0 }}>Cada recuadro es un personaje distinto. Creá el A y después el B.</p>
        {e.estilo === 'otro' && e.estiloImagen ? <p className="vr-nota">✅ Se dibujan con el estilo de tu foto (arriba).</p> : null}
        {cargando ? <p className="vr-nota">Cargando…</p> : null}
        {LETRAS.slice(0, e.cuantos).map((letra, i) => {
          const guardado = enCasillero(i);
          const k = `personaje:${i}`;
          const x = borrador(i);
          return (
            <div key={letra} className="an-casillero">
              <div className="an-letra">Personaje {letra}{guardado ? ' ✅' : ''}</div>
              {guardado ? (
                <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                  <div className="vr-big" style={{ width: 90, flex: 'none', aspectRatio: '3 / 4' }}><Image src={guardado.imagen} alt={guardado.nombre} fill sizes="90px" /></div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <b>{guardado.nombre}</b>
                    <div className="vr-nota">{guardado.descripcion}</div>
                    <div className="vr-fila">
                      <button className="btn-soft" onClick={() => ponerEn(i, '')}>Cambiar</button>
                      <button className="btn-ghost" onClick={() => borrarPersonaje(guardado)}>🗑 Borrar</button>
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  {sueltos.length ? (
                    <>
                      <div className="vr-nota" style={{ marginTop: 0 }}>Usar uno guardado:</div>
                      <div className="lz-chips">{sueltos.map((y) => <button key={y.id} className="opt" onClick={() => ponerEn(i, y.id)}>{y.nombre}</button>)}</div>
                      <div className="vr-nota">O creá uno nuevo:</div>
                    </>
                  ) : null}
                  <label className="btn-soft vr-lbl" style={{ display: 'block', padding: '12px', marginBottom: 8, textAlign: 'center' }}>
                    <input type="file" accept="image/png,image/jpeg,image/webp" style={{ display: 'none' }} disabled={guardando || ocupada(k)} onChange={(ev) => subirPersonaje(i, ev)} />
                    {subiendoEn === i ? 'Subiendo…' : `📷 Subir foto del personaje ${letra} (gratis)`}
                  </label>
                  <div className="vr-nota" style={{ marginTop: 0, marginBottom: 8 }}>O crealo con la IA:</div>
                  <input className="input" style={{ width: '100%' }} aria-label={`Nombre del personaje ${letra}`} maxLength={40} value={x.nombre} onChange={(ev) => cambiarBorrador(i, { nombre: ev.target.value })} />
                  <textarea className="textarea" rows={3} style={{ marginTop: 6 }} maxLength={2000} aria-label={`Cómo es el personaje ${letra}`} placeholder={`Cómo es el personaje ${letra}: edad (adulto), pelo, ojos, ropa, algo que lo distinga`} value={x.descripcion} onChange={(ev) => cambiarBorrador(i, { descripcion: ev.target.value })} />
                  <button className={`btn-grad ${ocupada(k) ? 'busy' : ''}`} style={{ width: '100%', marginTop: 8 }} disabled={!x.descripcion.trim() || ocupada(k)} onClick={() => crearPersonaje(i)}>
                    {ocupada(k) ? 'Dibujando…' : `🎨 Crear personaje ${letra} · ${usd(CREDITOS_IMAGEN)}`}
                  </button>
                  {e.hechas[k] ? (
                    <div style={{ marginTop: 10, textAlign: 'center' }}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={e.hechas[k]} alt={`Personaje ${letra} creado`} style={{ maxWidth: '100%', maxHeight: 360, borderRadius: 12 }} />
                      <button className="btn-grad" style={{ width: '100%', marginTop: 8 }} disabled={guardando} onClick={() => guardarPersonaje(i)}>{guardando ? 'Guardando…' : `💾 Guardar personaje ${letra}`}</button>
                    </div>
                  ) : null}
                  {error(k)}
                </>
              )}
            </div>
          );
        })}
        {e.cuantos < 4 ? <button className="btn-soft" style={{ marginTop: 10 }} onClick={() => set({ cuantos: e.cuantos + 1 })}>＋ Agregar personaje {LETRAS[e.cuantos]}</button> : null}
      </div>

      <div className="panel vr-paso">
        <div className="vr-tit"><span className="vr-n">3</span> Qué querés crear</div>
        <div className="lz-chips">
          <button className={`opt ${e.seccion === 'escena' ? 'on' : ''}`} onClick={() => set({ seccion: 'escena' })}>🖼️ Imagen o video</button>
          <button className={`opt ${e.seccion === 'novela' ? 'on' : ''}`} onClick={() => set({ seccion: 'novela' })}>📖 Novela</button>
          <button className={`opt ${e.seccion === 'convertir' ? 'on' : ''}`} onClick={() => set({ seccion: 'convertir' })}>🎞️ Video a anime</button>
        </div>
        <p className="vr-nota">{elegidos.length
          ? <>Aparecen: <b>{LETRAS.map((l, i) => (enCasillero(i) ? `${l} = ${enCasillero(i)!.nombre}` : '')).filter(Boolean).join(' · ')}</b> (los de los recuadros de arriba).</>
          : 'Sin personajes guardados también podés crear, pero con ellos salen con la misma cara cada vez.'}</p>

        {e.seccion === 'convertir' ? (
          <>
            <p className="vr-nota">Subís un video y sale redibujado, con los mismos movimientos y cámara. Si elegiste Personaje A y B arriba, reemplazan a las personas del video.</p>
            <label className="btn-soft vr-lbl" style={{ display: 'block', padding: '12px', marginTop: 8, textAlign: 'center' }}>
              <input type="file" accept="video/mp4,video/quicktime,video/webm" style={{ display: 'none' }} disabled={!!preparando} onChange={subirReferencia} />
              {preparando || (e.partes.length ? '🔄 Subir otro video' : `⬆ Subir video (hasta ${MAX_VIDEO_REF} segundos)`)}
            </label>
            {error('conv')}
            <p className="vr-nota">Usá videos tuyos o con permiso: el resultado es el mismo video redibujado.</p>
            {e.partes.length ? (
              <>
                {elegidos.slice(0, 2).map((id, i) => (
                  <label key={id} className="vr-tit chico" style={{ display: 'block' }}>En tu video, ¿quién es {personajes.find((x) => x.id === id)?.nombre}?
                    <input className="input" style={{ width: '100%', marginTop: 4 }} maxLength={120} placeholder={i === 0 ? 'Ej: el de remera blanca (o dejalo vacío: el de la izquierda)' : 'Ej: el de negro (o dejalo vacío: el de la derecha)'} value={e.quien[i] ?? ''}
                      onChange={(ev) => set({ quien: [0, 1].map((j) => (j === i ? ev.target.value : e.quien[j] ?? '')) })} />
                  </label>
                ))}
                <label className="vr-tit chico">Calidad</label>
                <div className="lz-chips">
                  <button className={`opt ${e.calidadConv === '720p' ? 'on' : ''}`} onClick={() => set({ calidadConv: '720p' })}>720p</button>
                  <button className={`opt ${e.calidadConv === '1080p' ? 'on' : ''}`} onClick={() => set({ calidadConv: '1080p' })}>1080p</button>
                </div>
                <label className="vr-tit chico">Sonido</label>
                <div className="lz-chips">
                  <button className={`opt ${e.sonido === 'original' ? 'on' : ''}`} onClick={() => set({ sonido: 'original' })}>El del video</button>
                  <button className={`opt ${e.sonido === 'nuevo' ? 'on' : ''}`} onClick={() => set({ sonido: 'nuevo' })}>Nuevo (lo hace la IA)</button>
                </div>
                {e.partes.length > 1 ? <p className="vr-nota">El video se hace en {e.partes.length} partes de hasta {MAX_PARTE} segundos y después se unen.</p> : null}
                {e.partes.map((x, i) => {
                  const k = `conv:${i}`;
                  return (
                    <div key={x.url} className="an-casillero">
                      <div className="an-letra">{e.partes.length > 1 ? `Parte ${i + 1}` : 'Tu video'} · {Math.round(x.dur)} s{e.hechas[k] ? ' ✅' : ''}</div>
                      <button className={`btn-soft ${ocupada(k) ? 'busy' : ''}`} style={{ width: '100%', padding: '10px 12px' }} disabled={ocupada(k)} onClick={() => convertir([{ ...x, i }])}>
                        {ocupada(k) ? 'Redibujando (tarda unos minutos)…' : `${e.hechas[k] ? '🔄 Volver a hacer' : '🎨 Pasar a anime'} · ${usd(costoParte(x.dur))}`}
                      </button>
                      {e.hechas[k] ? video(e.hechas[k]) : null}
                      {error(k)}
                    </div>
                  );
                })}
                {porConvertir.length > 1 ? <button className="btn-grad shine" style={{ width: '100%', marginTop: 12 }} onClick={() => convertir(porConvertir)}>🎨 Pasar las {porConvertir.length} partes · {usd(porConvertir.reduce((n, x) => n + costoParte(x.dur), 0))}</button> : null}
                {e.partes.length > 1 ? (
                  <button className={`btn-grad ${uniendo ? 'busy' : ''}`} style={{ width: '100%', marginTop: 10 }} disabled={convertidas.length < e.partes.length || uniendo} onClick={unirConvertido}>
                    {uniendo ? 'Uniendo…' : '🎞️ Unir las partes (sin costo)'}
                  </button>
                ) : null}
                {error('unirconv')}
                {e.convertido ? video(e.convertido) : null}
                <p className="vr-nota">⏳ Los videos se borran solos a los 2 días: guardalo antes.</p>
              </>
            ) : null}
          </>
        ) : e.seccion === 'escena' ? (
          <>
            <label className="vr-tit chico">Qué pasa</label>
            <textarea className="textarea" rows={6} maxLength={MAX_ACCION} placeholder="Ej: pelea de espadas al atardecer frente a un templo. También podés pegar un plano completo, toma por toma, con cámara, efectos y sonido." value={e.accion} onChange={(ev) => set({ accion: ev.target.value })} />
            <p className="vr-nota">{e.accion.length.toLocaleString('es-AR')} de {MAX_ACCION.toLocaleString('es-AR')} letras. Si pegás un plano con “Personaje A” y “Personaje B”, A es el primero que elegís y B el segundo.</p>
            <button className={`btn-grad ${ocupada('imagen') ? 'busy' : ''}`} style={{ width: '100%', marginTop: 8 }} disabled={!e.accion.trim() || ocupada('imagen')}
              onClick={() => { if (confirmar('la imagen', CREDITOS_IMAGEN)) void pedir('imagen', { que: 'imagen', accion: e.accion, personajes: elegidos }); }}>
              {ocupada('imagen') ? 'Dibujando…' : `🖼️ Crear imagen · ${usd(CREDITOS_IMAGEN)}`}
            </button>
            {e.hechas.imagen ? (
              <div style={{ marginTop: 10, textAlign: 'center' }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={e.hechas.imagen} alt="Imagen creada" style={{ maxWidth: '100%', maxHeight: 440, borderRadius: 12 }} />
                <div className="vr-fila">
                  <button className="btn-soft" style={{ flex: 1 }} onClick={() => p.onGuardar(e.hechas.imagen, 'foto')}>⬇ Guardar</button>
                  <button className="btn-soft" style={{ flex: 1 }} disabled={ocupada('video')}
                    onClick={() => { if (confirmar('un video animando esta imagen', costoVideo(e.dur))) void pedir('video', { que: 'video', accion: e.accion, dialogo: e.dialogo, dur: e.dur, imagen: e.hechas.imagen }); }}>
                    ▶ Animar esta imagen
                  </button>
                </div>
              </div>
            ) : null}
            {error('imagen')}

            <label className="vr-tit chico">Video: duración</label>
            {duraciones(e.dur, (d) => set({ dur: d }))}
            <label className="vr-tit chico">Formato (video e imagen)</label>
            {formatos}
            <label className="vr-tit chico">Video: diálogo</label>
            {lineas(e.dialogo, (d) => set({ dialogo: d }))}
            <button className={`btn-grad shine ${ocupada('video') ? 'busy' : ''}`} style={{ width: '100%', marginTop: 10 }} disabled={!e.accion.trim() || ocupada('video')}
              onClick={() => { if (confirmar(`un video de ${e.dur} segundos`, costoVideo(e.dur))) void pedir('video', { que: 'video', accion: e.accion, personajes: elegidos, dialogo: e.dialogo, dur: e.dur }); }}>
              {ocupada('video') ? 'Creando video (tarda unos minutos)…' : `🎬 Crear video · ${usd(costoVideo(e.dur))}`}
            </button>
            {e.hechas.video ? video(e.hechas.video) : null}
            {error('video')}
          </>
        ) : (
          <>
            <label className="vr-tit chico">De qué trata el episodio</label>
            <textarea className="textarea" rows={3} maxLength={800} placeholder="Ej: ella encuentra una carta y descubre que su mejor amigo le mintió" value={e.idea} onChange={(ev) => set({ idea: ev.target.value })} />
            <label className="vr-tit chico">Formato</label>
            {formatos}
            <label className="vr-tit chico">Escenas</label>
            <div className="lz-chips">
              {[4, 6, 8, 10].map((n) => <button key={n} className={`opt ${e.cuantas === n ? 'on' : ''}`} onClick={() => set({ cuantas: n })}>{n}</button>)}
            </div>
            <button className={`btn-grad ${escribiendo ? 'busy' : ''}`} style={{ width: '100%', marginTop: 8 }} disabled={!e.idea.trim() || !elegidos.length || escribiendo} onClick={escribir}>
              {escribiendo ? 'Escribiendo…' : e.escenas.length ? '🔄 Escribir otro episodio' : '✍️ Escribir episodio'}
            </button>
            {!elegidos.length ? <p className="vr-nota">Para la novela elegí al menos un personaje guardado.</p> : <p className="vr-nota">El guion cuesta unos pocos créditos (centavos). Los videos se pagan recién cuando los creás.</p>}
            {error('guion')}
          </>
        )}
      </div>

      {e.seccion === 'novela' && e.escenas.length ? (
        <div className="panel vr-paso">
          <div className="vr-tit"><span className="vr-n">4</span> {e.titulo}</div>
          <p className="vr-nota" style={{ marginTop: 0 }}>Leé y corregí cada escena antes de crearla. Todo el episodio: {costoTxt(e.escenas.reduce((n, s) => n + costoVideo(s.dur), 0))}.</p>
          {e.escenas.map((s, i) => {
            const k = `escena:${s.uid}`;
            return (
              <div key={s.uid} style={{ borderTop: '1px solid var(--line)', paddingTop: 10, marginTop: 10 }}>
                <b style={{ fontSize: 14 }}>{i + 1}. {s.titulo}</b>
                <textarea className="textarea" rows={3} style={{ marginTop: 6 }} maxLength={MAX_ACCION} value={s.accion} onChange={(ev) => cambiarEscena(s.uid, { accion: ev.target.value })} />
                {quienes(s.personajes, (ids) => cambiarEscena(s.uid, { personajes: ids }))}
                {lineas(s.dialogo, (d) => cambiarEscena(s.uid, { dialogo: d }))}
                {duraciones(s.dur, (d) => cambiarEscena(s.uid, { dur: d }))}
                <button className={`btn-soft ${ocupada(k) ? 'busy' : ''}`} style={{ width: '100%', marginTop: 8, padding: '10px 12px' }} disabled={ocupada(k) || !s.accion.trim()} onClick={() => crearEscenas([s])}>
                  {ocupada(k) ? 'Creando (tarda unos minutos)…' : `${e.hechas[k] ? '🔄 Volver a crear' : '🎬 Crear esta escena'} · ${usd(costoVideo(s.dur))}`}
                </button>
                {e.hechas[k] ? video(e.hechas[k]) : null}
                {error(k)}
              </div>
            );
          })}
          {faltan.length > 1 ? <button className="btn-grad" style={{ width: '100%', marginTop: 14 }} onClick={() => crearEscenas(faltan)}>🎬 Crear las {faltan.length} que faltan · {usd(faltan.reduce((n, s) => n + costoVideo(s.dur), 0))}</button> : null}
          <button className={`btn-grad shine ${uniendo ? 'busy' : ''}`} style={{ width: '100%', marginTop: 10 }} disabled={listas.length < 2 || uniendo || faltan.length + listas.length < e.escenas.length} onClick={unir}>
            {uniendo ? 'Uniendo…' : '🎞️ Unir el episodio (sin costo)'}
          </button>
          {error('unir')}
          {e.episodio ? video(e.episodio) : null}
          <p className="vr-nota">⏳ Los videos se borran solos a los 2 días: guardá el episodio antes.</p>
        </div>
      ) : null}
    </div>
  );
}
