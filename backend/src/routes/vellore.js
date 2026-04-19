import express from "express";
import { query } from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { compareLiveReadingWithVellore, getVelloreDataset } from "../data/velloreDataset.js";

const router = express.Router();

const mapReadingRow = (row) => ({
  temperature: Number(row.temperature_c),
  humidity: Number(row.humidity_pct),
  soilValue: Number(row.soil_value),
  soilStatus: row.soil_status,
  lightStatus: row.light_status,
  cropStatus: row.crop_status,
  createdAt: row.created_at,
});

router.get("/dataset", requireAuth, (_req, res) => {
  const dataset = getVelloreDataset();
  res.json({ dataset });
});

router.get("/compare/live", requireAuth, async (_req, res) => {
  try {
    const result = await query(
      `SELECT *
       FROM sensor_readings
       ORDER BY created_at DESC
       LIMIT 1`
    );

    if (!result.rowCount) {
      return res.json({
        comparison: null,
        dataset: getVelloreDataset(),
        message: "No live reading available yet.",
      });
    }

    const latest = mapReadingRow(result.rows[0]);
    const comparison = compareLiveReadingWithVellore(latest);

    return res.json({
      comparison,
      dataset: getVelloreDataset(),
    });
  } catch (error) {
    return res.status(500).json({ message: "Could not compare Vellore dataset with live data." });
  }
});

export default router;
