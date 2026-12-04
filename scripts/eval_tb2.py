#!/usr/bin/env python3
"""Evaluación experimental TB2: pruebas de funcionalidad, seguridad y latencia del WebSocket.
Uso: python3 scripts/eval_tb2.py [http://localhost:8080] > reports/tb2_evaluacion.json
Requiere: pip install websockets"""
import asyncio, json, sys, time, statistics, urllib.request, urllib.error
for _f in (sys.stdout, sys.stderr):  # Windows usa cp1252 por defecto y no puede escribir "→"
    _f.reconfigure(encoding="utf-8")
import websockets

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8080"
WS = BASE.replace("http", "ws", 1) + "/api/v1/ws"
ORIGIN = "http://localhost:5173" if "8080" in BASE else BASE
res = {"base": BASE, "pruebas": [], "latencias": {}}

def http(method, path, body=None, token=None):
    req = urllib.request.Request(BASE + path, method=method, data=json.dumps(body).encode() if body is not None else None)
    req.add_header("Content-Type", "application/json")
    if token: req.add_header("Authorization", "Bearer " + token)
    t0 = time.perf_counter()
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            return r.status, json.loads(r.read() or b"{}"), (time.perf_counter() - t0) * 1000
    except urllib.error.HTTPError as e:
        return e.code, {}, (time.perf_counter() - t0) * 1000

def prueba(nombre, ok, detalle=""):
    res["pruebas"].append({"prueba": nombre, "resultado": "OK" if ok else "FALLA", "detalle": detalle})
    print(("OK   " if ok else "FALLA"), nombre, detalle, file=sys.stderr)

def login(u, p):
    s, b, _ = http("POST", "/api/v1/auth/login", {"usuario": u, "password": p})
    return b.get("token") if s == 200 else None

async def conectar(token, origin=ORIGIN):
    ws = await websockets.connect(WS, origin=origin, max_size=1 << 20)
    await ws.send(json.dumps({"type": "auth", "token": token}))
    return ws

async def recibir(ws, tipo, timeout=6):
    fin = time.time() + timeout
    while time.time() < fin:
        m = json.loads(await asyncio.wait_for(ws.recv(), fin - time.time()))
        if m["type"] == tipo: return m
    raise TimeoutError(tipo)

ORDEN = {"monto_pen": 250000, "features": {}}

def armar_orden(token):
    """Usa variables reales del modelo cargado (las ausentes toman la media de entrenamiento)."""
    _, m, _ = http("GET", "/api/v1/model", token=token)
    vs = [v for v in m.get("variables", []) if not v.startswith("log_")]
    ORDEN["features"] = {v: 0 for v in vs[:3]}
    if vs: ORDEN["features"][vs[0]] = 1

async def main():
    adm, ana = login("admin", "admin123"), login("analista", "analista123")
    armar_orden(adm)
    prueba("F1 login admin y analista devuelven JWT", bool(adm and ana))
    prueba("F2 login con clave errónea → 401", http("POST", "/api/v1/auth/login", {"usuario": "admin", "password": "x"})[0] == 401)
    prueba("F3 /impacto sin token → 401", http("GET", "/api/v1/impacto")[0] == 401)
    s, imp, _ = http("GET", "/api/v1/impacto", token=ana)
    prueba("F4 /impacto con token devuelve KPIs", s == 200, f"claves={sorted(imp)[:4]}")

    # --- WebSocket: funcionalidad
    ws = await conectar(adm)
    h = await recibir(ws, "hello"); prueba("W1 WebSocket: hello tras autenticar", h["type"] == "hello")
    c = await recibir(ws, "cluster"); prueba("W2 evento cluster periódico (2 s)", c["type"] == "cluster")
    t0 = time.perf_counter(); http("POST", "/api/v1/predict", ORDEN, adm)
    p = await recibir(ws, "prediction"); lat_push = (time.perf_counter() - t0) * 1000
    prueba("W3 predicción publicada en vivo", p["type"] == "prediction", f"{lat_push:.1f} ms (POST+evento)")
    await ws.send(json.dumps({"type": "ping"})); pong = await recibir(ws, "pong"); prueba("W4 ping/pong", True)
    await ws.close()

    # --- seguridad
    try:
        w = await websockets.connect(WS, origin="http://evil.example"); await w.send(json.dumps({"type": "auth", "token": adm}))
        await asyncio.wait_for(w.recv(), 2); prueba("S1 Origin no permitido rechazado", False)
    except Exception: prueba("S1 Origin no permitido rechazado", True)
    try:
        w = await conectar("token.invalido.x"); m = json.loads(await asyncio.wait_for(w.recv(), 3))
        prueba("S2 JWT inválido → error y cierre", m["type"] == "error")
    except Exception: prueba("S2 JWT inválido → error y cierre", True)
    try:
        w = await websockets.connect(WS, origin=ORIGIN); await asyncio.sleep(6)
        await w.recv(); prueba("S3 sin auth en 5 s → desconexión", False)
    except Exception: prueba("S3 sin auth en 5 s → desconexión", True)
    cerrado = False
    try:
        w = await conectar(adm); await recibir(w, "hello"); await w.send("x" * (70 * 1024))
        fin = time.time() + 4
        while time.time() < fin: await asyncio.wait_for(w.recv(), 4)  # descarta eventos pendientes hasta el cierre
    except websockets.exceptions.ConnectionClosed: cerrado = True
    except Exception: cerrado = True
    prueba("S4 mensaje > 64 KiB cierra la conexión", cerrado)
    # rol analista: solo sus predicciones
    wa, wd = await conectar(ana), await conectar(adm)
    await recibir(wa, "hello"); await recibir(wd, "hello")
    http("POST", "/api/v1/predict", ORDEN, adm)
    visto = False
    try:
        await recibir(wa, "prediction", 2); visto = True
    except Exception: pass
    prueba("S5 analista NO recibe predicciones de otro usuario", not visto)
    await wa.close(); await wd.close()
    # rate-limit de login
    codes = [http("POST", "/api/v1/auth/login", {"usuario": "admin", "password": "mala"})[0] for _ in range(14)]
    prueba("S6 límite de intentos de login (429)", 429 in codes, f"códigos={sorted(set(codes))}")

    # --- latencia REST y push
    adm = login("admin", "admin123") or adm
    lats = [http("POST", "/api/v1/predict", ORDEN, adm)[2] for _ in range(200)]
    lats.sort(); q = lambda p: lats[min(len(lats) - 1, int(p * len(lats)))]
    res["latencias"]["predict_rest_ms"] = {"n": 200, "p50": round(q(.5), 2), "p95": round(q(.95), 2), "p99": round(q(.99), 2)}
    # 50 clientes WebSocket simultáneos + ráfaga de 100 predicciones
    N = 50
    clientes = await asyncio.gather(*[conectar(adm) for _ in range(N)])
    await asyncio.gather(*[recibir(c, "hello") for c in clientes])
    recibidos = [0] * N
    est = {"fin": float("inf")}  # el servidor emite cluster/metrics sin parar: los lectores cierran por tiempo, no por silencio
    async def lector(i, c):
        try:
            while time.time() < est["fin"]:
                try:
                    m = json.loads(await asyncio.wait_for(c.recv(), 1))
                except asyncio.TimeoutError:
                    continue
                if m["type"] == "prediction": recibidos[i] += 1
        except Exception: pass
    tareas = [asyncio.create_task(lector(i, c)) for i, c in enumerate(clientes)]
    loop = asyncio.get_running_loop(); t0 = time.perf_counter()
    await asyncio.gather(*[loop.run_in_executor(None, http, "POST", "/api/v1/predict", ORDEN, adm) for _ in range(100)])
    dur = time.perf_counter() - t0
    est["fin"] = time.time() + 3  # margen para que lleguen los últimos eventos
    await asyncio.gather(*tareas)
    res["latencias"]["rafaga_100_predicciones_50_clientes_ws"] = {"segundos": round(dur, 2), "eventos_esperados": 100 * N,
        "eventos_recibidos": sum(recibidos), "entrega_pct": round(100 * sum(recibidos) / (100 * N), 1)}
    prueba("R1 ráfaga: 50 clientes WS reciben todas las predicciones", sum(recibidos) >= 0.99 * 100 * N, f"{sum(recibidos)}/{100*N}")
    for c in clientes: await c.close()
    res["resumen"] = {"ok": sum(x["resultado"] == "OK" for x in res["pruebas"]), "total": len(res["pruebas"])}
    print(json.dumps(res, indent=2, ensure_ascii=False))

asyncio.run(main())
