// Formatos: coma para miles y punto para decimales (S/ 269,283.46).
const en = (n, d = 0) => Number(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })
export const int = (n) => (n == null || isNaN(n) ? '—' : en(n))
export const dec = (n, d = 2) => (n == null || isNaN(n) ? '—' : en(n, d))
export const pct = (x, d = 1) => (x == null || isNaN(x) ? '—' : en(x * 100, d) + ' %')
export const ms = (x) => (x == null || isNaN(x) ? '—' : x < 10 ? en(x, 2) + ' ms' : x < 100 ? en(x, 1) + ' ms' : en(x, 0) + ' ms')
export const sec = (x) => (x == null || isNaN(x) ? '—' : x < 60 ? en(x, 2) + ' s' : Math.floor(x / 60) + ' min ' + Math.round(x % 60) + ' s')
export function soles(n) {
  if (n == null || isNaN(n)) return '—'
  const a = Math.abs(n)
  if (a >= 1e6) return 'S/ ' + en(n / 1e6, a >= 1e8 ? 0 : 1) + ' M'
  if (a >= 1e3) return 'S/ ' + en(n / 1e3, 1) + ' mil'
  return 'S/ ' + en(n, 2)
}
export const title = (s) =>
  String(s).toLowerCase().replace(/_/g, ' ').replace(/(^|\s)\S/g, (c) => c.toUpperCase())
export const clock = (d) => new Date(d).toLocaleTimeString('es-PE', { hour12: false })
export const rel = (iso) => {
  const s = (Date.now() - new Date(iso).getTime()) / 1000
  if (s < 5) return 'ahora'
  if (s < 60) return `hace ${Math.floor(s)} s`
  if (s < 3600) return `hace ${Math.floor(s / 60)} min`
  return `hace ${Math.floor(s / 3600)} h`
}

const LBL = { HASTA_8UIT: 'Hasta 8 UIT', SIN_PROCESO: 'Sin proceso', PROCESO_SELECCION: 'Proceso de selección', CATALOGO: 'Catálogo electrónico', SERVICIO_PUBLICO: 'Servicio público', DIRECTA_OTROS: 'Contratación directa', GOB_NACIONAL: 'Gobierno nacional', GOB_REGIONAL: 'Gobierno regional', MUNI_DISTRITAL: 'Muni. distrital', MUNI_PROVINCIAL: 'Muni. provincial', SERV_GENERALES: 'Serv. generales', TRANSPORTE_ALQUILER: 'Transporte y alquiler' }
export const label = (k) => LBL[k] || title(k)
