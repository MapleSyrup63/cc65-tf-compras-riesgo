import { useCallback, useEffect, useMemo, useState } from 'react'
import { api } from '../api'
import { useLive } from '../live.jsx'
import { Gauge } from '../components/Charts.jsx'
import { int, dec, ms, soles, title, rel } from '../format'

const TIPOS = ['hasta_8uit', 'sin_proceso', 'proceso_seleccion', 'catalogo', 'servicio_publico', 'directa_otros']
const TIPO_L = { hasta_8uit: 'Hasta 8 UIT', sin_proceso: 'Sin proceso', proceso_seleccion: 'Proceso de selección', catalogo: 'Catálogo electrónico', servicio_publico: 'Servicio público', directa_otros: 'Contratación directa / otros' }
const OBJ = { bienes: 'Bienes', servicios: 'Servicios', consultoria_obras: 'Consultoría de obras' }
const CONTR = { pn: 'Persona natural', empresa: 'Empresa', otro: 'Otro' }
const RUBROS = ['CONSULTORIA', 'MANTENIMIENTO', 'COMBUSTIBLE', 'ALIMENTOS', 'SALUD', 'TECNOLOGIA', 'CONSTRUCCION', 'TRANSPORTE_ALQUILER', 'SERV_GENERALES', 'PERSONAL', 'MATERIALES', 'OTROS']
const NIV = { muni_distrital: 'Municipalidad distrital', muni_provincial: 'Municipalidad provincial', gob_regional: 'Gobierno regional', gob_nacional: 'Gobierno nacional', universidad: 'Universidad', salud: 'Salud' }
const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']

const BASE = { monto: 8500, tipo: 'hasta_8uit', obj: 'servicios', contr: 'pn', rubro: 'OTROS', nivel: 'muni_distrital', lima: false, compra: false, ext: false, finde: false, tope: false, dias: 3, mes: 6 }
const PRESETS = [
  { name: 'Compra menor típica', v: { ...BASE, monto: 3200, dias: 2 } },
  { name: 'Cerca del tope de 8 UIT', v: { ...BASE, monto: 43500, contr: 'empresa', rubro: 'SERV_GENERALES', tope: true, dias: 9, finde: true } },
  { name: 'Proceso de obra grande', v: { ...BASE, monto: 1250000, tipo: 'proceso_seleccion', obj: 'consultoria_obras', contr: 'empresa', rubro: 'CONSTRUCCION', nivel: 'gob_regional', dias: 25 } },
]

// Construye el cuerpo de /predict. Los grupos one-hot se envían completos (los no enviados
// toman la media del entrenamiento, que no es un 0 válido para una categoría).
function body(f) {
  const features = {
    es_orden_compra: +f.compra, moneda_extranjera: +f.ext, es_lima_callao: +f.lima, fin_de_semana: +f.finde,
    cerca_tope_8uit: +f.tope, dias_emision_a_registro: +f.dias, mes_emision: +f.mes,
  }
  for (const t of TIPOS) features['tc_' + t] = +(f.tipo === t)
  for (const o of Object.keys(OBJ)) features['obj_' + o.replace('consultoria_obras', 'consultoria_obras')] = +(f.obj === o)
  for (const c of Object.keys(CONTR)) features['contratista_' + c] = +(f.contr === c)
  for (const r of RUBROS) features['rubro_' + r] = +(f.rubro === r)
  for (const n of Object.keys(NIV)) features['niv_' + n] = +(f.nivel === n)
  return { monto_pen: Number(f.monto), features }
}

function Num({ label, value, onChange, min, max, step = 1, hint }) {
  return (
    <div className="field"><label>{label}</label>
      <input className="input mono" type="number" min={min} max={max} step={step} value={value} onChange={(e) => onChange(e.target.value)} />
      {hint && <small className="note">{hint}</small>}
    </div>
  )
}
function Sel({ label, value, onChange, opts }) {
  return (
    <div className="field"><label>{label}</label>
      <select className="select" value={value} onChange={(e) => onChange(e.target.value)}>
        {Object.entries(opts).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
    </div>
  )
}
const Sw = ({ label, checked, onChange }) => <label className="switch"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />{label}</label>

export default function Simulador() {
  const [f, setF] = useState(BASE)
  const [res, setRes] = useState(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [hist, setHist] = useState([])
  const [burst, setBurst] = useState(null)
  const live = useLive()
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }))

  const loadHist = useCallback(() => api('/predictions?limit=8').then((r) => setHist(r.data.items || [])).catch(() => {}), [])
  useEffect(() => { loadHist() }, [loadHist])
  useEffect(() => { const t = setTimeout(loadHist, 1200); return () => clearTimeout(t) }, [live.tick, loadHist])

  async function run(e) {
    e?.preventDefault()
    setBusy(true); setErr('')
    try {
      const r = await api('/predict', { method: 'POST', body: body(f) })
      setRes({ ...r.data, rtt: r.rtt, input: f })
    } catch (ex) { setErr(ex.message) } finally { setBusy(false) }
  }

  // 100 órdenes aleatorias en ráfaga: demuestra la latencia < 100 ms y el feed en vivo
  async function rafaga() {
    setBurst({ running: true, done: 0, lat: [] })
    const lat = []
    for (let i = 0; i < 100; i++) {
      const v = { ...BASE, monto: Math.round(Math.exp(6 + Math.random() * 8)), tipo: TIPOS[Math.floor(Math.random() * TIPOS.length)], rubro: RUBROS[Math.floor(Math.random() * RUBROS.length)], contr: Object.keys(CONTR)[Math.floor(Math.random() * 3)], nivel: Object.keys(NIV)[Math.floor(Math.random() * 6)], dias: Math.floor(Math.random() * 30), tope: Math.random() < 0.1, lima: Math.random() < 0.3 }
      try { const r = await api('/predict', { method: 'POST', body: body(v) }); lat.push(r.rtt) } catch (ex) { setErr(ex.message); break }
      if (i % 10 === 9) setBurst({ running: true, done: i + 1, lat: [...lat] })
    }
    setBurst({ running: false, done: lat.length, lat })
  }
  const bs = useMemo(() => {
    if (!burst?.lat.length) return null
    const s = [...burst.lat].sort((a, b) => a - b)
    const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))]
    return { p50: q(0.5), p95: q(0.95), p99: q(0.99), max: s[s.length - 1], ok: q(0.99) < 100 }
  }, [burst])

  const nivelTxt = { alto: 'Prioridad alta de revisión', medio: 'Vigilar', bajo: 'Riesgo bajo' }

  return (
    <>
      <div className="topbar">
        <div><h1>Simulador de órdenes</h1><p>Ingrese las características de una orden de compra y el modelo distribuido estima su riesgo en milisegundos. Cada consulta aparece en tiempo real en el panel de actividad.</p></div>
        <div className="seg">{PRESETS.map((p) => <button key={p.name} onClick={() => setF(p.v)}>{p.name}</button>)}</div>
      </div>

      <div className="grid g12" style={{ alignItems: 'start' }}>
        <form className="card" onSubmit={run}>
          <h3>Datos de la orden</h3>
          <div className="body grid" style={{ gap: 14 }}>
            <Num label="Monto (S/)" value={f.monto} onChange={set('monto')} min={0} step={100} />
            <Sel label="Tipo de contratación" value={f.tipo} onChange={set('tipo')} opts={TIPO_L} />
            <div className="grid g2">
              <Sel label="Objeto" value={f.obj} onChange={set('obj')} opts={OBJ} />
              <Sel label="Contratista" value={f.contr} onChange={set('contr')} opts={CONTR} />
            </div>
            <Sel label="Rubro" value={f.rubro} onChange={set('rubro')} opts={Object.fromEntries(RUBROS.map((r) => [r, title(r)]))} />
            <Sel label="Nivel de gobierno" value={f.nivel} onChange={set('nivel')} opts={NIV} />
            <div className="grid g2">
              <Num label="Días de emisión a registro" value={f.dias} onChange={set('dias')} min={0} max={365} />
              <Sel label="Mes de emisión" value={f.mes} onChange={(v) => set('mes')(Number(v))} opts={Object.fromEntries(MESES.map((m, i) => [i + 1, m]))} />
            </div>
            <div className="grid g2" style={{ gap: '0 14px' }}>
              <Sw label="Entidad en Lima o Callao" checked={f.lima} onChange={set('lima')} />
              <Sw label="Orden de compra (no servicio)" checked={f.compra} onChange={set('compra')} />
              <Sw label="Moneda extranjera" checked={f.ext} onChange={set('ext')} />
              <Sw label="Emitida en fin de semana" checked={f.finde} onChange={set('finde')} />
              <Sw label="Monto cerca del tope de 8 UIT" checked={f.tope} onChange={set('tope')} />
            </div>
            {err && <div className="err" role="alert">{err}</div>}
            <button className="btn primary" disabled={busy}>{busy ? <span className="spin" /> : null}Evaluar riesgo</button>
          </div>
        </form>

        <div className="grid" style={{ gap: 14 }}>
          <div className="card">
            <h3>Resultado {res && <small>modelo {res.modelo}</small>}</h3>
            {!res ? (
              <div className="empty">Complete los datos y presione <b>Evaluar riesgo</b>.</div>
            ) : (
              <div className="body grid g2" style={{ alignItems: 'center' }}>
                <div className="gauge-wrap"><Gauge value={res.score_rf} thr={res.umbral_rf} /></div>
                <div style={{ display: 'grid', gap: 12 }}>
                  <div><span className={`tag ${res.nivel}`} style={{ fontSize: 13, padding: '4px 12px' }}>{nivelTxt[res.nivel]}</span></div>
                  <div className="note">
                    Random Forest: <b className="mono" style={{ color: 'var(--text)' }}>{dec(res.score_rf * 100, 1)} %</b> (se marca riesgo desde {dec(res.umbral_rf * 100, 0)} %).<br />
                    Regresión logística: <b className="mono" style={{ color: 'var(--text)' }}>{dec(res.score_lr * 100, 1)} %</b> (umbral {dec(res.umbral_lr * 100, 0)} %).
                  </div>
                  <div className="row">
                    <span className="chip">Servidor <b className="mono">{ms(res.latencia_ms)}</b></span>
                    <span className="chip">Red + total <b className="mono">{ms(res.rtt)}</b></span>
                    {res.cache && <span className="tag cyan">respuesta desde Redis</span>}
                  </div>
                  <p className="note">{res.riesgo ? 'Esta orden superó el umbral: conviene revisarla antes que otras de menor puntaje.' : 'Por debajo del umbral de riesgo del modelo.'} Evalúe de nuevo con los mismos datos y verá la respuesta desde la caché.</p>
                </div>
              </div>
            )}
          </div>

          <div className="grid g2">
            <div className="card">
              <h3>Prueba de ráfaga <small>100 órdenes aleatorias</small></h3>
              <div className="body" style={{ display: 'grid', gap: 12 }}>
                <p className="note">Envía 100 predicciones seguidas a la API y mide la latencia de punta a punta. La meta de la rúbrica es menor a 100 ms.</p>
                <button className="btn" onClick={rafaga} disabled={burst?.running}>{burst?.running ? <><span className="spin" />Enviando {burst.done}/100</> : 'Lanzar ráfaga'}</button>
                {bs && (
                  <div className="row" style={{ gap: 8 }}>
                    <span className="chip">p50 <b className="mono">{ms(bs.p50)}</b></span>
                    <span className="chip">p95 <b className="mono">{ms(bs.p95)}</b></span>
                    <span className="chip">p99 <b className="mono">{ms(bs.p99)}</b></span>
                    <span className={`tag ${bs.ok ? 'bajo' : 'alto'}`}>{bs.ok ? 'cumple < 100 ms' : 'supera 100 ms'}</span>
                  </div>
                )}
              </div>
            </div>
            <div className="card">
              <h3>Mis últimas consultas <small>MongoDB</small></h3>
              <div className="body scroll" style={{ maxHeight: 210 }}>
                {hist.length === 0 ? <div className="empty">Sin consultas todavía.</div> : (
                  <table><tbody>
                    {hist.map((p) => (
                      <tr key={p.id}>
                        <td><span className={`tag ${p.nivel}`}>{p.nivel}</span></td>
                        <td className="num">{dec(p.score_rf * 100, 1)} %</td>
                        <td style={{ color: 'var(--muted)', fontSize: 12 }}>{p.entrada?.monto_pen ? soles(p.entrada.monto_pen) : ''}</td>
                        <td style={{ color: 'var(--muted)', fontSize: 12, textAlign: 'right' }}>{rel(p.ts)}</td>
                      </tr>
                    ))}
                  </tbody></table>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  )
}
