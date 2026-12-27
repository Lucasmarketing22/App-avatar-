'use client';

import Image from 'next/image';
import { useCallback, useEffect, useRef, useState } from 'react';

import { esperarTarea, subirImagen } from '@/lib/cliente/video';
import {
  CREDITOS_IMAGEN, DURACIONES, ESTILOS, KLING45_SEG, MAX_ACCION,
  type Calidad, type EscenaNovela, type EstiloId, type Linea, type Personaje,
} from '@/lib/estudio/anime';

const fmt = (n: number) => Math.round(n).toLocaleString('es-AR');
const usd = (n: number) => `US$ ${(n * 0.005).toFixed(2).replace('.', ',')}`;
const costoTxt = (creditos: number) => `≈ ${fmt(creditos)} créditos (${usd(creditos)})`;
const SIN_LINEAS = (): Linea[] => [{ quien: '', linea: '' }, { quien: '', linea: '' }];

type Escena = EscenaNovela & { uid: string };

/** Lo que se recuerda en este dispositivo (incluye lo que se está creando, para no perderlo al cerrar). */
type Estado = {
  seccion: 'escena' | 'novela';
  estilo: EstiloId;
  /** Con "Otro estilo": cómo es y/o una imagen de referencia. */
  estiloLibre: string;
  estiloImagen: string;
  calidad: Calidad;
  /** Personaje que se está armando. */
  nombre: string;
  descripcion: string;
  /** Escena suelta. */
  elegidos: string[];
  accion: string;
  dialogo: Linea[];
  dur: number;
  /** Novela. */
  idea: string;
  cuantas: number;
  titulo: string;
  escenas: Escena[];
  /** Por clave ('personaje', 'imagen', 'video', 'escena:<uid>'): la tarea en curso y el resultado. */
  pendientes: Record<string, string>;
  hechas: Record<string, string>;
  episodio: string;
};
const VACIO: Estado = {
  seccion: 'escena', estilo: 'cine', estiloLibre: '', estiloImagen: '', calidad: '480p', nombre: '', descripcion: '',
  elegidos: [], accion: '', dialogo: SIN_LINEAS(), dur: 8,
  idea: '', cuantas: 6, titulo: '', escenas: [], pendientes: {}, hechas: {}, episodio: '',
};
const CLAVE = 'musa-anime-v1';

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
  const [errores, setErrores] = useState<Record<string, string>>({});
  const vivo = useRef(true);
  const siguiendo = useRef(new Set<string>());
  const props = useRef(p);
  props.current = p;
  useEffect(() => { vivo.current = true; return () => { vivo.current = false; }; }, []);

  const set = (x: Partial<Estado>) => setE((v) => ({ ...v, ...x }));
  const falla = (k: string, m: string) => setErrores((v) => ({ ...v, [k]: m }));

  useEffect(() => {
    try { const g = localStorage.getItem(CLAVE); if (g) setE({ ...VACIO, ...JSON.parse(g) }); } catch { /* */ }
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
        try { r = await esperarTarea(taskId, () => vivo.current); }
        catch (er) { if (vuelta >= 2 || !(er instanceof Error) || !er.message.startsWith('Tardó demasiado')) throw er; }
      }
      setE((v) => ({ ...v, pendientes: sinClave(v.pendientes, k), hechas: { ...v.hechas, [k]: r.url } }));
      if (k === 'imagen' || k === 'personaje') props.current.onImagen({ url: r.url, prompt: 'Anime', refs: [], aspect: k === 'personaje' ? '3:4' : '9:16', credits: r.credits });
      else props.current.onVideo(r.url);
      props.current.onSaldo();
    } catch (er) {
      const m = er instanceof Error ? er.message : 'No se pudo crear.';
      if (m === 'cancelado') return;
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
    onTrabajo(uniendo ? '🌸 Anime: uniendo las escenas…' : escribiendo ? '🌸 Anime: escribiendo el episodio…' : trabajando ? `🌸 Anime: creando ${trabajando === 1 ? '1 cosa' : `${trabajando} cosas`}…` : '');
  }, [trabajando, escribiendo, uniendo, onTrabajo]);

  const ocupada = (k: string) => !!e.pendientes[k] || enviando.includes(k);

  async function pedir(k: string, cuerpo: Record<string, unknown>) {
    if (ocupada(k)) return;
    falla(k, ''); setEnviando((l) => [...l, k]);
    setE((v) => ({ ...v, hechas: sinClave(v.hechas, k) }));
    try {
      const res = await fetch('/api/anime/crear', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ estilo: e.estilo, estiloLibre: e.estiloLibre, estiloImagen: e.estiloImagen, calidad: e.calidad, ...cuerpo }) });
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

  function crearPersonaje() {
    if (!confirmar('la imagen del personaje', CREDITOS_IMAGEN)) return;
    void pedir('personaje', { que: 'personaje', nombre: e.nombre, descripcion: e.descripcion });
  }

  async function guardarPersonaje() {
    const imagen = e.hechas.personaje;
    if (!imagen || guardando) return;
    if (!e.nombre.trim()) { falla('personaje', 'Poné el nombre del personaje.'); return; }
    setGuardando(true); falla('personaje', '');
    try {
      const res = await fetch('/api/anime/personajes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nombre: e.nombre, descripcion: e.descripcion, imagen }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.id) throw new Error(d.error ?? 'No se pudo guardar.');
      setPersonajes((l) => [d as Personaje, ...l]);
      setE((v) => ({ ...v, nombre: '', descripcion: '', hechas: sinClave(v.hechas, 'personaje'), elegidos: [...v.elegidos, d.id as string].slice(-4) }));
    } catch (er) {
      falla('personaje', er instanceof Error ? er.message : 'No se pudo guardar.');
    } finally { setGuardando(false); }
  }

  async function borrarPersonaje(x: Personaje) {
    if (!window.confirm(`¿Borrar a ${x.nombre}?`)) return;
    await fetch(`/api/anime/personajes?id=${encodeURIComponent(x.id)}`, { method: 'DELETE' }).catch(() => undefined);
    setPersonajes((l) => l.filter((y) => y.id !== x.id));
    set({ elegidos: e.elegidos.filter((id) => id !== x.id) });
  }

  const alternar = (l: string[], id: string) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id].slice(-4));
  const elegidos = e.elegidos.filter((id) => personajes.some((x) => x.id === id));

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

  /* ---------- Pantalla ---------- */

  const error = (k: string) => (errores[k] ? <p className="errbox" style={{ marginTop: 8 }}>{errores[k]}</p> : null);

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

  return (
    <div className="vr">
      <p className="sub" style={{ marginTop: 0 }}>Creá tus propios personajes de anime, imágenes, videos con voz y episodios de novela. Todo se cobra en tu cuenta de Kie.</p>

      <div className="panel vr-paso">
        <div className="vr-tit"><span className="vr-n">1</span> Estilo y calidad</div>
        <div className="lz-chips">
          {ESTILOS.map((x) => <button key={x.id} className={`opt ${e.estilo === x.id ? 'on' : ''}`} onClick={() => set({ estilo: x.id })}>{x.label}</button>)}
        </div>
        {e.estilo === 'otro' ? (
          <>
            <textarea className="textarea" rows={2} maxLength={300} placeholder="Cómo es el estilo (ej: caricatura 3D, ojos grandes, colores cálidos, como de comedia de pareja)" value={e.estiloLibre} onChange={(ev) => set({ estiloLibre: ev.target.value })} />
            <div className="vr-fila">
              {e.estiloImagen ? <span className="vr-th"><Image src={e.estiloImagen} alt="Referencia de estilo" fill sizes="54px" /></span> : null}
              <label className="btn-soft vr-lbl" style={{ flex: 1, padding: '10px 12px' }}>
                <input type="file" accept="image/png,image/jpeg,image/webp" style={{ display: 'none' }} disabled={subiendo} onChange={subirEstilo} />
                {subiendo ? 'Subiendo…' : e.estiloImagen ? '🔄 Cambiar imagen de estilo' : '⬆ Subir imagen con ese estilo'}
              </label>
              {e.estiloImagen ? <button className="btn-ghost" onClick={() => set({ estiloImagen: '' })}>Quitar</button> : null}
            </div>
            <p className="vr-nota">Sirve una captura de un video que te guste: se copia la forma de dibujar, no los personajes.</p>
            {error('estilo')}
          </>
        ) : null}
        <div className="lz-chips">
          <button className={`opt ${e.calidad === '480p' ? 'on' : ''}`} onClick={() => set({ calidad: '480p' })}>480p · {usd(KLING45_SEG['480p'] * 60)} el minuto</button>
          <button className={`opt ${e.calidad === '1080p' ? 'on' : ''}`} onClick={() => set({ calidad: '1080p' })}>1080p · {usd(KLING45_SEG['1080p'] * 60)} el minuto</button>
        </div>
      </div>

      <div className="panel vr-paso">
        <div className="vr-tit"><span className="vr-n">2</span> Tus personajes</div>
        {cargando ? <p className="vr-nota" style={{ marginTop: 0 }}>Cargando…</p> : null}
        {personajes.length ? (
          <div className="vr-fotos" style={{ marginTop: 0 }}>
            {personajes.map((x) => (
              <div key={x.id}>
                <div className="vr-big" style={{ aspectRatio: '3 / 4' }}>
                  <Image src={x.imagen} alt={x.nombre} fill sizes="200px" />
                  <button className="xbtn" aria-label={`Borrar ${x.nombre}`} onClick={() => borrarPersonaje(x)}>×</button>
                </div>
                <div style={{ fontSize: 12, fontWeight: 700, textAlign: 'center', marginTop: 4 }}>{x.nombre}</div>
              </div>
            ))}
          </div>
        ) : null}
        <label className="vr-tit chico">Nuevo personaje</label>
        <input className="input" style={{ width: '100%' }} placeholder="Nombre (ej: Kaede)" maxLength={40} value={e.nombre} onChange={(ev) => set({ nombre: ev.target.value })} />
        <textarea className="textarea" rows={3} style={{ marginTop: 6 }} maxLength={600} placeholder="Cómo es: edad (adulto), pelo, ojos, ropa, algo que lo distinga" value={e.descripcion} onChange={(ev) => set({ descripcion: ev.target.value })} />
        <div className="vr-fila">
          {e.estilo === 'otro' && e.estiloImagen ? <span className="vr-th"><Image src={e.estiloImagen} alt="Foto de estilo del personaje" fill sizes="54px" /></span> : null}
          <label className="btn-soft vr-lbl" style={{ flex: 1, padding: '10px 12px' }}>
            <input type="file" accept="image/png,image/jpeg,image/webp" style={{ display: 'none' }} disabled={subiendo} onChange={subirEstilo} />
            {subiendo ? 'Subiendo…' : e.estilo === 'otro' && e.estiloImagen ? '🔄 Cambiar foto de estilo' : '📷 Foto de referencia del estilo (opcional)'}
          </label>
          {e.estilo === 'otro' && e.estiloImagen ? <button className="btn-ghost" onClick={() => set({ estiloImagen: '', ...(e.estiloLibre.trim() ? {} : { estilo: 'cine' as EstiloId }) })}>Quitar</button> : null}
        </div>
        <p className="vr-nota">El personaje sale dibujado como en la foto (no copia lo que aparece en ella).</p>
        {error('estilo')}
        <button className={`btn-grad ${ocupada('personaje') ? 'busy' : ''}`} style={{ width: '100%', marginTop: 8 }} disabled={!e.descripcion.trim() || ocupada('personaje')} onClick={crearPersonaje}>
          {ocupada('personaje') ? 'Dibujando…' : `🎨 Crear imagen · ${usd(CREDITOS_IMAGEN)}`}
        </button>
        {e.hechas.personaje ? (
          <div style={{ marginTop: 10, textAlign: 'center' }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={e.hechas.personaje} alt="Personaje creado" style={{ maxWidth: '100%', maxHeight: 360, borderRadius: 12 }} />
            <button className="btn-grad" style={{ width: '100%', marginTop: 8 }} disabled={guardando} onClick={guardarPersonaje}>{guardando ? 'Guardando…' : '💾 Guardar personaje'}</button>
          </div>
        ) : null}
        {error('personaje')}
      </div>

      <div className="panel vr-paso">
        <div className="vr-tit"><span className="vr-n">3</span> Qué querés crear</div>
        <div className="lz-chips">
          <button className={`opt ${e.seccion === 'escena' ? 'on' : ''}`} onClick={() => set({ seccion: 'escena' })}>🖼️ Imagen o video</button>
          <button className={`opt ${e.seccion === 'novela' ? 'on' : ''}`} onClick={() => set({ seccion: 'novela' })}>📖 Novela</button>
        </div>
        {personajes.length ? (
          <>
            <label className="vr-tit chico">Quiénes aparecen (hasta 4)</label>
            {quienes(elegidos, (ids) => set({ elegidos: ids }))}
          </>
        ) : <p className="vr-nota">Podés crear sin personajes guardados, pero con ellos salen con la misma cara cada vez.</p>}

        {e.seccion === 'escena' ? (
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
