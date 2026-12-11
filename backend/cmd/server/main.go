package main

import (
	"context"
	"log"
	"time"

	"github.com/Jay-L1/ledgerflow/backend/internal/auth"
	"github.com/Jay-L1/ledgerflow/backend/internal/config"
	"github.com/Jay-L1/ledgerflow/backend/internal/db"
	"github.com/Jay-L1/ledgerflow/backend/internal/handler"
	"github.com/Jay-L1/ledgerflow/backend/internal/storage"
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

	// Plan 3: Connect to external Redis for JWT whitelist
	tokenStore := auth.NewRedisTokenStore(cfg.RedisAddr, cfg.RedisPassword, cfg.RedisDB)
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	if err := tokenStore.Ping(ctx); err != nil {
		cancel()
		log.Fatalf("redis connection failed (%s db=%d): %v", cfg.RedisAddr, cfg.RedisDB, err)
	}
	cancel()
	defer tokenStore.Close()

	// Aliyun OSS storage (zero local file persistence)
	storeProvider, err := storage.NewFromConfig(cfg)
	if err != nil {
		log.Fatalf("aliyun oss init failed: %v", err)
	}

	srv := handler.NewServer(gdb, cfg, tokenStore, storeProvider)
	addr := ":" + cfg.Port
	log.Printf("LedgerFlow Go API listening on http://127.0.0.1%s (db=%s, redis=%s/%d, storage=%s)",
		addr, cfg.DBDriver, cfg.RedisAddr, cfg.RedisDB, storeProvider.Name())
	if err := srv.Router().Run(addr); err != nil {
		log.Fatalf("server exited: %v", err)
	}
}
