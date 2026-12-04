import { useEffect, useState, useCallback } from 'react'
import { session, setOnExpired } from './api'
import { LiveProvider, useLive } from './live.jsx'
import Login from './pages/Login.jsx'
import Dashboard from './pages/Dashboard.jsx'
import Simulador from './pages/Simulador.jsx'
import Entrenamiento from './pages/Entrenamiento.jsx'
import Cluster from './pages/Cluster.jsx'
import { IDash, ISim, ITrain, ICluster, ILogout, IMark } from './components/Icons.jsx'

const ROUTES = [
  { id: 'dashboard', label: 'Impacto social', icon: IDash, el: Dashboard },
  { id: 'simulador', label: 'Simulador de órdenes', icon: ISim, el: Simulador },
  { id: 'entrenamiento', label: 'Entrenamiento', icon: ITrain, el: Entrenamiento, admin: true },
  { id: 'cluster', label: 'Clúster y seguridad', icon: ICluster, el: Cluster, admin: true },
]

const useHash = () => {
  const [h, setH] = useState(location.hash.slice(1) || 'dashboard')
  useEffect(() => {
    const f = () => setH(location.hash.slice(1) || 'dashboard')
    addEventListener('hashchange', f)
    return () => removeEventListener('hashchange', f)
  }, [])
  return h
}

function Countdown({ exp }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])
  const s = Math.max(0, Math.floor((new Date(exp).getTime() - now) / 1000))
  return <span className="mono">{String(Math.floor(s / 3600)).padStart(2, '0')}:{String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:{String(s % 60).padStart(2, '0')}</span>
}

function Shell({ user, onLogout }) {
  const hash = useHash()
  const live = useLive()
  const routes = ROUTES.filter((r) => !r.admin || user.rol === 'admin')
  const cur = routes.find((r) => r.id === hash) || routes[0]
  const Page = cur.el
  return (
    <div className="shell">
      <aside className="side">
        <div className="brand">
          <div className="brand-mark"><IMark /></div>
          <div><b>RiesgoGo</b><small>Compras públicas · OSCE</small></div>
        </div>
        <div className="nav-title">Navegación</div>
        <nav className="nav" style={{ display: 'grid', gap: 3 }}>
          {routes.map((r) => (
            <a key={r.id} href={`#${r.id}`} className={cur.id === r.id ? 'on' : ''}><r.icon />{r.label}</a>
          ))}
        </nav>
        <div className="side-foot">
          <div className="chip" title="Estado del canal en tiempo real (WebSocket)">
            <span className={`dot ${live.status === 'en vivo' ? 'ok live' : live.status === 'reconectando' ? 'warn' : ''}`} />
            <b>{live.status === 'en vivo' ? 'En vivo' : live.status}</b>
          </div>
          <div className="who">
            <div className="avatar">{user.usuario[0]}</div>
            <div><b>{user.usuario}</b><small>{user.rol} · sesión <Countdown exp={user.expira} /></small></div>
          </div>
          <button className="btn ghost sm" onClick={onLogout}><ILogout size={15} />Cerrar sesión</button>
        </div>
      </aside>
      <main className="main"><Page user={user} /></main>
    </div>
  )
}

export default function App() {
  const [user, setUser] = useState(session.get())
  const logout = useCallback(() => { session.clear(); setUser(null) }, [])
  useEffect(() => { setOnExpired(logout) }, [logout])
  useEffect(() => {
    if (!user) return
    const left = new Date(user.expira).getTime() - Date.now()
    const t = setTimeout(logout, Math.max(0, left))
    return () => clearTimeout(t)
  }, [user, logout])
  if (!user) return <Login onLogin={(s) => { session.set(s); setUser(s) }} />
  return <LiveProvider key={user.token}><Shell user={user} onLogout={logout} /></LiveProvider>
}
