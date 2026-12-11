package config

import (
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/joho/godotenv"
)

type Config struct {
	Port         string
	Env          string
	JWTSecret    string
	CORSOrigin   string
	DBDriver     string
	DBDSN        string
	SeedDemoData bool

	// Redis (JWT Whitelist — Auth Plan 3)
	RedisAddr     string
	RedisPassword string
	RedisDB       int
	TokenTTLHours int

	// Aliyun OSS (Zero Local Storage)
	OSSEndpoint        string
	OSSBucket          string
	OSSAccessKeyID     string
	OSSAccessKeySecret string
	OSSPrefix          string
	OSSSignTTLSeconds  int
}

func Load() *Config {
	// Load .env files for local development without overriding real OS/container env vars.
	if os.Getenv("APP_ENV") != "test" && os.Getenv("LEDGERFLOW_SKIP_DOTENV") != "true" {
		_ = godotenv.Load(".env")
		_ = godotenv.Load("../.env")
	}

	prefix := strings.TrimSpace(getEnv("OSS_PREFIX", "ledgerflow/"))
	if prefix != "" && !strings.HasSuffix(prefix, "/") {
		prefix += "/"
	}
	prefix = strings.TrimPrefix(prefix, "/")

	cfg := &Config{
		Port:               getEnv("APP_PORT", "8090"),
		Env:                getEnv("APP_ENV", "development"),
		JWTSecret:          getEnv("JWT_SECRET", "ledgerflow-dev-secret-change-in-production"),
		CORSOrigin:         getEnv("CORS_ORIGIN", "http://localhost:5173"),
		DBDriver:           getEnv("DB_DRIVER", "sqlite"),
		DBDSN:              getEnv("DB_DSN", "./data/ledgerflow.db"),
		SeedDemoData:       getEnv("SEED_DEMO_DATA", "true") == "true",
		RedisAddr:          getEnv("REDIS_ADDR", "127.0.0.1:6379"),
		RedisPassword:      os.Getenv("REDIS_PASSWORD"),
		RedisDB:            getEnvInt("REDIS_DB", 0),
		TokenTTLHours:      getEnvInt("TOKEN_TTL_HOURS", 168),
		OSSEndpoint:        strings.TrimSpace(os.Getenv("OSS_ENDPOINT")),
		OSSBucket:          strings.TrimSpace(os.Getenv("OSS_BUCKET")),
		OSSAccessKeyID:     strings.TrimSpace(os.Getenv("OSS_ACCESS_KEY_ID")),
		OSSAccessKeySecret: strings.TrimSpace(os.Getenv("OSS_ACCESS_KEY_SECRET")),
		OSSPrefix:          prefix,
		OSSSignTTLSeconds:  getEnvInt("OSS_SIGN_TTL_SECONDS", 900),
	}
	if cfg.TokenTTLHours <= 0 {
		cfg.TokenTTLHours = 168
	}
	if cfg.OSSSignTTLSeconds <= 0 {
		cfg.OSSSignTTLSeconds = 900
	}
	if cfg.DBDriver == "sqlite" && cfg.DBDSN != ":memory:" {
		_ = os.MkdirAll(filepath.Dir(cfg.DBDSN), 0o755)
	}
	return cfg
}

func (c *Config) HasOSSConfig() bool {
	return c.OSSEndpoint != "" && c.OSSBucket != "" && c.OSSAccessKeyID != "" && c.OSSAccessKeySecret != ""
}

func getEnv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func getEnvInt(key string, fallback int) int {
	v := strings.TrimSpace(os.Getenv(key))
	if v == "" {
		return fallback
	}
	n, err := strconv.Atoi(v)
	if err != nil {
		return fallback
	}
	return n
}
