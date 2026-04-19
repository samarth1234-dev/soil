# Soil Manager

Full stack soil monitoring app with:
- Frontend: React + Vite
- Backend: Node.js + Express
- Database: PostgreSQL
- Auth: Login/Register with JWT
- Sensor flow: Arduino serial -> backend API -> PostgreSQL
- Optional NDVI input to derive soil profile (good/average/bad)
- NDVI Explorer: select land on a map to compute NDVI + agricultural insights

## 1) Start PostgreSQL

From this folder:

```bash
docker compose up -d
```

## 2) Setup backend

```bash
cd backend
cp .env.example .env
npm install
```

Edit `.env` and set at least:
- `DATABASE_URL`
- `JWT_SECRET`
- `DEVICE_API_KEY`

Run schema:

```bash
psql "$DATABASE_URL" -f sql/schema.sql
```

Run backend:

```bash
npm run dev
```

## 3) Setup frontend

```bash
cd ../frontend
cp .env.example .env
npm install
npm run dev
```

Open: `http://localhost:5173`

## 4) Arduino integration

Updated sketch is in:
- `arduino/soil_manager_monitor.ino`

What changed in Arduino code:
- Added one JSON line output per cycle for machine ingestion.
- Kept LCD + serial human-readable output.
- Replaced dynamic status `String` usage with constant text to keep memory stable on AVR boards.

## 5) Serial ingestion bridge (for Arduino UNO/Nano)

UNO/Nano cannot send HTTP directly. Use backend bridge:

```bash
cd backend
npm run serial:ingest
```

Required `.env` values for bridge:
- `SERIAL_PORT` (example: `/dev/ttyUSB0` or `COM3`)
- `SERIAL_BAUD` (default `9600`)
- `BACKEND_API_URL` (default `http://localhost:4000/api/readings/device`)
- `DEVICE_API_KEY`

## API summary

- `POST /api/auth/register`
- `POST /api/auth/login`
- `GET /api/auth/me`
- `POST /api/readings` (auth required)
- `ndviValue` is optional on reading payloads
- `GET /api/geo/search` (auth required)
- `POST /api/ndvi/current` (auth required)
- `POST /api/ndvi/timeline` (auth required)
- `POST /api/agri/insights` (auth required)
- `GET /api/readings/latest` (auth required)
- `GET /api/readings?limit=25` (auth required)
- `POST /api/readings/device` (`x-device-key` header)
