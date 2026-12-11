package main

import (
	"log"

	"github.com/Jay-L1/ledgerflow/backend/internal/config"
	"github.com/Jay-L1/ledgerflow/backend/internal/db"
	"github.com/Jay-L1/ledgerflow/backend/internal/handler"
)

func main() {
	cfg := config.Load()
	gdb, err := db.Open(cfg)
	if err != nil {
		log.Fatalf("database init failed: %v", err)
	}

	if cfg.SeedDemoData {
		if err := db.SeedDemoData(gdb); err != nil {
			log.Fatalf("seed demo data failed: %v", err)
		}
	} else {
		if err := db.SeedDefaults(gdb); err != nil {
			log.Fatalf("seed defaults failed: %v", err)
		}
	}

	srv := handler.NewServer(gdb, cfg)
	addr := ":" + cfg.Port
	log.Printf("LedgerFlow Go API listening on http://127.0.0.1%s (driver=%s)", addr, cfg.DBDriver)
	if err := srv.Router().Run(addr); err != nil {
		log.Fatalf("server exited: %v", err)
	}
}
