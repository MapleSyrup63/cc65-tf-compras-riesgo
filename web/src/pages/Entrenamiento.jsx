import { useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../api'
import { useLive } from '../live.jsx'
import { int, dec, pct, sec, rel } from '../format'

const FASES = [
  { id: 'prep', label: 'Preparación del clúster', test: (l) => /clúster:|scaler/i.test(l) },
  { id: 'rf', label: 'Random Forest por nodo', test: (l) => /\[RF\] \d+ árboles/.test(l) },
  { id: 'lr', label: 'Regresión logística (SGD)', test: (l) => /\[LR\] \d+ pasos/.test(l) },
  { id: 'eval', label: 'Evaluación en prueba', test: (l) => /test AUC/.test(l) },
  { id: 'fin', label: 'Modelo recargado en la API', test: (l) => /modelo recargado/.test(l) },
]

function Row({ l, v, set, min, max, step }) {
  return (
    <div className="field"><label>{l}</label>
      <input className="input mono" type="number" min={min} max={max} step={step} value={v} onChange={(e) => set(e.target.value)} />
    </div>
  )
}

export default function Entrenamiento() {
  const live = useLive()
  const [p, setP] = useState({ trees: 60, depth: 14, sample: 250000, epochs: 4, batch: 2048 })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [list, setList] = useState([])
  const [open, setOpen] = useState(null)
  const term = useRef(null)

  const load = () => api('/train?limit=8').then((r) => setList(r.data.items || [])).catch(() => {})
  useEffect(() => { load() }, [])
  const job = live.train
  useEffect(() => { if (job && job.estado !== 'en_curso') load() }, [job?.estado, job?.id]) // eslint-disable-line
  useEffect(() => { if (term.current) term.current.scrollTop = term.current.scrollHeight }, [job?.log?.length])

  async function start(e) {
    e.preventDefault()
    setBusy(true); setErr('')
    try {
      await api('/train', { method: 'POST', body: Object.fromEntries(Object.entries(p).map(([k, v]) => [k, Number(v)])) })
    } catch (ex) { setErr(ex.status === 409 ? 'Ya hay un entrenamiento en curso. Espere a que termine.' : ex.message) } finally { setBusy(false) }
  }

  const running = job?.estado === 'en_curso'
  const fase = useMemo(() => {
    const log = job?.log || []
    let k = -1
    FASES.forEach((f, i) => { if (log.some(f.test)) k = i })
    return job?.estado === 'completado' ? FASES.length : running ? Math.max(0, k + 1) : -1
  }, [job, running])

  const tareas = job?.tareas || []
  const nodos = [...new Set(tareas.map((t) => t.nodo))]
  const shown = open ? list.find((x) => x.id === open) : null

  return (
    <>
      <div className="topbar">
        <div><h1>Entrenamiento distribuido</h1><p>Lance un entrenamiento en el clúster de nodos ML y siga cada fase en vivo. Al terminar, la API recarga el modelo sin reiniciarse.</p></div>
        {job && <div className="chips"><span className="chip"><span className={`dot ${running ? 'warn live' : job.estado === 'completado' ? 'ok' : 'bad'}`} />Último trabajo <b>{job.id.slice(0, 6)}</b> · {job.estado.replace('_', ' ')}</span></div>}
      </div>

      <div className="grid g12" style={{ alignItems: 'start' }}>
        <form className="card" onSubmit={start}>
          <h3>Parámetros</h3>
          <div className="body grid" style={{ gap: 12 }}>
            <Row l="Árboles del Random Forest (1–500)" v={p.trees} set={(v) => setP({ ...p, trees: v })} min={1} max={500} />
            <Row l="Profundidad máxima (1–24)" v={p.depth} set={(v) => setP({ ...p, depth: v })} min={1} max={24} />
            <Row l="Muestra por árbol (filas)" v={p.sample} set={(v) => setP({ ...p, sample: v })} min={1000} step={1000} />
            <Row l="Épocas de la regresión logística" v={p.epochs} set={(v) => setP({ ...p, epochs: v })} min={1} max={50} />
            <Row l="Tamaño de mini-batch" v={p.batch} set={(v) => setP({ ...p, batch: v })} min={16} max={65536} step={16} />
            {err && <div className="err" role="alert">{err}</div>}
            <button className="btn primary" disabled={busy || running}>{running ? <><span className="spin" />Entrenando…</> : 'Entrenar en el clúster'}</button>
            <p className="note">Cada nodo carga el dataset completo (2.32 M de órdenes) y entrena su parte de los árboles; el coordinador reúne los resultados y promedia los gradientes.</p>
          </div>
        </form>

        <div className="grid" style={{ gap: 14 }}>
          <div className="card">
            <h3>Progreso {job && <small>{job.parametros?.trees} árboles · prof. {job.parametros?.depth}</small>}</h3>
            <div className="body">
              {!job ? <div className="empty">Aún no hay un entrenamiento en esta sesión. Lance uno desde el formulario.</div> : (
                <>
                  <div className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
                    {FASES.map((f, i) => (
                      <div key={f.id} style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ height: 6, borderRadius: 6, background: i < fase ? 'var(--cyan)' : i === fase && running ? 'linear-gradient(90deg,var(--cyan),#0b131c)' : 'var(--line)', transition: '.4s' }} />
                        <div style={{ fontSize: 11.5, color: i <= fase ? 'var(--text)' : 'var(--faint)', marginTop: 7, lineHeight: 1.25 }}>{f.label}</div>
                      </div>
                    ))}
                  </div>
                  {job.estado === 'completado' && (
                    <div className="grid g3" style={{ marginTop: 16 }}>
                      <div className="card kpi" style={{ '--c': 'var(--cyan)', padding: 12 }}><div className="lab">AUC Random Forest</div><div className="val" style={{ fontSize: 24 }}>{dec(job.auc_rf, 4)}</div></div>
                      <div className="card kpi" style={{ '--c': 'var(--violet)', padding: 12 }}><div className="lab">AUC Regresión logística</div><div className="val" style={{ fontSize: 24 }}>{dec(job.auc_lr, 4)}</div></div>
                      <div className="card kpi" style={{ '--c': 'var(--amber)', padding: 12 }}><div className="lab">Tiempo total</div><div className="val" style={{ fontSize: 24 }}>{sec(job.segundos)}</div></div>
                    </div>
                  )}
                  {job.estado === 'error' && <div className="err" style={{ marginTop: 14 }}>{job.error}</div>}
                </>
              )}
            </div>
          </div>

          <div className="card">
            <h3>Registro del coordinador <small>solo administradores</small></h3>
            <div className="body">
              <div className="term" ref={term}>
                {!job?.log?.length ? <span className="t">esperando un entrenamiento…</span> : job.log.map((l, i) => {
                  const [t, ...rest] = l.split(' ')
                  const txt = rest.join(' ')
                  return <div key={i}><span className="t">{t}</span> <span className={/\[RF\]|\[LR\]|modelo recargado/.test(txt) ? 'hl' : /reasign/.test(txt) && !/reasignaciones 0/.test(txt) ? 'wr' : ''}>{txt}</span></div>
                })}
              </div>
            </div>
          </div>

          {tareas.length > 0 && (
            <div className="card">
              <h3>Tareas por nodo <small>{nodos.length} nodos</small></h3>
              <div className="body scroll" style={{ maxHeight: 260 }}>
                <table>
                  <thead><tr><th>Algoritmo</th><th>Nodo</th><th className="num">Elementos</th><th className="num">Cómputo</th><th className="num">Total</th><th className="num">Reasign.</th></tr></thead>
                  <tbody>
                    {tareas.map((t, i) => (
                      <tr key={i}>
                        <td><span className="tag neutral">{t.tipo === 'rf' ? 'Random Forest' : 'Reg. logística'}</span></td>
                        <td className="mono">{t.nodo}</td><td className="num">{int(t.items)}</td><td className="num">{sec(t.segundos_nodo)}</td><td className="num">{sec(t.segundos_total)}</td>
                        <td className="num">{t.reasignaciones > 0 ? <span className="tag medio">{t.reasignaciones}</span> : 0}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="card">
            <h3>Historial <small>MongoDB · colección entrenamientos</small></h3>
            <div className="body scroll" style={{ maxHeight: 280 }}>
              {list.length === 0 ? <div className="empty">Sin entrenamientos guardados.</div> : (
                <table>
                  <thead><tr><th>Id</th><th>Estado</th><th className="num">AUC RF</th><th className="num">AUC LR</th><th className="num">Duración</th><th>Inicio</th></tr></thead>
                  <tbody>
                    {list.map((x) => (
                      <tr key={x.id} onClick={() => setOpen(open === x.id ? null : x.id)} style={{ cursor: 'pointer' }}>
                        <td className="mono">{x.id.slice(0, 6)}</td>
                        <td><span className={`tag ${x.estado === 'completado' ? 'bajo' : x.estado === 'error' ? 'alto' : 'medio'}`}>{x.estado.replace('_', ' ')}</span></td>
                        <td className="num">{x.auc_rf ? dec(x.auc_rf, 4) : '—'}</td><td className="num">{x.auc_lr ? dec(x.auc_lr, 4) : '—'}</td>
                        <td className="num">{sec(x.segundos)}</td><td style={{ color: 'var(--muted)' }}>{rel(x.inicio)} · {x.usuario}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {shown?.log?.length > 0 && <div className="term" style={{ marginTop: 12, maxHeight: 200 }}>{shown.log.map((l, i) => <div key={i}>{l}</div>)}</div>}
            </div>
          </div>
        </div>
      </div>
    </>
  )
}
