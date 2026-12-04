import { useState } from 'react'
import { login } from '../api'
import { IMark, IShield } from '../components/Icons.jsx'

export default function Login({ onLogin }) {
  const [u, setU] = useState('')
  const [p, setP] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  async function submit(e) {
    e.preventDefault()
    setBusy(true); setErr('')
    try {
      const { data } = await login(u.trim(), p)
      onLogin({ token: data.token, usuario: data.usuario, rol: data.rol, expira: data.expira })
    } catch (ex) {
      setErr(ex.status === 429 ? 'Demasiados intentos. Espere un minuto e intente otra vez.' : ex.message)
    } finally { setBusy(false) }
  }

  return (
    <div className="login">
      <section className="login-art">
        <div className="brand"><div className="brand-mark"><IMark /></div><div><b>RiesgoGo</b><small>CC65 · Programación Concurrente y Distribuida</small></div></div>
        <div>
          <h1>Detectar el riesgo <em>antes</em> de que cueste.</h1>
          <p>Un clúster de nodos de Machine Learning escrito en Go ordena millones de órdenes de compra pública por riesgo de anulación o sobrecosto, para que la fiscalización llegue primero donde más importa.</p>
        </div>
        <div className="login-stats">
          <div><b>2.32 M</b><span>órdenes analizadas</span></div>
          <div><b>3</b><span>nodos ML por TCP</span></div>
          <div><b>&lt; 100 ms</b><span>por predicción</span></div>
        </div>
      </section>
      <section className="login-form">
        <form className="login-box" onSubmit={submit}>
          <h2>Iniciar sesión</h2>
          <p>Acceda con su usuario del coordinador.</p>
          <div className="field"><label htmlFor="u">Usuario</label><input id="u" className="input" value={u} onChange={(e) => setU(e.target.value)} autoComplete="username" autoFocus required /></div>
          <div className="field"><label htmlFor="p">Contraseña</label><input id="p" className="input" type="password" value={p} onChange={(e) => setP(e.target.value)} autoComplete="current-password" required /></div>
          {err && <div className="err" role="alert">{err}</div>}
          <button className="btn primary" disabled={busy || !u || !p}>{busy ? <span className="spin" /> : <IShield size={16} />}Entrar</button>
          <div className="demo">
            <span>Cuentas de demostración:</span>
            <button type="button" className="btn sm ghost" onClick={() => { setU('admin'); setP('admin123') }}>admin</button>
            <button type="button" className="btn sm ghost" onClick={() => { setU('analista'); setP('analista123') }}>analista</button>
          </div>
          <p className="note" style={{ marginTop: 4 }}>Sesión protegida con JWT (HS256), contraseñas con PBKDF2 y límite de intentos de acceso.</p>
        </form>
      </section>
    </div>
  )
}
