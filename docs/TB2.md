# TB2 — SPA, integración con la API concentradora y evaluación experimental

## Cómo ejecutar
```bash
docker compose build api web
docker compose up -d                 # nodos tardan ~30 s en cargar el dataset
# SPA:      http://localhost:3000    (nginx, proxy same-origin a la API, incluido WebSocket)
# Swagger:  http://localhost:8080/docs
# Usuarios de demostración: admin / admin123 · analista / analista123
```
Desarrollo de la SPA: `cd web && npm install && npm run dev` (http://localhost:5173, proxy a la API en :8080).

## Arquitectura
`Navegador (React SPA) ⇄ nginx :3000 ⇄ API Go :8080 (REST + WebSocket) ⇄ 3 nodos ML (TCP/gob) · MongoDB · Redis`

| Pantalla | Rol | Qué muestra | Origen de datos |
|---|---|---|---|
| Impacto social | admin, analista | KPIs, dinero expuesto, efecto de priorizar con el modelo | `GET /api/v1/impacto` |
| Simulador de órdenes | admin, analista | parámetros desde la UI → riesgo, scores RF/LR, nivel | `POST /api/v1/predict` + evento WS `prediction` |
| Entrenamiento | admin | parámetros, fases en vivo, AUC, tareas por nodo, historial | `POST /api/v1/train` + eventos WS `train` |
| Clúster y seguridad | admin | salud/latencia de nodos, p50/p95/p99, conexiones WS | eventos WS `cluster`, `metrics` |

## Políticas de seguridad de la API (TB2)
- JWT HS256 con expiración; en WebSocket **el token viaja en el primer mensaje, nunca en la URL** (plazo 5 s).
- Validación de `Origin` contra `CORS_ORIGINS`; mensajes ≤ 64 KiB; cola acotada por cliente; ping/pong.
- Filtrado por rol en el hub: el registro de entrenamiento solo llega a admin; el analista solo ve sus predicciones.
- Límite de 10 intentos de login por minuto e IP (429).
- nginx: CSP, X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy.

## Evaluación experimental
`python3 scripts/eval_tb2.py > reports/tb2_evaluacion.json` (requiere `pip install websockets`) ejecuta 15 pruebas:
funcionalidad (F1–F4, W1–W4), seguridad (S1–S6) y carga (R1: 50 clientes WebSocket + ráfaga de 100 predicciones).
Corrida de desarrollo (`reports/tb2_evaluacion_dev.json`): 15/15 OK; `/predict` p50 0.56 ms, p95 0.73 ms; entrega WebSocket 5,000/5,000 eventos.
**Repetir contra `docker compose` antes de entregar** y usar esa salida como evidencia final.
