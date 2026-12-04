package ml

import (
	"math"
	"testing"
)

func TestAUCAPClaseUnica(t *testing.T) {
	auc, ap := AUCAP([]float64{0.1, 0.9, 0.5}, []uint8{0, 0, 0})
	if math.IsNaN(auc) || math.IsNaN(ap) {
		t.Fatalf("no debe devolver NaN: %v %v", auc, ap)
	}
}
