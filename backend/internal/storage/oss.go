package storage

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/url"
	"sync"
	"time"

	"github.com/Jay-L1/ledgerflow/backend/internal/config"
	"github.com/aliyun/aliyun-oss-go-sdk/oss"
)

var ErrStorageNotConfigured = errors.New("尚未配置阿里云 OSS（请在 .env 中填写 OSS_ENDPOINT / OSS_BUCKET / OSS_ACCESS_KEY_ID / OSS_ACCESS_KEY_SECRET）")

type Provider interface {
	Upload(ctx context.Context, objectKey string, r io.Reader, contentType string) error
	SignURL(ctx context.Context, objectKey string, originalName string, forceDownload bool, ttl time.Duration) (string, error)
	Delete(ctx context.Context, objectKey string) error
	Name() string
}

// AliyunOSSProvider streams uploads directly to Aliyun OSS with zero local disk writes.
type AliyunOSSProvider struct {
	bucket *oss.Bucket
}

func NewFromConfig(cfg *config.Config) (Provider, error) {
	if !cfg.HasOSSConfig() {
		return &UnconfiguredProvider{}, nil
	}
	client, err := oss.New(cfg.OSSEndpoint, cfg.OSSAccessKeyID, cfg.OSSAccessKeySecret)
	if err != nil {
		return nil, fmt.Errorf("init aliyun oss client: %w", err)
	}
	bucket, err := client.Bucket(cfg.OSSBucket)
	if err != nil {
		return nil, fmt.Errorf("init aliyun oss bucket: %w", err)
	}
	return &AliyunOSSProvider{bucket: bucket}, nil
}

func (p *AliyunOSSProvider) Name() string {
	return "aliyun-oss"
}

func (p *AliyunOSSProvider) Upload(_ context.Context, objectKey string, r io.Reader, contentType string) error {
	opts := make([]oss.Option, 0, 1)
	if contentType != "" {
		opts = append(opts, oss.ContentType(contentType))
	}
	return p.bucket.PutObject(objectKey, r, opts...)
}

func (p *AliyunOSSProvider) SignURL(_ context.Context, objectKey string, originalName string, forceDownload bool, ttl time.Duration) (string, error) {
	secs := int64(ttl.Seconds())
	if secs <= 0 {
		secs = 900
	}
	opts := make([]oss.Option, 0, 1)
	if forceDownload && originalName != "" {
		disp := fmt.Sprintf("attachment; filename*=UTF-8''%s", url.PathEscape(originalName))
		opts = append(opts, oss.ResponseContentDisposition(disp))
	}
	return p.bucket.SignURL(objectKey, oss.HTTPGet, secs, opts...)
}

func (p *AliyunOSSProvider) Delete(_ context.Context, objectKey string) error {
	return p.bucket.DeleteObject(objectKey)
}

// UnconfiguredProvider rejects file operations clearly instead of ever falling back to local disk.
type UnconfiguredProvider struct{}

func (u *UnconfiguredProvider) Name() string { return "unconfigured-oss" }
func (u *UnconfiguredProvider) Upload(_ context.Context, _ string, _ io.Reader, _ string) error {
	return ErrStorageNotConfigured
}
func (u *UnconfiguredProvider) SignURL(_ context.Context, _ string, _ string, _ bool, _ time.Duration) (string, error) {
	return "", ErrStorageNotConfigured
}
func (u *UnconfiguredProvider) Delete(_ context.Context, _ string) error {
	return ErrStorageNotConfigured
}

// MemoryProvider is an in-memory storage mock used in unit/integration tests.
type MemoryProvider struct {
	mu      sync.RWMutex
	objects map[string][]byte
}

func NewMemoryProvider() *MemoryProvider {
	return &MemoryProvider{objects: make(map[string][]byte)}
}

func (m *MemoryProvider) Name() string { return "memory-oss-mock" }

func (m *MemoryProvider) Upload(_ context.Context, objectKey string, r io.Reader, _ string) error {
	b, err := io.ReadAll(r)
	if err != nil {
		return err
	}
	m.mu.Lock()
	m.objects[objectKey] = b
	m.mu.Unlock()
	return nil
}

func (m *MemoryProvider) SignURL(_ context.Context, objectKey string, originalName string, forceDownload bool, ttl time.Duration) (string, error) {
	m.mu.RLock()
	_, ok := m.objects[objectKey]
	m.mu.RUnlock()
	if !ok {
		return "", errors.New("object not found")
	}
	dl := "0"
	if forceDownload {
		dl = "1"
	}
	return fmt.Sprintf("https://mock-oss.example.com/%s?expires=%d&download=%s&name=%s",
		objectKey, int64(ttl.Seconds()), dl, url.QueryEscape(originalName)), nil
}

func (m *MemoryProvider) Delete(_ context.Context, objectKey string) error {
	m.mu.Lock()
	delete(m.objects, objectKey)
	m.mu.Unlock()
	return nil
}

func (m *MemoryProvider) Has(objectKey string) bool {
	m.mu.RLock()
	defer m.mu.RUnlock()
	_, ok := m.objects[objectKey]
	return ok
}
