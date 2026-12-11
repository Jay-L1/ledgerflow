package auth

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/redis/go-redis/v9"
)

type TokenMeta struct {
	UserID  uint   `json:"user_id"`
	IP      string `json:"ip"`
	UA      string `json:"ua"`
	LoginAt string `json:"login_at"`
}

type TokenStore interface {
	SaveToken(ctx context.Context, userID uint, jti string, meta TokenMeta, ttl time.Duration) error
	ValidateToken(ctx context.Context, jti string) (bool, error)
	RevokeToken(ctx context.Context, userID uint, jti string) error
	RevokeAllUserTokens(ctx context.Context, userID uint) error
	Ping(ctx context.Context) error
	Close() error
}

type RedisTokenStore struct {
	client *redis.Client
	prefix string
}

func NewRedisTokenStore(addr, password string, db int) *RedisTokenStore {
	cli := redis.NewClient(&redis.Options{
		Addr:         addr,
		Password:     password,
		DB:           db,
		DialTimeout:  3 * time.Second,
		ReadTimeout:  2 * time.Second,
		WriteTimeout: 2 * time.Second,
	})
	return &RedisTokenStore{
		client: cli,
		prefix: "ledgerflow:auth:",
	}
}

func (s *RedisTokenStore) tokenKey(jti string) string {
	return s.prefix + "token:" + jti
}

func (s *RedisTokenStore) userSetKey(userID uint) string {
	return fmt.Sprintf("%suser:%d:tokens", s.prefix, userID)
}

func (s *RedisTokenStore) Ping(ctx context.Context) error {
	return s.client.Ping(ctx).Err()
}

func (s *RedisTokenStore) Close() error {
	return s.client.Close()
}

func (s *RedisTokenStore) SaveToken(ctx context.Context, userID uint, jti string, meta TokenMeta, ttl time.Duration) error {
	payload, err := json.Marshal(meta)
	if err != nil {
		return err
	}
	pipe := s.client.Pipeline()
	pipe.Set(ctx, s.tokenKey(jti), payload, ttl)
	pipe.SAdd(ctx, s.userSetKey(userID), jti)
	pipe.Expire(ctx, s.userSetKey(userID), ttl)
	_, err = pipe.Exec(ctx)
	return err
}

func (s *RedisTokenStore) ValidateToken(ctx context.Context, jti string) (bool, error) {
	if jti == "" {
		return false, nil
	}
	n, err := s.client.Exists(ctx, s.tokenKey(jti)).Result()
	if err != nil {
		return false, err
	}
	return n > 0, nil
}

func (s *RedisTokenStore) RevokeToken(ctx context.Context, userID uint, jti string) error {
	if jti == "" {
		return nil
	}
	pipe := s.client.Pipeline()
	pipe.Del(ctx, s.tokenKey(jti))
	if userID > 0 {
		pipe.SRem(ctx, s.userSetKey(userID), jti)
	}
	_, err := pipe.Exec(ctx)
	return err
}

func (s *RedisTokenStore) RevokeAllUserTokens(ctx context.Context, userID uint) error {
	setKey := s.userSetKey(userID)
	jtis, err := s.client.SMembers(ctx, setKey).Result()
	if err != nil {
		return err
	}
	pipe := s.client.Pipeline()
	for _, jti := range jtis {
		if jti != "" {
			pipe.Del(ctx, s.tokenKey(jti))
		}
	}
	pipe.Del(ctx, setKey)
	_, err = pipe.Exec(ctx)
	return err
}
