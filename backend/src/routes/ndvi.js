import express from "express";
import { requireAuth } from "../middleware/auth.js";
import {
  average,
  clampNumber,
  computeNdviForPolygon,
  computeNdviTimeline,
  deriveAgricultureInsights,
  getRollingDateRange,
  readPolygonFromPayload,
  searchLocation,
} from "../services/ndvi.js";

const router = express.Router();

router.get("/geo/search", requireAuth, async (req, res) => {
  try {
    const payload = await searchLocation(req.query?.q);
    res.json(payload);
  } catch (error) {
    res.status(500).json({ message: "Failed to search location.", error: error.message });
  }
});

router.post("/ndvi/current", requireAuth, async (req, res) => {
  try {
    const polygon = readPolygonFromPayload(req.body);
    if (!polygon) {
      res.status(400).json({ message: "Valid polygon (or selectionBounds) is required." });
      return;
    }
    const daysBack = clampNumber(Number(req.body?.daysBack || 180), 30, 720);
    const datetime =
      typeof req.body?.datetime === "string" && req.body.datetime.includes("/")
        ? req.body.datetime
        : getRollingDateRange(daysBack);

    const payload = await computeNdviForPolygon({ polygon, datetime });
    res.json({
      datetime,
      polygon,
      stats: payload.stats,
      source: payload.source,
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Unknown NDVI error";
    const status = detail.includes("No Sentinel-2 scene") ? 404 : detail.includes("required") ? 400 : 502;
    res.status(status).json({ message: "Failed to compute current NDVI.", error: detail });
  }
});

router.post("/ndvi/timeline", requireAuth, async (req, res) => {
  try {
    const polygon = readPolygonFromPayload(req.body);
    if (!polygon) {
      res.status(400).json({ message: "Valid polygon (or selectionBounds) is required." });
      return;
    }

    const years = clampNumber(Number(req.body?.years || 5), 3, 10);
    const timeline = await computeNdviTimeline(polygon, years);
    const valid = timeline.filter((item) => item.status === "OK");
    res.json({
      years,
      timeline,
      availableYears: valid.length,
      averageNdvi: valid.length
        ? Number((valid.reduce((sum, item) => sum + Number(item.mean || 0), 0) / valid.length).toFixed(4))
        : null,
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Unknown NDVI timeline error";
    const status = detail.includes("required") ? 400 : 502;
    res.status(status).json({ message: "Failed to compute NDVI timeline.", error: detail });
  }
});

router.post("/agri/insights", requireAuth, async (req, res) => {
  try {
    const coords = Array.isArray(req.body?.coords) ? req.body.coords : [];
    const ndviStats = req.body?.ndviStats || {};

    const lat = Number(coords[0]);
    const lng = Number(coords[1]);
    const ndviMean = Number(ndviStats.mean);
    const ndviMin = Number(ndviStats.min);
    const ndviMax = Number(ndviStats.max);

    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      res.status(400).json({ message: "Valid coords [lat, lng] are required." });
      return;
    }

    if (!Number.isFinite(ndviMean)) {
      res.status(400).json({ message: "Valid ndviStats.mean is required." });
      return;
    }

    const weatherUrl = new URL("https://api.open-meteo.com/v1/forecast");
    weatherUrl.searchParams.set("latitude", String(lat));
    weatherUrl.searchParams.set("longitude", String(lng));
    weatherUrl.searchParams.set("daily", "temperature_2m_max,temperature_2m_min,precipitation_sum");
    weatherUrl.searchParams.set("forecast_days", "7");
    weatherUrl.searchParams.set("timezone", "auto");

    const weatherResponse = await fetch(weatherUrl);
    if (!weatherResponse.ok) {
      const message = await weatherResponse.text();
      throw new Error(`Weather API failed: ${message || weatherResponse.status}`);
    }

    const weatherPayload = await weatherResponse.json();
    const daily = weatherPayload?.daily || {};
    const maxTemps = Array.isArray(daily.temperature_2m_max) ? daily.temperature_2m_max : [];
    const minTemps = Array.isArray(daily.temperature_2m_min) ? daily.temperature_2m_min : [];
    const precipitation = Array.isArray(daily.precipitation_sum) ? daily.precipitation_sum : [];

    const maxTempAvg = average(maxTemps);
    const minTempAvg = average(minTemps);
    const rainfall7d = precipitation.reduce((sum, value) => sum + Number(value || 0), 0);

    const insight = deriveAgricultureInsights({
      ndviMean,
      rainfall7d,
      maxTempAvg,
      minTempAvg,
    });

    res.json({
      generatedAt: new Date().toISOString(),
      weather: {
        rainfall7d: Number(rainfall7d.toFixed(2)),
        maxTempAvg: Number(maxTempAvg.toFixed(2)),
        minTempAvg: Number(minTempAvg.toFixed(2)),
      },
      ndvi: {
        mean: Number(ndviMean.toFixed(4)),
        min: Number.isFinite(ndviMin) ? Number(ndviMin.toFixed(4)) : null,
        max: Number.isFinite(ndviMax) ? Number(ndviMax.toFixed(4)) : null,
      },
      ...insight,
    });
  } catch (error) {
    res.status(500).json({ message: "Failed to generate agricultural insights.", error: error.message });
  }
});

export default router;
