# Video Transcoder

A video transcoding service that converts videos to multi-resolution HLS format.

## Features

- Multi-resolution HLS transcoding (1080p, 720p, 480p, 360p)
- Background job processing with BullMQ
- Real-time progress tracking
- S3-compatible storage (MinIO)
- Web UI with drag-and-drop upload
- Docker support

## Tech Stack

- NestJS + TypeScript
- FFmpeg
- Redis + BullMQ
- MinIO (S3)
- Docker

## Quick Start

```bash
# Start all services
docker compose up --build

# Access the application
# Frontend: http://localhost:8080
# API: http://localhost:3000
```

## API Endpoints

- `POST /upload` - Get presigned upload URL
- `POST /upload/transcode` - Start transcoding job
- `GET /upload/jobs` - List all jobs
- `GET /upload/jobs/:id` - Get job status
- `DELETE /upload/jobs/:id` - Delete job

## Local Development

```bash
npm install
docker compose up redis minio -d
npm run start:dev
python3 -m http.server 8080 --directory frontend
```

## License

MIT
