.PHONY: dev dev-api dev-web test build clean

dev-api:
	cd backend && go run ./cmd/server

dev-web:
	cd frontend && npm run dev

dev:
	@echo "Starting Go API (:8090) and Vite Web (:5173)..."
	@trap 'kill 0' INT TERM EXIT; \
	(cd backend && go run ./cmd/server) & \
	(cd frontend && npm run dev) & \
	wait

test:
	cd backend && go test -v ./...
	cd frontend && npm run typecheck && npm run build

build:
	cd backend && go build -o bin/ledgerflow-server ./cmd/server
	cd frontend && npm run build

clean:
	rm -rf backend/bin frontend/dist
