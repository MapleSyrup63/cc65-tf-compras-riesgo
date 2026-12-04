package api

import (
	"os"
	"path/filepath"
	"testing"
)

func TestImpactoYEvaluacion(t *testing.T) {
	e := newEnv(t, false)
	tok := e.login(t, "ana", "ana123")
	// sin reports/eda.json → 503 (no se cae)
	if r, _ := e.do(t, "GET", "/api/v1/impacto", tok, nil); r.StatusCode != 503 {
		t.Fatalf("sin eda.json: %d", r.StatusCode)
	}
	if r, _ := e.do(t, "GET", "/api/v1/impacto", "", nil); r.StatusCode != 401 {
		t.Fatalf("sin token: %d", r.StatusCode)
	}
	dir := e.api.cfg.ReportsDir
	os.WriteFile(filepath.Join(dir, "eda.json"), []byte(`{"total":{"ordenes":10,"riesgo":2},"por_departamento":{"LIMA":{"ordenes":10,"riesgo":2}},"otro":1}`), 0o644)
	// el reporte real mezcla objetos, números y textos en la raíz: debe seguir leyéndose
	os.WriteFile(filepath.Join(dir, "cluster_train_report.json"), []byte(`{"finalizado":"2026-11-21T07:21:24Z","nodos":3,
	  "random_forest":{"evaluacion":{"test":{"roc_auc":0.95}},"segundos":1.5},"logistic_regression":{"evaluacion":{"test":{"roc_auc":0.9}}}}`), 0o644)
	r, out := e.do(t, "GET", "/api/v1/impacto", tok, nil)
	if r.StatusCode != 200 || out["total"] == nil || out["por_departamento"] == nil {
		t.Fatalf("impacto: %d %v", r.StatusCode, out)
	}
	if _, ok := out["otro"]; ok {
		t.Fatal("solo deben salir las secciones conocidas")
	}
	ev, _ := out["evaluacion"].(map[string]any)
	rf, _ := ev["random_forest"].(map[string]any)
	if rf["roc_auc"] != 0.95 {
		t.Fatalf("evaluación: %v", out["evaluacion"])
	}
}
