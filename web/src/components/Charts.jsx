import { useId } from 'react'

// Gráficos SVG propios (sin librerías): barras horizontales, columnas, líneas y medidor.

export function HBars({ items, color, fmt = (v) => v, max }) {
  const m = max ?? Math.max(...items.map((i) => i.value), 1e-9)
  return (
    <div>
      {items.map((i) => (
        <div className="hbar" key={i.name} title={i.title || ''}>
          <span className="nm">{i.name}</span>
          <span className="tr"><span className="fl" style={{ display: 'block', width: `${Math.max(1.5, (i.value / m) * 100)}%`, background: i.color || color }} /></span>
          <span className="vl">{fmt(i.value)}</span>
        </div>
      ))}
    </div>
  )
}

export function Columns({ items, height = 190, color = 'var(--cyan)', line, lineColor = 'var(--amber)', fmt = (v) => v, lineFmt = (v) => v }) {
  const W = 560, H = height, pl = 8, pr = 8, pt = 14, pb = 26
  const iw = (W - pl - pr) / items.length
  const mx = Math.max(...items.map((i) => i.value), 1e-9)
  const lmx = line ? Math.max(...items.map((i) => i.line), 1e-9) : 1
  const y = (v) => pt + (H - pt - pb) * (1 - v / mx)
  const ly = (v) => pt + (H - pt - pb) * (1 - v / (lmx * 1.15))
  const pts = line ? items.map((i, k) => `${pl + iw * k + iw / 2},${ly(i.line)}`).join(' ') : ''
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" style={{ display: 'block' }}>
      {[0.25, 0.5, 0.75, 1].map((f) => (
        <line key={f} x1={pl} x2={W - pr} y1={pt + (H - pt - pb) * (1 - f)} y2={pt + (H - pt - pb) * (1 - f)} stroke="var(--line)" strokeDasharray="3 4" />
      ))}
      {items.map((i, k) => {
        const x = pl + iw * k + iw * 0.18, w = iw * 0.64, top = y(i.value)
        return (
          <g key={i.name}>
            <rect x={x} y={top} width={w} height={H - pb - top} rx="4" fill={color} opacity=".85" />
            <text x={x + w / 2} y={top - 4} textAnchor="middle" fontSize="10" fill="var(--muted)" fontFamily="var(--mono)">{fmt(i.value)}</text>
            <text x={x + w / 2} y={H - 9} textAnchor="middle" fontSize="10.5" fill="var(--muted)">{i.name}</text>
          </g>
        )
      })}
      {line && (
        <>
          <polyline points={pts} fill="none" stroke={lineColor} strokeWidth="2" strokeLinejoin="round" />
          {items.map((i, k) => <circle key={i.name} cx={pl + iw * k + iw / 2} cy={ly(i.line)} r="3.2" fill="var(--bg)" stroke={lineColor} strokeWidth="2"><title>{lineFmt(i.line)}</title></circle>)}
        </>
      )}
    </svg>
  )
}

export function LineChart({ series, height = 170, yFmt = (v) => v, yMax, yMin = 0, empty = 'Esperando datos…' }) {
  const id = useId().replace(/:/g, '')
  const W = 560, H = height, pl = 38, pr = 8, pt = 10, pb = 18
  const all = series.flatMap((s) => s.data.filter((v) => v != null))
  if (all.length < 2) return <div className="empty">{empty}</div>
  const n = Math.max(...series.map((s) => s.data.length))
  const mx = yMax ?? (Math.max(...all) * 1.15 || 1)
  const x = (k) => pl + ((W - pl - pr) * k) / Math.max(1, n - 1)
  const y = (v) => pt + (H - pt - pb) * (1 - (v - yMin) / (mx - yMin || 1))
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" style={{ display: 'block' }}>
      <defs>
        {series.map((s, i) => (
          <linearGradient key={i} id={`${id}g${i}`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor={s.color} stopOpacity=".22" /><stop offset="1" stopColor={s.color} stopOpacity="0" />
          </linearGradient>
        ))}
      </defs>
      {[0, 0.5, 1].map((f) => {
        const v = yMin + (mx - yMin) * f
        return (
          <g key={f}>
            <line x1={pl} x2={W - pr} y1={y(v)} y2={y(v)} stroke="var(--line)" strokeDasharray="3 4" />
            <text x={pl - 6} y={y(v) + 3.5} textAnchor="end" fontSize="10" fill="var(--faint)" fontFamily="var(--mono)">{yFmt(v)}</text>
          </g>
        )
      })}
      {series.map((s, i) => {
        const pts = s.data.map((v, k) => (v == null ? null : [x(k), y(v)])).filter(Boolean)
        if (pts.length < 2) return null
        const d = pts.map((p, k) => `${k ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ')
        return (
          <g key={i}>
            {series.length === 1 && <path d={`${d} L${pts[pts.length - 1][0]},${H - pb} L${pts[0][0]},${H - pb} Z`} fill={`url(#${id}g${i})`} />}
            <path d={d} fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
            <circle cx={pts[pts.length - 1][0]} cy={pts[pts.length - 1][1]} r="3.4" fill={s.color} />
          </g>
        )
      })}
    </svg>
  )
}

// Medidor semicircular del puntaje de riesgo con zonas bajo / medio / alto según el umbral del modelo.
export function Gauge({ value, thr, size = 260 }) {
  const cx = 130, cy = 130, r = 100, sw = 18
  const pt = (f, rad = r) => {
    const a = Math.PI * (1 - f)
    return [cx + rad * Math.cos(a), cy - rad * Math.sin(a)]
  }
  const arc = (f0, f1, rad = r) => {
    const [x0, y0] = pt(f0, rad), [x1, y1] = pt(f1, rad)
    return `M${x0},${y0} A${rad},${rad} 0 0 1 ${x1},${y1}`
  }
  const lo = Math.min(thr / 2, 1), hi = Math.min(thr, 1)
  const v = Math.max(0, Math.min(1, value ?? 0))
  const [nx, ny] = pt(v, r - 26)
  const col = v >= hi ? 'var(--red)' : v >= lo ? 'var(--amber)' : 'var(--green)'
  return (
    <svg viewBox="0 0 260 168" width={size} style={{ display: 'block', maxWidth: '100%' }}>
      <path d={arc(0, 1)} stroke="#0b131c" strokeWidth={sw + 4} fill="none" strokeLinecap="round" />
      <path d={arc(0, lo)} stroke="var(--green)" strokeWidth={sw} fill="none" opacity=".75" />
      <path d={arc(lo, hi)} stroke="var(--amber)" strokeWidth={sw} fill="none" opacity=".8" />
      <path d={arc(hi, 1)} stroke="var(--red)" strokeWidth={sw} fill="none" opacity=".85" />
      {[lo, hi].map((f) => { const [a, b] = pt(f, r - 16), [c, d] = pt(f, r + 16); return <line key={f} x1={a} y1={b} x2={c} y2={d} stroke="var(--bg)" strokeWidth="3" /> })}
      <line x1={cx} y1={cy} x2={nx} y2={ny} stroke={col} strokeWidth="4" strokeLinecap="round" style={{ transition: 'all .6s cubic-bezier(.2,.9,.3,1.2)' }} />
      <circle cx={cx} cy={cy} r="9" fill="var(--bg)" stroke={col} strokeWidth="4" />
      <text x={cx} y={cy + 34} textAnchor="middle" fontSize="30" fontWeight="700" fill="var(--text)" fontFamily="var(--mono)">{(v * 100).toFixed(1)}%</text>
      <text x="22" y="156" fontSize="10" fill="var(--faint)">0</text>
      <text x="238" y="156" fontSize="10" fill="var(--faint)" textAnchor="end">100 %</text>
    </svg>
  )
}

export function Spark({ data, color = 'var(--cyan)', w = 110, h = 30 }) {
  const d = data.filter((v) => v != null)
  if (d.length < 2) return <svg width={w} height={h} />
  const mx = Math.max(...d), mn = Math.min(...d)
  const pts = d.map((v, k) => `${(k / (d.length - 1)) * w},${h - 3 - ((v - mn) / (mx - mn || 1)) * (h - 6)}`).join(' ')
  return <svg width={w} height={h}><polyline points={pts} fill="none" stroke={color} strokeWidth="1.8" strokeLinejoin="round" /></svg>
}
