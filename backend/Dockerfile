FROM golang:1.25-alpine AS builder
WORKDIR /app
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -o /ledgerflow-server ./cmd/server

FROM alpine:3.20
RUN apk add --no-cache ca-certificates tzdata
ENV TZ=Asia/Shanghai
WORKDIR /app
COPY --from=builder /ledgerflow-server ./ledgerflow-server
RUN mkdir -p /app/storage/uploads
EXPOSE 8080
CMD ["./ledgerflow-server"]
