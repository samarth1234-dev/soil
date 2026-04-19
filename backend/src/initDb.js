import { query } from "./db.js";

export const initDb = async () => {
  await query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      name VARCHAR(120) NOT NULL,
      email VARCHAR(255) NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT NOW()
    );
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS sensor_readings (
      id BIGSERIAL PRIMARY KEY,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      source VARCHAR(40) NOT NULL DEFAULT 'manual',
      temperature_c NUMERIC(5,2) NOT NULL,
      humidity_pct NUMERIC(5,2) NOT NULL,
      soil_value INTEGER NOT NULL,
      soil_status VARCHAR(20) NOT NULL,
      light_status VARCHAR(20) NOT NULL,
      crop_status VARCHAR(40) NOT NULL,
      ndvi_value NUMERIC(4,3),
      created_at TIMESTAMP NOT NULL DEFAULT NOW()
    );
  `);

  await query(`
    ALTER TABLE sensor_readings
      ADD COLUMN IF NOT EXISTS ndvi_value NUMERIC(4,3);
  `);

  await query(`
    CREATE INDEX IF NOT EXISTS idx_sensor_readings_created_at
      ON sensor_readings (created_at DESC);
  `);
};
