// Cliente REST de la API concentradora. El JWT vive en sessionStorage (se borra al cerrar la pestaña)
// y se envía solo en el encabezado Authorization; nunca en la URL.
const BASE = '/api/v1'
const KEY = 'rg_session'

export const session = {
  get() {
    try { return JSON.parse(sessionStorage.getItem(KEY)) } catch { return null }
  },
  set(s) { sessionStorage.setItem(KEY, JSON.stringify(s)) },
  clear() { sessionStorage.removeItem(KEY) },
}

let onExpired = () => {}
export const setOnExpired = (fn) => { onExpired = fn }

export class ApiError extends Error {
  constructor(status, msg) { super(msg); this.status = status }
}

export async function api(path, { method = 'GET', body, auth = true } = {}) {
  const headers = { Accept: 'application/json' }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const s = session.get()
  if (auth && s?.token) headers.Authorization = `Bearer ${s.token}`
  const t0 = performance.now()
  let res
  try {
    res = await fetch(BASE + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined })
  } catch {
    throw new ApiError(0, 'No se pudo conectar con la API. ¿Está levantado docker compose?')
  }
  const rtt = performance.now() - t0
  let data = null
  try { data = await res.json() } catch { /* sin cuerpo */ }
  if (res.status === 401 && auth) { onExpired(); throw new ApiError(401, 'Sesión expirada. Inicie sesión de nuevo.') }
  if (!res.ok) throw new ApiError(res.status, data?.error || `Error ${res.status}`)
  return { data, rtt, server: parseFloat(res.headers.get('X-Latency-Ms')) || null, cache: res.headers.get('X-Cache') === 'HIT' }
}

export const login = (usuario, password) => api('/auth/login', { method: 'POST', body: { usuario, password }, auth: false })
