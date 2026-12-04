import { useEffect, useMemo, useState } from 'react'
import { api } from '../api'
import { useLive } from '../live.jsx'
import { HBars, Columns } from '../components/Charts.jsx'
import { int, dec, pct, soles, title, label, ms, clock } from '../format'

const rate = (o) => (o.ordenes ? o.riesgo / o.ordenes : 0)

function Kpi({ label, value, unit, hint, color }) {
  return (
    <div className="card kpi" style={{ '--c': color }}>
      <div className="lab">{label}</div>
      <div className="val">{value}{unit && <small>{unit}</small>}</div>
      <div className="hint">{hint}</div>
    </div>
  )
}

export default function Dashboard() {
  const [d, setD] = useState(null)
  const [err, setErr] = useState('')
  const [geo, setGeo] = useState('tasa')
  const live = useLive()

  useEffect(() => {
    api('/impacto').then((r) => setD(r.data)).catch((e) => setErr(e.message))
  }, [])

  const deps = useMemo(() => {
    if (!d) return []
    const rows = Object.entries(d.por_departamento).map(([k, v]) => ({ name: title(k), ...v, tasa: rate(v) }))
    return rows.sort((a, b) => (geo === 'tasa' ? b.tasa - a.tasa : b.monto_riesgo_pen - a.monto_riesgo_pen)).slice(0, 12)
  }, [d, geo])

  if (err) return <div className="err">{err}</div>
  if (!d) return <div className="grid g4">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton" style={{ height: 120 }} />)}</div>

  const t = d.total
  const rf = d.evaluacion?.random_forest
  const flagged = rf ? rf.tp + rf.fp : 0
  const testN = rf ? rf.tp + rf.fp + rf.tn + rf.fn : 0
  const meses = Object.entries(d.por_mes_emision).map(([k, v]) => ({ name: title(k.slice(3)).slice(0, 3), value: v.riesgo, line: rate(v) * 100 }))
  const rubros = Object.entries(d.por_rubro).map(([k, v]) => ({ name: label(k), value: rate(v), n: v.ordenes })).sort((a, b) => b.value - a.value).slice(0, 8)
  const tipos = Object.entries(d.por_tipo_contratacion).map(([k, v]) => ({ name: label(k), value: rate(v) })).sort((a, b) => b.value - a.value)
  const niveles = Object.entries(d.por_nivel_gobierno).map(([k, v]) => ({ name: label(k), value: rate(v) })).sort((a, b) => b.value - a.value)
  const avg = rate(t)

  return (
    <>
      <div className="topbar">
        <div>
          <h1>Impacto social de RiesgoGo</h1>
          <p>¿Qué órdenes de compra pública tienen mayor riesgo de anulación o sobrecosto, para priorizar la fiscalización y proteger los recursos del Estado?</p>
        </div>
        <div className="chips">
          <span className="chip">Fuente <b>OSCE · ene–sep 2026</b></span>
          {live.cluster && <span className="chip"><span className={`dot ${live.cluster.sanos === live.cluster.total ? 'ok live' : 'warn'}`} />Nodos <b>{live.cluster.sanos}/{live.cluster.total}</b></span>}
          {live.metrics?.predict?.count > 0 && <span className="chip">p95 /predict <b className="mono">{ms(live.metrics.predict.p95_ms)}</b></span>}
        </div>
      </div>

      <div className="grid g4">
        <Kpi label="Órdenes analizadas" value={int(t.ordenes)} hint={`Monto total ${soles(t.monto_pen)} en 9 meses`} color="var(--cyan)" />
        <Kpi label="Órdenes con riesgo" value={pct(avg, 2)} hint={`${int(t.riesgo)} órdenes: ${int(t.anuladas)} anuladas y ${int(t.sobrecosto)} con sobrecosto`} color="var(--red)" />
        <Kpi label="Dinero público expuesto" value={soles(t.monto_riesgo_pen)} hint={`${pct(t.monto_riesgo_pen / t.monto_pen, 1)} del monto total contratado`} color="var(--amber)" />
        <Kpi label="Calidad del modelo (AUC)" value={rf ? dec(rf.roc_auc, 4) : '—'} hint={rf ? `Recall ${pct(rf.recall)} · precisión ${pct(rf.precision)} sobre órdenes nunca vistas` : 'Aún sin evaluación'} color="var(--green)" />
      </div>

      {rf && (
        <div className="card" style={{ marginTop: 14, background: 'linear-gradient(120deg, rgba(34,211,238,.09), rgba(17,27,39,.2))', borderColor: 'rgba(34,211,238,.25)' }}>
          <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 24 }}>
            <div style={{ maxWidth: 62 + 'ch' }}>
              <h3>Efecto de priorizar con el modelo</h3>
              <p className="note" style={{ marginTop: 8 }}>
                En {int(testN)} órdenes de prueba, el modelo señala solo <b style={{ color: 'var(--text)' }}>{pct(flagged / testN)}</b> ({int(flagged)} órdenes) y entre ellas están el
                {' '}<b style={{ color: 'var(--cyan)' }}>{pct(rf.recall)}</b> de las riesgosas. Una revisión al azar del mismo tamaño solo encontraría el {pct(flagged / testN)}:
                el modelo concentra la fiscalización unas <b style={{ color: 'var(--amber)' }}>{dec(rf.recall / (flagged / testN), 1)} veces</b> mejor.
              </p>
            </div>
            <div className="row" style={{ gap: 28 }}>
              <div><div className="mono" style={{ fontSize: 28, fontWeight: 600, color: 'var(--cyan)' }}>{pct(rf.recall)}</div><div className="note">con el modelo</div></div>
              <div><div className="mono" style={{ fontSize: 28, fontWeight: 600, color: 'var(--faint)' }}>{pct(flagged / testN)}</div><div className="note">al azar</div></div>
            </div>
          </div>
        </div>
      )}

      <div className="grid g21" style={{ marginTop: 14 }}>
        <div className="card">
          <h3>¿Dónde se concentra el riesgo? <small>top 12 departamentos</small></h3>
          <div className="row" style={{ marginTop: 10 }}>
            <div className="seg">
              <button className={geo === 'tasa' ? 'on' : ''} onClick={() => setGeo('tasa')}>% de órdenes en riesgo</button>
              <button className={geo === 'monto' ? 'on' : ''} onClick={() => setGeo('monto')}>Monto en riesgo</button>
            </div>
          </div>
          <div className="body">
            <HBars
              items={deps.map((x) => ({ name: x.name, value: geo === 'tasa' ? x.tasa : x.monto_riesgo_pen, color: geo === 'tasa' && x.tasa > avg ? 'linear-gradient(90deg,#b45309,var(--amber))' : undefined, title: `${int(x.riesgo)} de ${int(x.ordenes)} órdenes` }))}
              fmt={(v) => (geo === 'tasa' ? pct(v) : soles(v))}
            />
          </div>
          <p className="note" style={{ marginTop: 8 }}><span style={{ color: 'var(--amber)' }}>■</span> por encima del promedio nacional ({pct(avg)}).</p>
        </div>
        <div className="card">
          <h3>Actividad en tiempo real <small>{live.status === 'en vivo' ? 'WebSocket' : live.status}</small></h3>
          <div className="body">
            {live.predictions.length === 0 ? (
              <div className="empty">Las predicciones aparecerán aquí al instante.<br />Pruebe el <a href="#simulador">simulador</a>.</div>
            ) : (
              <div className="feed">
                {live.predictions.slice(0, 12).map((p) => (
                  <div className="feed-item" key={p.id}>
                    <span className={`tag ${p.nivel}`}>{p.nivel}</span>
                    <div className="m"><b>{p.monto_pen ? soles(p.monto_pen) : 'Orden'}</b> · RF {(p.score_rf * 100).toFixed(1)}%<br />{p.usuario} · {clock(p.ts)}</div>
                    <span className="mono" style={{ fontSize: 12, color: 'var(--muted)' }}>{ms(p.latencia_ms)}{p.cache && <span className="tag cyan" style={{ marginLeft: 6 }}>caché</span>}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="grid g2" style={{ marginTop: 14 }}>
        <div className="card">
          <h3>Órdenes riesgosas por mes <small>barras: cantidad · línea: % del mes</small></h3>
          <div className="body"><Columns items={meses} fmt={(v) => (v >= 1000 ? dec(v / 1000, 1) + 'k' : v)} lineFmt={(v) => dec(v, 2) + ' %'} /></div>
        </div>
        <div className="card">
          <h3>Rubros con mayor tasa de riesgo</h3>
          <div className="body"><HBars items={rubros.map((r) => ({ ...r, title: `${int(r.n)} órdenes` }))} fmt={(v) => pct(v)} color="var(--violet)" /></div>
        </div>
      </div>

      <div className="grid g2" style={{ marginTop: 14 }}>
        <div className="card">
          <h3>Tipo de contratación y nivel de gobierno <small>% de órdenes en riesgo</small></h3>
          <div className="body">
            <HBars items={tipos} fmt={(v) => pct(v)} color="var(--cyan)" />
            <div className="sep" />
            <HBars items={niveles} fmt={(v) => pct(v)} color="var(--green)" />
          </div>
        </div>
        <div className="card">
          <h3>Entidades con más órdenes en riesgo <small>top 8</small></h3>
          <div className="body scroll">
            <table>
              <thead><tr><th>Entidad</th><th className="num">En riesgo</th><th className="num">Tasa</th><th className="num">Monto</th></tr></thead>
              <tbody>
                {d.top_entidades_riesgo.slice(0, 8).map((e) => (
                  <tr key={e.entidad + e.departamento}>
                    <td title={e.entidad}><div style={{ maxWidth: 230, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title(e.entidad)}</div><small style={{ color: 'var(--muted)' }}>{title(e.departamento)}</small></td>
                    <td className="num">{int(e.riesgo)}</td><td className="num">{pct(e.tasa)}</td><td className="num">{soles(e.monto_riesgo_pen)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </>
  )
}
