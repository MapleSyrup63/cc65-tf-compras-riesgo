package api

import (
	"bufio"
	"crypto/rand"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"strings"
	"testing"
	"time"
)

// wsTestClient es un cliente WebSocket mínimo (con enmascarado) para probar el servidor.
type wsTestClient struct {
	t  *testing.T
	c  net.Conn
	br *bufio.Reader
}

func dialWS(t *testing.T, e *env, origin string) (*wsTestClient, string) {
	t.Helper()
	c, err := net.Dial("tcp", strings.TrimPrefix(e.srv.URL, "http://"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { c.Close() })
	var k [16]byte
	rand.Read(k[:])
	key := base64.StdEncoding.EncodeToString(k[:])
	req := "GET /api/v1/ws HTTP/1.1\r\nHost: " + strings.TrimPrefix(e.srv.URL, "http://") +
		"\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: " + key + "\r\n"
	if origin != "" {
		req += "Origin: " + origin + "\r\n"
	}
	c.Write([]byte(req + "\r\n"))
	br := bufio.NewReader(c)
	resp, err := http.ReadResponse(br, nil)
	if err != nil {
		t.Fatal(err)
	}
	if resp.StatusCode == http.StatusSwitchingProtocols && resp.Header.Get("Sec-WebSocket-Accept") != wsAccept(key) {
		t.Fatalf("Sec-WebSocket-Accept incorrecto")
	}
	return &wsTestClient{t, c, br}, resp.Status
}

func (w *wsTestClient) send(v any) {
	b, _ := json.Marshal(v)
	var hdr []byte
	hdr = append(hdr, 0x81)
	switch {
	case len(b) < 126:
		hdr = append(hdr, 0x80|byte(len(b)))
	default:
		hdr = append(hdr, 0x80|126, 0, 0)
		binary.BigEndian.PutUint16(hdr[2:], uint16(len(b)))
	}
	mask := [4]byte{1, 2, 3, 4}
	hdr = append(hdr, mask[:]...)
	for i := range b {
		b[i] ^= mask[i%4]
	}
	w.c.Write(append(hdr, b...))
}

// recv lee el siguiente mensaje de texto del servidor (sin máscara).
func (w *wsTestClient) recv(wait time.Duration) (map[string]any, error) {
	w.c.SetReadDeadline(time.Now().Add(wait))
	var h [2]byte
	if _, err := io.ReadFull(w.br, h[:]); err != nil {
		return nil, err
	}
	n := int(h[1] & 0x7F)
	if n == 126 {
		var b [2]byte
		io.ReadFull(w.br, b[:])
		n = int(binary.BigEndian.Uint16(b[:]))
	} else if n == 127 {
		var b [8]byte
		io.ReadFull(w.br, b[:])
		n = int(binary.BigEndian.Uint64(b[:]))
	}
	p := make([]byte, n)
	if _, err := io.ReadFull(w.br, p); err != nil {
		return nil, err
	}
	if h[0]&0x0F == opPing { // responder como un navegador: pong enmascarado
		w.c.Write([]byte{0x8A, 0x80, 1, 2, 3, 4})
	}
	if h[0]&0x0F != opText {
		return w.recv(wait) // ping/pong
	}
	var out map[string]any
	return out, json.Unmarshal(p, &out)
}

// until lee mensajes hasta encontrar uno del tipo indicado.
func (w *wsTestClient) until(typ string, wait time.Duration) map[string]any {
	w.t.Helper()
	end := time.Now().Add(wait)
	for time.Now().Before(end) {
		m, err := w.recv(time.Until(end))
		if err != nil {
			w.t.Fatalf("esperando %q: %v", typ, err)
		}
		if m["type"] == typ {
			return m
		}
	}
	w.t.Fatalf("no llegó %q", typ)
	return nil
}

func TestWebSocketAutenticacionYOrigen(t *testing.T) {
	e := newEnv(t, false)
	// origen no permitido → 403 antes del upgrade
	if _, st := dialWS(t, e, "http://malo.example"); !strings.Contains(st, "403") {
		t.Fatalf("origen malo: %s", st)
	}
	// token inválido → mensaje de error y cierre
	w, st := dialWS(t, e, "http://localhost:5173")
	if !strings.Contains(st, "101") {
		t.Fatalf("upgrade: %s", st)
	}
	w.send(map[string]string{"type": "auth", "token": "falso"})
	if m := w.until("error", 2*time.Second); m == nil {
		t.Fatal("sin error")
	}
	// primer mensaje que no es auth → error
	w2, _ := dialWS(t, e, "")
	w2.send(map[string]string{"type": "ping"})
	w2.until("error", 2*time.Second)
	// token válido → hello con usuario y rol
	w3, _ := dialWS(t, e, "http://localhost:5173")
	w3.send(map[string]string{"type": "auth", "token": e.login(t, "ana", "ana123")})
	h := w3.until("hello", 2*time.Second)
	if d := h["data"].(map[string]any); d["usuario"] != "ana" || d["rol"] != "analista" {
		t.Fatalf("hello: %v", h)
	}
	w3.send(map[string]string{"type": "ping"})
	w3.until("pong", 2*time.Second)
	// sin clúster no hay evento cluster, pero sí métricas
	w3.until("metrics", 2*time.Second)
}

func TestWebSocketEventosYRoles(t *testing.T) {
	e := newEnv(t, true)
	admin := e.login(t, "admin", "admin123")
	ana := e.login(t, "ana", "ana123")

	wa, _ := dialWS(t, e, "")
	wa.send(map[string]string{"type": "auth", "token": admin})
	wa.until("hello", 2*time.Second)
	wn, _ := dialWS(t, e, "")
	wn.send(map[string]string{"type": "auth", "token": ana})
	wn.until("hello", 2*time.Second)

	// estado del clúster inmediato para ambos
	for _, w := range []*wsTestClient{wa, wn} {
		m := w.until("cluster", 5*time.Second)
		if d := m["data"].(map[string]any); d["total"].(float64) != 2 {
			t.Fatalf("cluster: %v", d)
		}
	}

	// entrenamiento: el admin recibe el log; el analista, no
	if r, out := e.do(t, "POST", "/api/v1/train", admin, map[string]any{"trees": 6, "depth": 5, "sample": 2000, "epochs": 1, "batch": 128}); r.StatusCode != 202 {
		t.Fatalf("train: %d %v", r.StatusCode, out)
	}
	adminLog, anaLog, done := false, false, false
	for i := 0; i < 400 && !done; i++ {
		m := wa.until("train", 15*time.Second)
		d := m["data"].(map[string]any)
		if l, _ := d["log"].([]any); len(l) > 0 {
			adminLog = true
		}
		done = d["estado"] == "completado"
	}
	if !done || !adminLog {
		t.Fatalf("admin: completado=%v log=%v", done, adminLog)
	}
	for i := 0; i < 400; i++ {
		m := wn.until("train", 5*time.Second)
		d := m["data"].(map[string]any)
		if l, _ := d["log"].([]any); len(l) > 0 {
			anaLog = true
		}
		if d["estado"] == "completado" {
			break
		}
	}
	if anaLog {
		t.Fatal("el analista no debe recibir el log del entrenamiento")
	}

	// predicción de ana: la ven ana y admin; la de admin NO la ve ana
	body := map[string]any{"monto_pen": 4200}
	e.do(t, "POST", "/api/v1/predict", ana, body)
	if m := wn.until("prediction", 3*time.Second); m["data"].(map[string]any)["usuario"] != "ana" {
		t.Fatalf("ana: %v", m)
	}
	if m := wa.until("prediction", 3*time.Second); m["data"].(map[string]any)["usuario"] != "ana" {
		t.Fatalf("admin: %v", m)
	}
	e.do(t, "POST", "/api/v1/predict", admin, map[string]any{"monto_pen": 9999})
	wa.until("prediction", 3*time.Second)
	for {
		m, err := wn.recv(700 * time.Millisecond)
		if err != nil {
			break // no llegó nada de admin: correcto
		}
		if m["type"] == "prediction" {
			t.Fatalf("ana recibió la predicción de otro usuario: %v", m)
		}
	}
}

// Regresión: con pongs del cliente la conexión sobrevive más que wsPongWait aunque no haya mensajes de texto.
func TestWebSocketSobreviveConPong(t *testing.T) {
	oldW, oldP := wsPongWait, wsPingEvery
	wsPongWait, wsPingEvery = 400*time.Millisecond, 100*time.Millisecond
	t.Cleanup(func() { wsPongWait, wsPingEvery = oldW, oldP })

	e := newEnv(t, false)
	admin := e.login(t, "admin", "admin123")
	w, _ := dialWS(t, e, "")
	w.send(map[string]string{"type": "auth", "token": admin})
	w.until("hello", 2*time.Second)

	end := time.Now().Add(1500 * time.Millisecond) // > 3 × wsPongWait
	for time.Now().Before(end) {
		if _, err := w.recv(150 * time.Millisecond); err != nil {
			if ne, ok := err.(net.Error); ok && ne.Timeout() {
				continue // sin mensajes de texto: normal
			}
			t.Fatalf("la conexión se cerró pese a responder pings: %v", err)
		}
	}
}
