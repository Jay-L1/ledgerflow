package config

import (
	"os"
	"path/filepath"
)

type Config struct {
	Port         string
	Env          string
	JWTSecret    string
	CORSOrigin   string
	DBDriver     string
	DBDSN        string
	UploadDir    string
	SeedDemoData bool
}

func Load() *Config {
	cfg := &Config{
		Port:         getEnv("APP_PORT", "8090"),
		Env:          getEnv("APP_ENV", "development"),
		JWTSecret:    getEnv("JWT_SECRET", "ledgerflow-dev-secret-change-in-production"),
		CORSOrigin:   getEnv("CORS_ORIGIN", "http://localhost:5173"),
		DBDriver:     getEnv("DB_DRIVER", "sqlite"),
		DBDSN:        getEnv("DB_DSN", "./data/ledgerflow.db"),
		UploadDir:    getEnv("UPLOAD_DIR", "./storage/uploads"),
		SeedDemoData: getEnv("SEED_DEMO_DATA", "true") == "true",
	}
	if cfg.DBDriver == "sqlite" && cfg.DBDSN != ":memory:" {
		_ = os.MkdirAll(filepath.Dir(cfg.DBDSN), 0o755)
	}
	_ = os.MkdirAll(cfg.UploadDir, 0o755)
	return cfg
}

func getEnv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}
