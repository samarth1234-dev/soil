import express from "express";
import { z } from "zod";
import { query } from "../db.js";
import { requireAuth } from "../middleware/auth.js";

const router = express.Router();

const optionalNdvi = z.preprocess(
  (value) => (value === "" || value === null ? undefined : value),
  z.coerce.number().min(-1).max(1).optional()
);

const readingSchema = z.object({
  temperature: z.coerce.number().min(-40).max(90),
  humidity: z.coerce.number().min(0).max(100),
  soilValue: z.coerce.number().int().min(0).max(1023),
  soilStatus: z.enum(["DRY", "WET"]),
  lightStatus: z.enum(["BRIGHT", "DARK"]),
  cropStatus: z.string().min(2).max(40),
  ndviValue: optionalNdvi,
});

const sanitizeCropStatus = (value) => value.toUpperCase().slice(0, 40);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const normalizeNdvi = (value) => {
  if (value === undefined || value === null || Number.isNaN(value)) return null;
  return clamp(Number(value), -1, 1);
};

const getNdviCategory = (ndviValue) => {
  if (ndviValue === null || ndviValue === undefined) return null;
  if (ndviValue <= 0.1) return "BAD";
  if (ndviValue <= 0.5) return "AVERAGE";
  if (ndviValue <= 0.9) return "GOOD";
  return "GOOD";
};

const getStressCount = ({ temperature, soilStatus, lightStatus }) => {
  let count = 0;
  if (soilStatus === "DRY") count += 1;
  if (Number(temperature) >= 35) count += 1;
  if (lightStatus === "DARK") count += 1;
  return count;
};

const getSoilProfile = ({ ndviCategory, stressCount }) => {
  if (!ndviCategory) {
    if (stressCount === 0) return "GOOD";
    if (stressCount === 1) return "AVERAGE";
    return "BAD";
  }

  if (ndviCategory === "BAD") return "BAD";
  if (ndviCategory === "GOOD" && stressCount === 0) return "GOOD";
  if (stressCount >= 2) return "BAD";
  return "AVERAGE";
};

const toReadingResponse = (row) => {
  const temperature = Number(row.temperature_c);
  const humidity = Number(row.humidity_pct);
  const ndviValue = row.ndvi_value === null ? null : Number(row.ndvi_value);
  const ndviCategory = getNdviCategory(ndviValue);
  const soilProfile = getSoilProfile({
    ndviCategory,
    stressCount: getStressCount({
      temperature,
      soilStatus: row.soil_status,
      lightStatus: row.light_status,
    }),
  });

  return {
    id: row.id,
    source: row.source,
    temperature,
    humidity,
    soilValue: row.soil_value,
    soilStatus: row.soil_status,
    lightStatus: row.light_status,
    cropStatus: row.crop_status,
    ndviValue,
    ndviCategory,
    soilProfile,
    createdAt: row.created_at,
  };
};

router.post("/device", async (req, res) => {
  const apiKey = req.headers["x-device-key"];

  if (!process.env.DEVICE_API_KEY || apiKey !== process.env.DEVICE_API_KEY) {
    return res.status(401).json({ message: "Unauthorized device" });
  }

  const parsed = readingSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: "Invalid reading payload", errors: parsed.error.flatten() });
  }

  const { temperature, humidity, soilValue, soilStatus, lightStatus, cropStatus, ndviValue } = parsed.data;
  const normalizedNdvi = normalizeNdvi(ndviValue);

  try {
    const result = await query(
      `INSERT INTO sensor_readings
       (user_id, source, temperature_c, humidity_pct, soil_value, soil_status, light_status, crop_status, ndvi_value)
       VALUES (NULL, 'arduino', $1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [temperature, humidity, soilValue, soilStatus, lightStatus, sanitizeCropStatus(cropStatus), normalizedNdvi]
    );

    return res.status(201).json({ reading: toReadingResponse(result.rows[0]) });
  } catch (error) {
    return res.status(500).json({ message: "Could not save device reading" });
  }
});

router.post("/", requireAuth, async (req, res) => {
  const parsed = readingSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: "Invalid reading payload", errors: parsed.error.flatten() });
  }

  const { temperature, humidity, soilValue, soilStatus, lightStatus, cropStatus, ndviValue } = parsed.data;
  const normalizedNdvi = normalizeNdvi(ndviValue);

  try {
    const result = await query(
      `INSERT INTO sensor_readings
       (user_id, source, temperature_c, humidity_pct, soil_value, soil_status, light_status, crop_status, ndvi_value)
       VALUES ($1, 'manual', $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [
        req.user.id,
        temperature,
        humidity,
        soilValue,
        soilStatus,
        lightStatus,
        sanitizeCropStatus(cropStatus),
        normalizedNdvi,
      ]
    );

    return res.status(201).json({ reading: toReadingResponse(result.rows[0]) });
  } catch (error) {
    return res.status(500).json({ message: "Could not save reading" });
  }
});

router.get("/latest", requireAuth, async (_req, res) => {
  try {
    const result = await query(
      `SELECT *
       FROM sensor_readings
       ORDER BY created_at DESC
       LIMIT 1`
    );

    if (!result.rowCount) {
      return res.json({ reading: null });
    }

    return res.json({ reading: toReadingResponse(result.rows[0]) });
  } catch (error) {
    return res.status(500).json({ message: "Could not fetch latest reading" });
  }
});

router.get("/", requireAuth, async (req, res) => {
  const parsedLimit = Number(req.query.limit || 20);
  const limit = Number.isFinite(parsedLimit)
    ? Math.max(1, Math.min(200, Math.trunc(parsedLimit)))
    : 20;

  try {
    const result = await query(
      `SELECT *
       FROM sensor_readings
       ORDER BY created_at DESC
       LIMIT $1`,
      [limit]
    );

    return res.json({ readings: result.rows.map(toReadingResponse) });
  } catch (error) {
    return res.status(500).json({ message: "Could not fetch readings" });
  }
});

export default router;
