package api

// WebSocket (RFC 6455) mínimo implementado con la biblioteca estándar: apretón de manos HTTP,
// tramas de texto, ping/pong y cierre. Cumple "API concentradora con WebSocket" del TB2 sin
// dependencias externas, igual que el JWT. Seguridad:
//   - el origen (Origin) debe estar en CORS_ORIGINS (evita el secuestro de WebSocket entre sitios);
//   - el JWT NO viaja en la URL (quedaría en registros): el primer mensaje del cliente es
//     {"type":"auth","token":"..."} y debe llegar en 5 s;
//   - tamaño máximo de mensaje de 64 KiB y cola acotada por cliente (si no lee, se le desconecta).

import (
	"bufio"
	"context"
	"crypto/sha1"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net"
	"net/http"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/grupo4-cc65/cc65-tf-compras-riesgo/internal/store"
)

var (
	wsPongWait  = 60 * time.Second // sin tráfico ni pong en este plazo se cierra la conexión
	wsPingEvery = 20 * time.Second
)

const (
	wsGUID       = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
	wsMaxMessage = 64 << 10
	wsAuthWait   = 5 * time.Second
	wsQueue      = 64

	opCont, opText, opBinary, opClose, opPing, opPong = 0x0, 0x1, 0x2, 0x8, 0x9, 0xA
)

// ---------------------------------------------------------------- conexión

type wsConn struct {
	c  net.Conn
	br *bufio.Reader
	mu sync.Mutex // serializa las escrituras (escritor + pong del lector)
}

func (w *wsConn) writeFrame(op byte, payload []byte) error {
	var hdr [10]byte
	hdr[0] = 0x80 | op
	n := len(payload)
	h := 2
	switch {
	case n < 126:
		hdr[1] = byte(n)
	case n < 1<<16:
		hdr[1] = 126
		binary.BigEndian.PutUint16(hdr[2:], uint16(n))
		h = 4
	default:
		hdr[1] = 127
		binary.BigEndian.PutUint64(hdr[2:], uint64(n))
		h = 10
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	w.c.SetWriteDeadline(time.Now().Add(5 * time.Second))
	if _, err := w.c.Write(hdr[:h]); err != nil {
		return err
	}
	_, err := w.c.Write(payload)
	return err
}

var errWSClosed = errors.New("websocket cerrado")

// readMessage devuelve el siguiente mensaje de texto completo. Atiende ping/pong/cierre.
func (w *wsConn) readMessage() ([]byte, error) {
	var msg []byte
	for {
		var h [2]byte
		if _, err := io.ReadFull(w.br, h[:]); err != nil {
			return nil, err
		}
		fin, op := h[0]&0x80 != 0, h[0]&0x0F
		masked := h[1]&0x80 != 0
		n := int64(h[1] & 0x7F)
		switch n {
		case 126:
			var b [2]byte
			if _, err := io.ReadFull(w.br, b[:]); err != nil {
				return nil, err
			}
			n = int64(binary.BigEndian.Uint16(b[:]))
		case 127:
			var b [8]byte
			if _, err := io.ReadFull(w.br, b[:]); err != nil {
				return nil, err
			}
			n = int64(binary.BigEndian.Uint64(b[:]))
		}
		if !masked { // los clientes DEBEN enmascarar (RFC 6455 §5.1)
			return nil, errors.New("trama sin máscara")
		}
		if n < 0 || n > wsMaxMessage || int64(len(msg))+n > wsMaxMessage {
			return nil, errors.New("mensaje demasiado grande")
		}
		var mask [4]byte
		if _, err := io.ReadFull(w.br, mask[:]); err != nil {
			return nil, err
		}
		payload := make([]byte, n)
		if _, err := io.ReadFull(w.br, payload); err != nil {
			return nil, err
		}
		for i := range payload {
			payload[i] ^= mask[i%4]
		}
		switch op {
		case opPing:
			w.c.SetReadDeadline(time.Now().Add(wsPongWait)) // un ping/pong prueba que el cliente sigue vivo
			w.writeFrame(opPong, payload)
		case opPong:
			w.c.SetReadDeadline(time.Now().Add(wsPongWait))
		case opClose:
			w.writeFrame(opClose, nil)
			return nil, errWSClosed
		case opText, opBinary, opCont:
			msg = append(msg, payload...)
			if fin {
				return msg, nil
			}
		default:
			return nil, errors.New("opcode no soportado")
		}
	}
}

// wsAccept calcula Sec-WebSocket-Accept.
func wsAccept(key string) string {
	h := sha1.Sum([]byte(key + wsGUID))
	return base64.StdEncoding.EncodeToString(h[:])
}

func (s *Server) originAllowed(r *http.Request) bool {
	o := r.Header.Get("Origin")
	if o == "" { // clientes que no son navegadores (pruebas, Postman) no envían Origin
		return true
	}
	for _, a := range s.cfg.AllowedOrigins {
		a = strings.TrimSpace(a)
		if a == "*" || a == o {
			return true
		}
	}
	// mismo origen (nginx del frontend sirve la SPA y hace proxy a la API)
	return strings.EqualFold(strings.TrimPrefix(strings.TrimPrefix(o, "https://"), "http://"), r.Host)
}

func upgrade(w http.ResponseWriter, r *http.Request) (*wsConn, error) {
	if !strings.EqualFold(r.Header.Get("Upgrade"), "websocket") ||
		!strings.Contains(strings.ToLower(r.Header.Get("Connection")), "upgrade") {
		return nil, errors.New("se esperaba una petición WebSocket")
	}
	if r.Header.Get("Sec-WebSocket-Version") != "13" {
		w.Header().Set("Sec-WebSocket-Version", "13")
		return nil, errors.New("versión de WebSocket no soportada")
	}
	key := r.Header.Get("Sec-WebSocket-Key")
	if key == "" {
		return nil, errors.New("falta Sec-WebSocket-Key")
	}
	hj, ok := w.(http.Hijacker)
	if !ok {
		return nil, errors.New("el servidor no permite hijack")
	}
	c, rw, err := hj.Hijack()
	if err != nil {
		return nil, err
	}
	resp := "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + wsAccept(key) + "\r\n\r\n"
	c.SetWriteDeadline(time.Now().Add(5 * time.Second))
	if _, err := c.Write([]byte(resp)); err != nil {
		c.Close()
		return nil, err
	}
	return &wsConn{c: c, br: rw.Reader}, nil
}

// ---------------------------------------------------------------- hub (difusión)

// event es un mensaje a difundir. full lo reciben los administradores; lite el resto
// (nil = solo administradores). owner != "" restringe lite a ese usuario.
type event struct {
	full, lite []byte
	owner      string
}

type wsClient struct {
	conn *wsConn
	user string
	rol  string
	send chan []byte
}

type hub struct {
	mu      sync.RWMutex
	clients map[*wsClient]struct{}
	n       atomic.Int32
	dropped atomic.Int64
}

func newHub() *hub { return &hub{clients: map[*wsClient]struct{}{}} }

func (h *hub) add(c *wsClient) {
	h.mu.Lock()
	h.clients[c] = struct{}{}
	h.mu.Unlock()
	h.n.Add(1)
}

func (h *hub) remove(c *wsClient) {
	h.mu.Lock()
	if _, ok := h.clients[c]; ok {
		delete(h.clients, c)
		h.n.Add(-1)
	}
	h.mu.Unlock()
}

// Count es barato (atómico): permite no calcular eventos si nadie escucha.
func (h *hub) Count() int { return int(h.n.Load()) }

func (h *hub) publish(ev event) {
	if h.Count() == 0 {
		return
	}
	h.mu.RLock()
	defer h.mu.RUnlock()
	for c := range h.clients {
		var b []byte
		switch {
		case c.rol == "admin":
			b = ev.full
		case ev.lite != nil && (ev.owner == "" || ev.owner == c.user):
			b = ev.lite
		}
		if b == nil {
			continue
		}
		select {
		case c.send <- b:
		default: // cliente lento: se descarta el mensaje (no se frena al coordinador)
			h.dropped.Add(1)
		}
	}
}

func envelope(typ string, data any) []byte {
	b, _ := json.Marshal(map[string]any{"type": typ, "ts": time.Now(), "data": data})
	return b
}

func (h *hub) broadcast(typ string, data any) {
	if h.Count() == 0 {
		return
	}
	b := envelope(typ, data)
	h.publish(event{full: b, lite: b})
}

// ---------------------------------------------------------------- manejador

func (s *Server) handleWS(w http.ResponseWriter, r *http.Request) {
	if !s.originAllowed(r) {
		writeErr(w, http.StatusForbidden, "origen no permitido")
		return
	}
	if s.hub.Count() >= 200 {
		writeErr(w, http.StatusServiceUnavailable, "demasiadas conexiones WebSocket")
		return
	}
	conn, err := upgrade(w, r)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	defer conn.c.Close()

	// 1) autenticación por primer mensaje
	conn.c.SetReadDeadline(time.Now().Add(wsAuthWait))
	raw, err := conn.readMessage()
	if err != nil {
		return
	}
	var in struct{ Type, Token string }
	var cl *claims
	if json.Unmarshal(raw, &in) != nil || in.Type != "auth" {
		conn.writeFrame(opText, envelope("error", map[string]string{"error": "el primer mensaje debe ser {\"type\":\"auth\",\"token\":\"...\"}"}))
		return
	}
	if cl, err = s.parseJWT(in.Token); err != nil {
		conn.writeFrame(opText, envelope("error", map[string]string{"error": err.Error()}))
		return
	}
	c := &wsClient{conn: conn, user: cl.Sub, rol: cl.Rol, send: make(chan []byte, wsQueue)}
	hello := map[string]any{"usuario": cl.Sub, "rol": cl.Rol, "expira": time.Unix(cl.Exp, 0)}
	if m := s.models.Load(); m != nil {
		hello["modelo"] = m.Version
	}
	conn.writeFrame(opText, envelope("hello", hello))
	s.hub.add(c)
	defer s.hub.remove(c)
	log.Printf("[ws] %s (%s) conectado; clientes=%d", c.user, c.rol, s.hub.Count())
	defer func() { log.Printf("[ws] %s desconectado; clientes=%d", c.user, s.hub.Count()) }()

	// estado inicial inmediato (sin esperar al siguiente latido del difusor)
	if b := s.snapshotCluster(); b != nil {
		conn.writeFrame(opText, b)
	}
	conn.writeFrame(opText, envelope("metrics", s.metricsLite()))

	// 2) escritor: mensajes en cola + ping periódico; termina si falla la escritura
	done := make(chan struct{})
	go func() {
		defer close(done)
		t := time.NewTicker(wsPingEvery)
		defer t.Stop()
		for {
			select {
			case b := <-c.send:
				if conn.writeFrame(opText, b) != nil {
					return
				}
			case <-t.C:
				if conn.writeFrame(opPing, nil) != nil {
					return
				}
			case <-done:
				return
			}
		}
	}()

	// 3) lector: renueva el plazo con cada mensaje o pong; el cliente puede pedir "ping"
	for {
		conn.c.SetReadDeadline(time.Now().Add(wsPongWait))
		msg, err := conn.readMessage()
		if err != nil {
			break
		}
		var m struct{ Type string }
		if json.Unmarshal(msg, &m) == nil && m.Type == "ping" {
			select {
			case c.send <- envelope("pong", nil):
			default:
			}
		}
	}
	select {
	case <-done:
	default:
		conn.c.Close()
		<-done
	}
}

// ---------------------------------------------------------------- difusor periódico

func (s *Server) snapshotCluster() []byte {
	if s.cl == nil {
		return nil
	}
	st := s.cl.Status()
	return envelope("cluster", map[string]any{"nodos": st, "sanos": len(s.cl.Healthy()), "total": len(st)})
}

// metricsLite: latencias de /predict, caché y recursos del coordinador.
func (s *Server) metricsLite() map[string]any {
	var ms runtime.MemStats
	runtime.ReadMemStats(&ms)
	out := map[string]any{
		"uptime_seg": time.Since(s.started).Seconds(),
		"goroutines": runtime.NumGoroutine(), "heap_mb": float64(ms.HeapAlloc) / (1 << 20), "num_cpu": runtime.NumCPU(),
		"cache_predict":            map[string]int64{"hits": s.cacheHit.Load(), "misses": s.cacheMis.Load()},
		"ws_clientes":              s.hub.Count(),
		"predicciones_descartadas": s.dropped.Load(),
	}
	if rec, ok := s.routes["POST /api/v1/predict"]; ok {
		out["predict"] = rec.stats()
	}
	if m := s.models.Load(); m != nil {
		out["modelo"] = m.Version
	}
	return out
}

// broadcaster difunde estado del clúster y métricas cada 2 s mientras haya clientes conectados.
func (s *Server) broadcaster(ctx context.Context, every time.Duration) {
	t := time.NewTicker(every)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			if s.hub.Count() == 0 {
				continue
			}
			if b := s.snapshotCluster(); b != nil {
				s.hub.publish(event{full: b, lite: b})
			}
			s.hub.broadcast("metrics", s.metricsLite())
		}
	}
}

// publishTrain difunde el estado de un entrenamiento: el log completo solo a administradores.
func (s *Server) publishTrain(e store.Entrenamiento) {
	if s.hub.Count() == 0 {
		return
	}
	lite := e
	lite.Log = nil
	s.hub.publish(event{full: envelope("train", e), lite: envelope("train", lite)})
}

// publishPrediction difunde una predicción: la ve su autor y los administradores.
func (s *Server) publishPrediction(user string, resp *PredictResp, in predictReq) {
	if s.hub.Count() == 0 {
		return
	}
	d := map[string]any{"usuario": user, "score_rf": resp.ScoreRF, "score_lr": resp.ScoreLR, "nivel": resp.Nivel,
		"riesgo": resp.Riesgo, "latencia_ms": resp.LatenciaMS, "cache": resp.Cache}
	if in.MontoPEN != nil {
		d["monto_pen"] = *in.MontoPEN
	}
	b := envelope("prediction", d)
	s.hub.publish(event{full: b, lite: b, owner: user})
}
