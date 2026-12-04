import { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react'
import { session } from './api'

// Estado en tiempo real recibido por WebSocket. Un solo socket compartido por toda la SPA.
// Protocolo (ver internal/api/ws.go): el primer mensaje es {"type":"auth","token":...};
// luego el servidor envía hello, cluster y metrics cada 2 s, train (al cambiar un entrenamiento)
// y prediction (cada /predict del propio usuario; los administradores ven todas).
const Ctx = createContext(null)
export const useLive = () => useContext(Ctx)

const HIST = 60

export function LiveProvider({ children }) {
  const [status, setStatus] = useState('conectando') // conectando | en vivo | reconectando | cerrado
  const [cluster, setCluster] = useState(null)
  const [metrics, setMetrics] = useState(null)
  const [train, setTrain] = useState(null)
  const [predictions, setPredictions] = useState([])
  const [history, setHistory] = useState([]) // muestras de latencia/CPU por nodo
  const [events, setEvents] = useState([])
  const [tick, setTick] = useState(0) // se incrementa con cada predicción: refresca historiales
  const prev = useRef({ nodes: {}, healthy: {} })
  const ws = useRef(null)
  const retry = useRef(0)
  const closed = useRef(false)

  const pushEvent = useCallback((level, msg) => {
    setEvents((e) => [{ t: Date.now(), level, msg }, ...e].slice(0, 80))
  }, [])

  const onCluster = useCallback((d, ts) => {
    setCluster(d)
    const t = new Date(ts).getTime()
    const sample = { t, nodes: {} }
    for (const n of d.nodos) {
      let cpu = null
      const p = prev.current.nodes[n.addr]
      if (n.healthy && n.stats && p) {
        const dt = (t - p.t) / 1000
        if (dt > 0.5) cpu = Math.max(0, Math.min(100, ((n.stats.BusySec - p.busy) / (dt * (n.stats.NumCPU || 1))) * 100))
      }
      if (n.healthy && n.stats) prev.current.nodes[n.addr] = { t, busy: n.stats.BusySec }
      sample.nodes[n.addr] = { lat: n.healthy ? n.latency_ms : null, cpu }
      const was = prev.current.healthy[n.addr]
      if (was !== undefined && was !== n.healthy)
        pushEvent(n.healthy ? 'ok' : 'bad', `${n.addr} ${n.healthy ? 'volvió a estar sano' : 'dejó de responder'}`)
      prev.current.healthy[n.addr] = n.healthy
    }
    setHistory((h) => [...h, sample].slice(-HIST))
  }, [pushEvent])

  useEffect(() => {
    closed.current = false
    function connect() {
      const s = session.get()
      if (!s?.token) return
      const proto = location.protocol === 'https:' ? 'wss' : 'ws'
      const sock = new WebSocket(`${proto}://${location.host}/api/v1/ws`)
      ws.current = sock
      sock.onopen = () => sock.send(JSON.stringify({ type: 'auth', token: s.token }))
      sock.onmessage = (ev) => {
        let m
        try { m = JSON.parse(ev.data) } catch { return }
        switch (m.type) {
          case 'hello': retry.current = 0; setStatus('en vivo'); pushEvent('ok', `WebSocket conectado como ${m.data.usuario} (${m.data.rol})`); break
          case 'cluster': onCluster(m.data, m.ts); break
          case 'metrics': setMetrics(m.data); break
          case 'train': {
            setTrain(m.data)
            break
          }
          case 'prediction':
            setPredictions((p) => [{ ...m.data, ts: m.ts, id: m.ts + Math.random() }, ...p].slice(0, 40))
            setTick((x) => x + 1)
            break
          case 'error': pushEvent('bad', m.data.error); break
          default: break
        }
      }
      sock.onclose = () => {
        if (closed.current) return
        setStatus('reconectando')
        const wait = Math.min(1000 * 2 ** retry.current++, 10000)
        setTimeout(() => { if (!closed.current) connect() }, wait)
      }
      sock.onerror = () => sock.close()
    }
    connect()
    return () => { closed.current = true; ws.current?.close(); setStatus('cerrado') }
  }, [onCluster, pushEvent])

  // notifica transiciones del entrenamiento como eventos
  const lastTrain = useRef('')
  useEffect(() => {
    if (!train) return
    const k = train.id + train.estado
    if (k === lastTrain.current) return
    lastTrain.current = k
    if (train.estado === 'en_curso') pushEvent('info', `Entrenamiento ${train.id.slice(0, 6)} iniciado por ${train.usuario}`)
    if (train.estado === 'completado') pushEvent('ok', `Entrenamiento ${train.id.slice(0, 6)} completado: AUC RF ${train.auc_rf?.toFixed(4)}`)
    if (train.estado === 'error') pushEvent('bad', `Entrenamiento ${train.id.slice(0, 6)} falló: ${train.error}`)
  }, [train, pushEvent])

  return (
    <Ctx.Provider value={{ status, cluster, metrics, train, predictions, history, events, tick }}>
      {children}
    </Ctx.Provider>
  )
}
