'use client';

import { useEffect, useState } from 'react';

/**
 * "🔑 Mi clave de Kie": cada cuenta conecta su propia cuenta de Kie y todo lo
 * que crea se cobra ahí. La clave no vuelve a mostrarse: solo sus últimos 4
 * caracteres y el saldo.
 */
export type EstadoClave = { origen: 'propia' | 'vercel' | 'ninguna'; final: string; credits: number | null };

const fmt = (n: number) => Math.round(n).toLocaleString('es-AR');
const usd = (n: number) => `US$ ${(n * 0.005).toFixed(2).replace('.', ',')}`;

export default function MiClaveKie({ estado, onCambio, onClose }: { estado: EstadoClave | null; onCambio: (e: EstadoClave) => void; onClose: () => void }) {
  const [clave, setClave] = useState('');
  const [trabajando, setTrabajando] = useState(false);
  const [error, setError] = useState('');
  const [listo, setListo] = useState('');

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !trabajando) onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose, trabajando]);

  async function enviar(metodo: 'POST' | 'DELETE') {
    setTrabajando(true); setError(''); setListo('');
    try {
      const r = await fetch('/api/mi-clave', {
        method: metodo,
        headers: { 'Content-Type': 'application/json' },
        body: metodo === 'POST' ? JSON.stringify({ clave }) : undefined,
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setError(d.error ?? 'No se pudo. Probá de nuevo.'); return; }
      onCambio(d as EstadoClave);
      setClave('');
      setListo(metodo === 'POST' ? '¡Listo! Tu cuenta de Kie quedó conectada.' : 'Clave desconectada.');
    } catch {
      setError('No se pudo conectar. Revisá internet y probá de nuevo.');
    } finally {
      setTrabajando(false);
    }
  }

  const conectada = estado && estado.origen !== 'ninguna';

  return (
    <div className="ov" onClick={trabajando ? undefined : onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <span className="modal-title">🔑 Mi clave de Kie</span>
          <button className="modal-x" onClick={onClose} disabled={trabajando} aria-label="Cerrar">×</button>
        </div>
        <div className="modal-body" style={{ display: 'grid', gap: 12 }}>
          <div className={conectada ? 'clave-ok' : 'clave-no'}>
            {conectada ? (
              <>
                <b>Conectada</b> (termina en <code>{estado.final}</code>){estado.origen === 'vercel' ? ' · es la que está en Vercel' : ''}
                {typeof estado.credits === 'number' ? <><br />Saldo en Kie: <b>{fmt(estado.credits)} créditos</b> (≈ {usd(estado.credits)})</> : null}
              </>
            ) : (
              <><b>Sin clave.</b> Para crear fotos y videos necesitás conectar tu cuenta de Kie: todo lo que crees se cobra en tu saldo de Kie.</>
            )}
          </div>

          <ol className="clave-pasos">
            <li>Entrá a <a href="https://kie.ai" target="_blank" rel="noreferrer">kie.ai ↗</a> con tu cuenta y abrí la sección <b>API Key</b>.</li>
            <li>Tocá el botón de <b>copiar</b> al lado de tu clave (no la selecciones a mano).</li>
            <li>Pegala acá abajo y tocá <b>Conectar</b>.</li>
          </ol>

          <input
            className="input"
            type="password"
            autoComplete="off"
            spellCheck={false}
            placeholder={conectada ? 'Pegá una clave nueva para cambiarla' : 'Pegá tu clave de Kie'}
            value={clave}
            onChange={(e) => setClave(e.target.value)}
            disabled={trabajando}
          />
          <p className="sub" style={{ margin: 0, fontSize: 12.5 }}>🔒 Se guarda cifrada y nunca se vuelve a mostrar. No la mandes por WhatsApp ni la muestres en capturas.</p>

          {error ? <div className="errbox">{error}</div> : null}
          {listo ? <div className="clave-ok">{listo}</div> : null}

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button className="btn-grad" style={{ flex: 1 }} disabled={trabajando || clave.trim().length < 16} onClick={() => enviar('POST')}>
              {trabajando ? 'Probando la clave…' : 'Conectar'}
            </button>
            {estado?.origen === 'propia' ? (
              <button className="btn-ghost" disabled={trabajando} onClick={() => { if (confirm('¿Desconectar tu clave de Kie? No vas a poder crear hasta conectar otra.')) enviar('DELETE'); }}>Desconectar</button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
