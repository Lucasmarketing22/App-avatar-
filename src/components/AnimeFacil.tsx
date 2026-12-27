'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import Anime from '@/components/Anime';
import { comoJpg, duracionArchivo, esperarTarea, subirAMotion, subirImagen } from '@/lib/cliente/video';
import { ESTILOS, KLING45_SEG, MAX_ACCION, MAX_VIDEO_REF, WAN_SEG, type EstiloId, type Personaje } from '@/lib/estudio/anime';

/**
 * Anime en modo fácil: una pregunta y después pasos numerados con un solo botón.
 * Las opciones finas quedan en "Más opciones"; la creación de personajes con IA
 * y la novela, en el modo avanzado (la pantalla Anime completa).
 */
const usd = (creditos: number) => `US$ ${(creditos * 0.005).toFixed(2).replace('.', ',')}`;

type Estado = {
  modo: '' | 'video' | 'texto';
  /** Fotos de los personajes 1 y 2 (guardadas como personajes de la cuenta). */
  fotos: ({ id: string; url: string } | null)[];
  /** Video de referencia, ya cortado en partes. */
  partes: { url: string; dur: number }[];
  /** El video subido, cuánto dura y cuántos segundos convertir (0 = todo). */
  origen: string;
  total: number;
  cuanto: number;
  accion: string;
  formato: '9:16' | '16:9';
  dur: number;
  estilo: EstiloId;
  estiloLibre: string;
  estiloImagen: string;
  alta: boolean;
  sonido: 'original' | 'nuevo';
  quien: string[];
  pendientes: Record<string, string>;
  hechas: Record<string, string>;
  final: string;
};
const VACIO: Estado = {
  modo: '', fotos: [null, null], partes: [], origen: '', total: 0, cuanto: 0, accion: '', formato: '9:16', dur: 5,
  estilo: 'cine', estiloLibre: '', estiloImagen: '', alta: false, sonido: 'original', quien: ['', ''],
  pendientes: {}, hechas: {}, final: '',
};
const CLAVE = 'musa-anime-facil-v1';
const sin = <T,>(o: Record<string, T>, k: string) => Object.fromEntries(Object.entries(o).filter(([x]) => x !== k));

type Props = React.ComponentProps<typeof Anime>;

export default function AnimeFacil(p: Props) {
  const [e, setE] = useState<Estado>(VACIO);
  const [listo, setListo] = useState(false);
  const [avanzado, setAvanzado] = useState(false);
  const [opciones, setOpciones] = useState(false);
  const [ocupado, setOcupado] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [uniendo, setUniendo] = useState(false);
  const vivo = useRef(true);
  const siguiendo = useRef(new Set<string>());
  const soltadas = useRef(new Set<string>());
  const props = useRef(p);
  props.current = p;
  useEffect(() => { vivo.current = true; return () => { vivo.current = false; }; }, []);

  const set = (x: Partial<Estado>) => setE((v) => ({ ...v, ...x }));
  const marcar = (k: string, texto: string) => setOcupado((v) => (texto ? { ...v, [k]: texto } : sin(v, k)));

  useEffect(() => {
    try { const g = localStorage.getItem(CLAVE); if (g) setE({ ...VACIO, ...JSON.parse(g) }); } catch { /* */ }
    setListo(true);
  }, []);
  useEffect(() => { if (listo) { try { localStorage.setItem(CLAVE, JSON.stringify(e)); } catch { /* */ } } }, [e, listo]);

  /** Espera una creación y deja el resultado en su lugar. */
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
      const url = r.url;
      setE((v) => ({ ...v, pendientes: sin(v.pendientes, k), hechas: { ...v.hechas, [k]: url } }));
      props.current.onVideo(url);
      props.current.onSaldo();
    } catch (er) {
      const m = er instanceof Error ? er.message : 'No se pudo crear.';
      if (m === 'cancelado' || soltadas.current.has(taskId)) return;
      if (!m.startsWith('Tardó demasiado')) setE((v) => ({ ...v, pendientes: sin(v.pendientes, k) }));
      setError(m);
    } finally { siguiendo.current.delete(taskId); }
  }, []);
  useEffect(() => { if (listo) Object.entries(e.pendientes).forEach(([k, id]) => { void seguir(k, id); }); }, [listo, e.pendientes, seguir]);

  const creando = Object.keys(e.pendientes).length > 0 || !!ocupado.crear;
  const onTrabajo = p.onTrabajo;
  useEffect(() => {
    if (!avanzado) onTrabajo(uniendo ? '🌸 Anime: uniendo tu video…' : creando ? '🌸 Anime: creando tu video…' : ocupado.video ? '🌸 Anime: preparando tu video…' : '');
  }, [avanzado, creando, uniendo, ocupado.video, onTrabajo]);

  /* ---------- Pasos 1 y 2: las fotos ---------- */

  async function subirFoto(i: number, ev: React.ChangeEvent<HTMLInputElement>) {
    const file = ev.target.files?.[0]; ev.target.value = '';
    const k = `foto${i}`;
    if (!file || ocupado[k]) return;
    setError(''); marcar(k, 'Subiendo…');
    try {
      const url = await subirImagen(await comoJpg(file), 'refs');
      const res = await fetch('/api/anime/personajes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: e.fotos[i]?.id, nombre: `Personaje ${i + 1}`, imagen: url }) });
      const d = await res.json().catch(() => ({})) as Partial<Personaje> & { error?: string };
      if (!res.ok || !d.id) throw new Error(d.error ?? 'No se pudo guardar la foto.');
      const id = d.id;
      setE((v) => ({ ...v, fotos: [0, 1].map((j) => (j === i ? { id, url } : v.fotos[j] ?? null)) }));
    } catch (er) {
      setError(er instanceof Error ? er.message : 'No se pudo subir la foto.');
    } finally { marcar(k, ''); }
  }

  /* ---------- Paso 3 (con video): el video de referencia ---------- */

  async function subirVideo(ev: React.ChangeEvent<HTMLInputElement>) {
    const file = ev.target.files?.[0]; ev.target.value = '';
    if (!file || ocupado.video) return;
    setError('');
    try {
      marcar('video', 'Revisando…');
      const dur = await duracionArchivo(file);
      if (dur > MAX_VIDEO_REF + 0.5) throw new Error(`Tu video dura ${Math.round(dur)} segundos y el máximo es ${MAX_VIDEO_REF}. Recortalo en el celular y subilo de nuevo.`);
      if (file.size > 100 * 1024 * 1024) throw new Error('El video pesa demasiado (máximo 100 MB).');
      marcar('video', 'Subiendo…');
      const url = await subirAMotion(file, 'anime', (pct) => marcar('video', `Subiendo… ${pct}%`));
      await preparar(url, 0);
    } catch (er) {
      setError(er instanceof Error ? er.message : 'No se pudo subir el video.');
    } finally { marcar('video', ''); }
  }

  /** Corta el video subido (entero o los primeros N segundos). No gasta créditos. */
  async function preparar(url: string, cuanto: number) {
    marcar('video', 'Preparando…');
    const res = await fetch('/api/anime/convertir', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url, hasta: cuanto }) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok || !Array.isArray(d.partes)) throw new Error(d.error ?? 'No se pudo preparar el video.');
    Object.values(e.pendientes).forEach((id) => soltadas.current.add(id));
    setE((v) => ({ ...v, origen: url, total: Number(d.total) || 0, cuanto, partes: d.partes, pendientes: {}, hechas: {}, final: '' }));
  }

  async function elegirCuanto(cuanto: number) {
    if (cuanto === e.cuanto || ocupado.video || creando || !e.origen) return;
    setError('');
    try { await preparar(e.origen, cuanto); }
    catch (er) { setError(er instanceof Error ? er.message : 'No se pudo preparar el video.'); }
    finally { marcar('video', ''); }
  }

  async function subirEstilo(ev: React.ChangeEvent<HTMLInputElement>) {
    const file = ev.target.files?.[0]; ev.target.value = '';
    if (!file) return;
    marcar('estilo', 'Subiendo…'); setError('');
    try { set({ estilo: 'otro', estiloImagen: await subirImagen(file, 'refs') }); }
    catch (er) { setError(er instanceof Error ? er.message : 'No se pudo subir la imagen.'); }
    finally { marcar('estilo', ''); }
  }

  /* ---------- Crear ---------- */

  const personajes = e.fotos.map((f) => f?.id).filter((id): id is string => !!id);
  const comun = { personajes, estilo: e.estilo, estiloLibre: e.estiloLibre, estiloImagen: e.estiloImagen };
  const conVideo = e.modo === 'video';
  const porHacer = e.partes.map((x, i) => ({ ...x, i })).filter((x) => !e.hechas[`conv:${x.i}`] && !e.pendientes[`conv:${x.i}`]);
  const creditos = conVideo
    ? (porHacer.length ? porHacer : e.partes).reduce((n, x) => n + x.dur * WAN_SEG[e.alta ? '1080p' : '720p'], 0)
    : e.dur * KLING45_SEG[e.alta ? '1080p' : '480p'];
  const falta = !e.fotos[0] ? 'la foto del personaje 1' : conVideo ? (!e.partes.length ? 'subir el video' : '') : (!e.accion.trim() ? 'escribir qué pasa' : '');

  async function mandar(k: string, cuerpo: Record<string, unknown>) {
    const res = await fetch('/api/anime/crear', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...comun, ...cuerpo }) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok || !d.taskId) throw new Error(d.error ?? 'No se pudo crear.');
    setE((v) => ({ ...v, pendientes: { ...v.pendientes, [k]: d.taskId as string } }));
  }

  async function crear() {
    if (falta || creando || uniendo) return;
    if (!window.confirm(`Crear tu video.\n\nCuesta ≈ ${Math.round(creditos).toLocaleString('es-AR')} créditos (${usd(creditos)}) en tu cuenta de Kie.\n\n¿Seguimos?`)) return;
    setError(''); marcar('crear', 'Enviando…');
    try {
      if (conVideo) {
        // Si ya estaba todo hecho, se hace de nuevo completo.
        const cuales = porHacer.length ? porHacer : e.partes.map((x, i) => ({ ...x, i }));
        setE((v) => ({ ...v, final: '', hechas: porHacer.length ? v.hechas : {} }));
        for (const x of cuales) await mandar(`conv:${x.i}`, { que: 'convertir', parte: x.url, segundos: x.dur, calidad: e.alta ? '1080p' : '720p', quien: e.quien, sonido: e.sonido });
      } else {
        setE((v) => ({ ...v, hechas: sin(v.hechas, 'texto') }));
        await mandar('texto', { que: 'video', accion: e.accion, dur: e.dur, aspect: e.formato, calidad: e.alta ? '1080p' : '480p' });
      }
    } catch (er) {
      setError(er instanceof Error ? er.message : 'No se pudo crear.');
    } finally { marcar('crear', ''); }
  }

  const listas = e.partes.map((_, i) => e.hechas[`conv:${i}`]).filter((u): u is string => !!u);

  const unir = useCallback(async (urls: string[]) => {
    setUniendo(true); setError('');
    try {
      const res = await fetch('/api/anime/unir', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ urls }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.url) throw new Error(d.error ?? 'No se pudo unir el video.');
      setE((v) => ({ ...v, final: d.url as string }));
      props.current.onVideo(d.url as string);
    } catch (er) {
      setError(er instanceof Error ? er.message : 'No se pudo unir el video.');
    } finally { if (vivo.current) setUniendo(false); }
  }, []);

  // Video largo: cuando están todas las partes, se unen solas (una vez).
  const intentado = useRef('');
  useEffect(() => {
    const huella = listas.join('|');
    if (e.partes.length > 1 && listas.length === e.partes.length && !e.final && intentado.current !== huella) {
      intentado.current = huella;
      void unir(listas);
    }
  }, [listas, e.partes.length, e.final, unir]);

  function soltar() {
    if (!window.confirm('¿Dejar de esperar?\n\nNo se cancela: si termina después, se cobra igual y aparece en la Galería.')) return;
    Object.values(e.pendientes).forEach((id) => soltadas.current.add(id));
    set({ pendientes: {} });
  }

  const resultado = conVideo ? (e.partes.length > 1 ? e.final : listas[0]) : e.hechas.texto;

  /* ---------- Pantalla ---------- */

  if (avanzado) {
    return (
      <>
        <button className="btn-soft" style={{ marginBottom: 12, padding: '10px 14px' }} onClick={() => setAvanzado(false)}>← Volver al modo fácil</button>
        <Anime {...p} />
      </>
    );
  }

  const paso = (n: number, titulo: string, hecho: boolean, contenido: React.ReactNode) => (
    <div className="panel vr-paso">
      <div className="vr-tit"><span className="vr-n">{hecho ? '✓' : n}</span> {titulo}</div>
      {contenido}
    </div>
  );

  const foto = (i: number) => (
    <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
      {e.fotos[i] ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={e.fotos[i]!.url} alt={`Personaje ${i + 1}`} style={{ width: 84, height: 112, objectFit: 'cover', borderRadius: 12, flex: 'none' }} />
      ) : null}
      <label className="an-grande" style={{ flex: 1 }}>
        <input type="file" accept="image/png,image/jpeg,image/webp" style={{ display: 'none' }} disabled={!!ocupado[`foto${i}`] || creando} onChange={(ev) => subirFoto(i, ev)} />
        {ocupado[`foto${i}`] || (e.fotos[i] ? '🔄 Cambiar foto' : '📷 Subir foto')}
      </label>
      {i === 1 && e.fotos[1] ? <button className="btn-ghost" disabled={creando} onClick={() => setE((v) => ({ ...v, fotos: [v.fotos[0], null] }))}>Quitar</button> : null}
    </div>
  );

  const elegir = <T,>(valor: T, opcionesDe: [T, string][], cambiar: (v: T) => void) => (
    <div className="lz-chips">
      {opcionesDe.map(([v, nombre]) => <button key={String(v)} className={`opt ${valor === v ? 'on' : ''}`} onClick={() => cambiar(v)}>{nombre}</button>)}
    </div>
  );

  return (
    <div className="vr">
      <div className="panel vr-paso">
        <div className="vr-tit">¿Qué querés hacer?</div>
        <button className={`an-grande an-modo ${e.modo === 'video' ? 'on' : ''}`} onClick={() => { setError(''); set({ modo: 'video' }); }}>🎞️ Tengo un video para copiar</button>
        <button className={`an-grande an-modo ${e.modo === 'texto' ? 'on' : ''}`} onClick={() => { setError(''); set({ modo: 'texto' }); }}>✍️ No tengo video</button>
      </div>

      {e.modo ? (
        <>
          {paso(1, 'Foto del personaje 1', !!e.fotos[0], foto(0))}
          {paso(2, 'Foto del personaje 2 (si hay dos)', !!e.fotos[1], foto(1))}
          {conVideo ? paso(3, 'Video de referencia', e.partes.length > 0, (
            <>
              <label className="an-grande">
                <input type="file" accept="video/mp4,video/quicktime,video/webm" style={{ display: 'none' }} disabled={!!ocupado.video || creando} onChange={subirVideo} />
                {ocupado.video || (e.partes.length ? `✅ Video de ${Math.round(e.total || e.partes.reduce((n, x) => n + x.dur, 0))} segundos · tocá para cambiarlo` : '⬆ Subir video')}
              </label>
              <p className="vr-nota">Hasta {MAX_VIDEO_REF} segundos. Usá videos tuyos o con permiso.</p>
              {e.origen && e.total > 5 ? (
                <>
                  <label className="vr-tit chico">¿Cuánto querés convertir? (desde el principio)</label>
                  <div className="lz-chips">
                    {[5, 10, 20, 30].filter((n) => n < e.total - 0.5).map((n) => <button key={n} className={`opt ${e.cuanto === n ? 'on' : ''}`} disabled={!!ocupado.video || creando} onClick={() => elegirCuanto(n)}>{n} segundos</button>)}
                    <button className={`opt ${e.cuanto === 0 ? 'on' : ''}`} disabled={!!ocupado.video || creando} onClick={() => elegirCuanto(0)}>Todo ({Math.round(e.total)} s)</button>
                  </div>
                </>
              ) : null}
            </>
          )) : (
            <>
              {paso(3, '¿Qué pasa en el video?', !!e.accion.trim(), (
                <textarea className="textarea" rows={5} maxLength={MAX_ACCION} placeholder="Ej: el personaje 1 y el personaje 2 pelean en un bosque, hay mucho viento" value={e.accion} onChange={(ev) => set({ accion: ev.target.value })} />
              ))}
              {paso(4, 'Formato', true, elegir<Estado['formato']>(e.formato, [['9:16', '📱 Vertical'], ['16:9', '🖥️ Horizontal']], (v) => set({ formato: v })))}
              {paso(5, 'Duración', true, elegir(e.dur, [[5, '5 segundos'], [10, '10 segundos'], [15, '15 segundos']], (v) => set({ dur: v })))}
            </>
          )}

          <button className="btn-soft" style={{ padding: '10px 12px' }} onClick={() => setOpciones((v) => !v)}>⚙️ Más opciones {opciones ? '▲' : '▼'}</button>
          {opciones ? (
            <div className="panel vr-paso">
              <label className="vr-tit chico" style={{ marginTop: 0 }}>Estilo de dibujo</label>
              {elegir(e.estilo, ESTILOS.filter((x) => x.id !== 'otro').map((x) => [x.id as EstiloId, x.label] as [EstiloId, string]), (v) => set({ estilo: v }))}
              <label className="btn-soft vr-lbl" style={{ display: 'block', padding: '10px 12px', textAlign: 'center' }}>
                <input type="file" accept="image/png,image/jpeg,image/webp" style={{ display: 'none' }} disabled={!!ocupado.estilo} onChange={subirEstilo} />
                {ocupado.estilo || (e.estilo === 'otro' && e.estiloImagen ? '✅ Copiando el estilo de tu foto · cambiar' : '📷 Copiar el estilo de una foto')}
              </label>
              {e.estilo === 'otro' && e.estiloImagen && conVideo === false ? <p className="vr-nota">Con fotos de personajes, el video sigue el dibujo de esas fotos.</p> : null}
              <label className="vr-tit chico">Calidad</label>
              {elegir(e.alta, [[false, 'Normal (más barata)'], [true, 'Alta 1080p']], (v) => set({ alta: v }))}
              {conVideo ? (
                <>
                  <label className="vr-tit chico">Sonido</label>
                  {elegir<Estado['sonido']>(e.sonido, [['original', 'El del video'], ['nuevo', 'Uno nuevo']], (v) => set({ sonido: v }))}
                  <label className="vr-tit chico">En tu video, ¿quién es cada uno?</label>
                  {[0, 1].map((i) => <input key={i} className="input" style={{ width: '100%', marginTop: 4 }} maxLength={120} placeholder={i === 0 ? 'Personaje 1: ej. el de remera blanca' : 'Personaje 2: ej. el de negro'} value={e.quien[i] ?? ''} onChange={(ev) => set({ quien: [0, 1].map((j) => (j === i ? ev.target.value : e.quien[j] ?? '')) })} />)}
                  <p className="vr-nota">Si lo dejás vacío: el 1 es el de la izquierda y el 2 el de la derecha.</p>
                </>
              ) : null}
              <button className="btn-ghost" style={{ marginTop: 10, width: '100%' }} onClick={() => setAvanzado(true)}>Crear personajes con IA o hacer una novela →</button>
            </div>
          ) : null}

          <button className={`btn-grad shine an-crear ${creando || uniendo ? 'busy' : ''}`} disabled={!!falta || creando || uniendo || !!ocupado.video} onClick={crear}>
            {uniendo ? 'Uniendo tu video…' : creando ? 'Creando tu video (tarda unos minutos)…' : falta ? `Falta ${falta}` : `🎬 CREAR VIDEO · ${usd(creditos)}`}
          </button>
          {Object.keys(e.pendientes).length ? <button className="btn-ghost" onClick={soltar}>✋ Dejar de esperar</button> : null}
          {error ? <p className="errbox">{error}</p> : null}
          {conVideo && e.partes.length > 1 && listas.length === e.partes.length && !e.final && !uniendo ? <button className="btn-soft" style={{ padding: '10px 12px' }} onClick={() => unir(listas)}>🎞️ Unir el video</button> : null}

          {resultado ? (
            <div className="panel vr-paso">
              <div className="vr-tit">🎉 Tu video</div>
              <video src={resultado} controls playsInline preload="metadata" style={{ width: '100%', maxHeight: 440, borderRadius: 12, background: '#000' }} />
              <div className="vr-fila">
                <button className="btn-soft" style={{ flex: 1 }} onClick={() => p.onGuardar(resultado, 'video')}>⬇ Guardar</button>
                <button className="btn-soft" style={{ flex: 1 }} onClick={() => p.onPublicar(resultado, 'video')}>📤 Publicar</button>
              </div>
              <p className="vr-nota">Guardalo: se borra solo a los 2 días.</p>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
