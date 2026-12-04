import { useEffect, useMemo, useState } from 'react'
import { api } from '../api'
import { useLive } from '../live.jsx'
import { LineChart, Spark } from '../components/Charts.jsx'
import { IShield } from '../components/Icons.jsx'
import { int, dec, ms, pct, sec, clock } from '../format'

const COLORS = ['var(--cyan)', 'var(--amber)', 'var(--violet)', 'var(--green)']
const short = (a) => a.split(':')[0]

export default function Cluster() {
  const { cluster, metrics, history, events, status } = useLive()
  const [hist, setHist] = useState([])
  const [model, setModel] = useState(null)
  useEffect(() => {
    api('/cluster/history?limit=60').then((r) => setHist(r.data.items || [])).catch(() => {})
    api('/model').then((r) => setModel(r.data)).catch(() => {})
  }, [])

  const nodes = cluster?.nodos || []
  const addrs = nodes.map((n) => n.addr)
  const latSeries = useMemo(() => addrs.map((a, i) => ({ name: short(a), color: COLORS[i % 4], data: history.map((h) => h.nodes[a]?.lat ?? null) })), [addrs.join(), history]) // eslint-disable-line
  const cpu = (a) => { const v = history.map((h) => h.nodes[a]?.cpu); return v }
  const last = (a) => { const v = cpu(a).filter((x) => x != null); return v.length ? v[v.length - 1] : null }
  const pr = metrics?.predict
  const cm = metrics?.cache_predict
  const hit = cm && cm.hits + cm.misses > 0 ? cm.hits / (cm.hits + cm.misses) : null

  return (
    <>
      <div className="topbar">
        <div><h1>Clúster de nodos y seguridad</h1><p>Panel del administrador: salud, latencia y carga de cada nodo ML, métricas de la API concentradora y políticas de seguridad activas. Se actualiza cada 2 s por WebSocket.</p></div>
        <div className="chips">
          <span className="chip"><span className={`dot ${status === 'en vivo' ? 'ok live' : 'warn'}`} />WebSocket <b>{status}</b></span>
          {cluster && <span className="chip">Nodos sanos <b className="mono">{cluster.sanos}/{cluster.total}</b></span>}
          {metrics && <span className="chip">Clientes WS <b className="mono">{metrics.ws_clientes}</b></span>}
        </div>
      </div>

      <div className="grid g3">
        {nodes.length === 0 && [0, 1, 2].map((i) => <div key={i} className="skeleton" style={{ height: 210 }} />)}
        {nodes.map((n, i) => {
          const s = n.stats, c = last(n.addr)
          return (
            <div key={n.addr} className={`card node ${n.healthy ? '' : 'down'}`}>
              <div className="head">
                <div className="nm"><span className={`dot ${n.healthy ? 'ok live' : 'bad'}`} />{short(n.addr)}</div>
                <span className={`tag ${n.healthy ? 'bajo' : 'alto'}`}>{n.healthy ? 'sano' : 'caído'}</span>
              </div>
              {n.healthy && s ? (
                <>
                  <dl>
                    <dt>Latencia del latido</dt><dd>{ms(n.latency_ms)}</dd>
                    <dt>Solicitudes atendidas</dt><dd>{int(s.Requests)}</dd>
                    <dt>Tareas activas</dt><dd>{s.Active}</dd>
                    <dt>CPU del nodo ({s.NumCPU} núcleos)</dt><dd>{c == null ? '—' : dec(c, 0) + ' %'}</dd>
                    <dt>Memoria (heap)</dt><dd>{dec(s.HeapMB, 0)} MB</dd>
                    <dt>Goroutines</dt><dd>{s.Goroutines}</dd>
                    <dt>Filas de entrenamiento</dt><dd>{int(s.TrainRows)}</dd>
                    <dt>Tiempo activo</dt><dd>{sec(s.UptimeSec)}</dd>
                  </dl>
                  <div className="meter"><i style={{ width: `${c ?? 0}%` }} /></div>
                  <div className="row" style={{ justifyContent: 'space-between', marginTop: 10 }}><span className="note">latencia (2 min)</span><Spark data={history.map((h) => h.nodes[n.addr]?.lat)} color={COLORS[i % 4]} /></div>
                </>
              ) : (
                <p className="note" style={{ marginTop: 16 }}>{n.error || 'Sin respuesta'}. El coordinador reasigna sus tareas a los nodos sanos (tolerancia a fallos).</p>
              )}
            </div>
          )
        })}
      </div>

      <div className="grid g2" style={{ marginTop: 14 }}>
        <div className="card">
          <h3>Latencia a cada nodo <small>últimos 2 min</small></h3>
          <div className="row legend" style={{ marginTop: 8 }}>{latSeries.map((s, i) => <span key={i}><i style={{ background: s.color }} />{s.name}</span>)}</div>
          <div className="body"><LineChart series={latSeries} yFmt={(v) => dec(v, 2)} /></div>
          <p className="note">Milisegundos del latido TCP coordinador → nodo.</p>
        </div>
        <div className="card">
          <h3>API concentradora <small>/api/v1/predict</small></h3>
          <div className="body">
            {!metrics ? <div className="skeleton" style={{ height: 170 }} /> : (
              <div className="grid g2" style={{ gap: 10 }}>
                {[
                  ['Peticiones /predict', int(pr?.count || 0)],
                  ['p50', pr?.count ? ms(pr.p50_ms) : '—'],
                  ['p95', pr?.count ? ms(pr.p95_ms) : '—'],
                  ['p99 (meta < 100 ms)', pr?.count ? ms(pr.p99_ms) : '—'],
                  ['Aciertos de caché Redis', hit == null ? '—' : pct(hit, 0)],
                  ['Goroutines de la API', int(metrics.goroutines)],
                  ['Memoria de la API', dec(metrics.heap_mb, 1) + ' MB'],
                  ['Tiempo activo', sec(metrics.uptime_seg)],
                ].map(([k, v]) => (
                  <div key={k} style={{ background: '#0d1620', border: '1px solid var(--line)', borderRadius: 10, padding: '10px 12px' }}>
                    <div className="note">{k}</div><div className="mono" style={{ fontSize: 19, fontWeight: 600, marginTop: 3 }}>{v}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
          {model && <p className="note" style={{ marginTop: 10 }}>Modelo en servicio: <span className="mono" style={{ color: 'var(--text)' }}>{model.version}</span> · {model.arboles} árboles · {model.n_variables} variables.</p>}
        </div>
      </div>

      <div className="grid g2" style={{ marginTop: 14 }}>
        <div className="card">
          <h3>Registro de eventos <small>en vivo</small></h3>
          <div className="body">
            <div className="term" style={{ maxHeight: 250 }}>
              {events.length === 0 ? <span className="t">sin eventos todavía…</span> : events.map((e, i) => (
                <div key={i}><span className="t">{clock(e.t)}</span> <span className={e.level === 'ok' ? 'hl' : e.level === 'bad' ? 'wr' : ''}>{e.level === 'bad' ? '✖' : e.level === 'ok' ? '✔' : '•'} {e.msg}</span></div>
              ))}
            </div>
          </div>
          <p className="note" style={{ marginTop: 10 }}>Pruebe la tolerancia a fallos: <span className="mono">docker stop riesgo-node3</span> y vea cómo cambia el nodo a «caído».</p>
        </div>

        <div className="card">
          <h3>Políticas de seguridad de la API <IShield size={16} /></h3>
          <div className="body">
            <table>
              <tbody>
                {[
                  ['Autenticación', 'JWT HS256 (firma HMAC, algoritmo fijado) con caducidad de 2 h'],
                  ['Contraseñas', 'PBKDF2-SHA256 con sal, 120,000 iteraciones'],
                  ['Autorización', 'Roles admin / analista; entrenar y ver el clúster solo para admin (403 si no)'],
                  ['WebSocket', 'JWT en el primer mensaje (no en la URL), comprobación de Origin y mensajes ≤ 64 KiB'],
                  ['Aislamiento de datos', 'Cada analista solo recibe en vivo sus propias predicciones'],
                  ['Fuerza bruta', 'Máximo 10 intentos de login por minuto y por IP (429)'],
                  ['Navegador', 'CSP estricta, X-Frame-Options DENY, nosniff y mismo origen vía nginx (sin CORS abierto)'],
                  ['Sesión', 'Token en sessionStorage; se cierra sola al expirar o ante un 401'],
                ].map(([k, v]) => <tr key={k}><td style={{ whiteSpace: 'nowrap', color: 'var(--cyan)', fontWeight: 600 }}>{k}</td><td style={{ color: 'var(--muted)' }}>{v}</td></tr>)}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {hist.length > 0 && (
        <div className="card" style={{ marginTop: 14 }}>
          <h3>Muestras guardadas en MongoDB <small>colección metricas_nodos, cada 15 s</small></h3>
          <div className="body"><p className="note">{int(hist.length)} muestras recientes · última {clock(hist[0].ts)} · el coordinador persiste la salud y la latencia de cada nodo para auditoría.</p></div>
        </div>
      )}
    </>
  )
}
