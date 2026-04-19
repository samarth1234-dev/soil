const EARTH_SEARCH_BASE_URL = process.env.EARTH_SEARCH_BASE_URL || "https://earth-search.aws.element84.com/v1";
const TITILER_STATS_URL = process.env.TITILER_STATS_URL || "https://titiler.xyz/stac/statistics";
const NOMINATIM_SEARCH_URL =
  process.env.NOMINATIM_SEARCH_URL || "https://nominatim.openstreetmap.org/search";
const NDVI_TIMELINE_YEARS = Math.max(3, Math.min(Number(process.env.NDVI_TIMELINE_YEARS || 5), 10));

export const clampNumber = (value, min, max) => Math.max(min, Math.min(max, value));

export const average = (values = []) => {
  if (!Array.isArray(values) || !values.length) return 0;
  const total = values.reduce((sum, value) => sum + Number(value || 0), 0);
  return total / values.length;
};

const toCoordPair = (value) => {
  if (!Array.isArray(value) || value.length < 2) return null;
  const lat = Number(value[0]);
  const lng = Number(value[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return [Number(lat.toFixed(6)), Number(lng.toFixed(6))];
};

const sanitizePolygon = (value) => {
  if (!Array.isArray(value) || value.length < 3) return null;
  const points = value.map((point) => toCoordPair(point)).filter(Boolean);
  if (points.length < 3) return null;
  const deduped = [];
  for (const point of points) {
    const prev = deduped[deduped.length - 1];
    if (!prev || prev[0] !== point[0] || prev[1] !== point[1]) {
      deduped.push(point);
    }
  }
  if (deduped.length < 3) return null;
  const first = deduped[0];
  const last = deduped[deduped.length - 1];
  if (first[0] === last[0] && first[1] === last[1]) {
    deduped.pop();
  }
  return deduped.length >= 3 ? deduped : null;
};

const sanitizeSelectionBounds = (value) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const northWest = toCoordPair(value.northWest);
  const northEast = toCoordPair(value.northEast);
  const southWest = toCoordPair(value.southWest);
  const southEast = toCoordPair(value.southEast);
  const center = toCoordPair(value.center);
  if (!northWest || !northEast || !southWest || !southEast) return null;
  const derivedCenter = center || [
    Number(((northWest[0] + southEast[0]) / 2).toFixed(6)),
    Number(((northWest[1] + southEast[1]) / 2).toFixed(6)),
  ];
  return { northWest, northEast, southWest, southEast, center: derivedCenter };
};

const selectionBoundsToPolygon = (selectionBounds) => {
  if (!selectionBounds) return null;
  const points = [
    selectionBounds.northWest,
    selectionBounds.northEast,
    selectionBounds.southEast,
    selectionBounds.southWest,
  ];
  return sanitizePolygon(points);
};

export const readPolygonFromPayload = (payload) => {
  const polygon = sanitizePolygon(payload?.polygon);
  if (polygon) return polygon;
  const selectionBounds = sanitizeSelectionBounds(payload?.selectionBounds);
  return selectionBoundsToPolygon(selectionBounds);
};

const polygonBounds = (polygon) => {
  const lats = polygon.map((point) => point[0]);
  const lngs = polygon.map((point) => point[1]);
  return {
    minLat: Math.min(...lats),
    maxLat: Math.max(...lats),
    minLng: Math.min(...lngs),
    maxLng: Math.max(...lngs),
  };
};

const toFiniteNumber = (value, fallback = 0) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const fallbackHistogram = (mean) => {
  const buckets = new Array(10).fill(0);
  const idx = clampNumber(Math.floor(((mean + 1) / 2) * 10), 0, 9);
  buckets[idx] = 1;
  return buckets.map((count, i) => ({
    bin: Number((-1 + i * 0.2).toFixed(2)),
    count,
  }));
};

const histogramFromTitiler = (rawHistogram, min, max, mean) => {
  if (
    rawHistogram &&
    typeof rawHistogram === "object" &&
    !Array.isArray(rawHistogram) &&
    Array.isArray(rawHistogram.bins) &&
    Array.isArray(rawHistogram.counts)
  ) {
    const edges = rawHistogram.bins;
    const counts = rawHistogram.counts;
    if (counts.length > 0) {
      return counts.map((count, idx) => {
        const hasEdgePairs = edges.length === counts.length + 1;
        const center = hasEdgePairs
          ? (toFiniteNumber(edges[idx]) + toFiniteNumber(edges[idx + 1])) / 2
          : min + ((idx + 0.5) * (max - min)) / counts.length;
        return {
          bin: Number(clampNumber(center, -1, 1).toFixed(2)),
          count: toFiniteNumber(count),
        };
      });
    }
  }

  if (
    Array.isArray(rawHistogram) &&
    rawHistogram.length === 2 &&
    Array.isArray(rawHistogram[0]) &&
    Array.isArray(rawHistogram[1])
  ) {
    const edges = rawHistogram[0];
    const counts = rawHistogram[1];
    if (counts.length > 0) {
      return counts.map((count, idx) => {
        const hasEdgePairs = edges.length === counts.length + 1;
        const center = hasEdgePairs
          ? (toFiniteNumber(edges[idx]) + toFiniteNumber(edges[idx + 1])) / 2
          : min + ((idx + 0.5) * (max - min)) / counts.length;
        return {
          bin: Number(clampNumber(center, -1, 1).toFixed(2)),
          count: toFiniteNumber(count),
        };
      });
    }
  }

  return fallbackHistogram(mean);
};

const parseTitilerStats = (payload) => {
  const candidates = [];
  const pushCandidate = (value) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return;
    if (
      Number.isFinite(toFiniteNumber(value.mean, NaN)) ||
      Number.isFinite(toFiniteNumber(value.min, NaN)) ||
      Number.isFinite(toFiniteNumber(value.max, NaN))
    ) {
      candidates.push(value);
    }
  };

  const walk = (node, depth = 0) => {
    if (!node || depth > 6) return;
    if (Array.isArray(node)) {
      node.forEach((item) => walk(item, depth + 1));
      return;
    }
    if (typeof node !== "object") return;
    pushCandidate(node);
    Object.values(node).forEach((item) => walk(item, depth + 1));
  };
  walk(payload);

  const stat = candidates
    .sort((a, b) => {
      const scoreA =
        Number.isFinite(toFiniteNumber(a.min, NaN)) +
        Number.isFinite(toFiniteNumber(a.max, NaN)) +
        Number.isFinite(toFiniteNumber(a.mean, NaN)) +
        (a.histogram ? 1 : 0);
      const scoreB =
        Number.isFinite(toFiniteNumber(b.min, NaN)) +
        Number.isFinite(toFiniteNumber(b.max, NaN)) +
        Number.isFinite(toFiniteNumber(b.mean, NaN)) +
        (b.histogram ? 1 : 0);
      return scoreB - scoreA;
    })[0];

  if (!stat) {
    throw new Error("Could not parse NDVI statistics response.");
  }

  const min = clampNumber(toFiniteNumber(stat.min, -1), -1, 1);
  const max = clampNumber(toFiniteNumber(stat.max, 1), -1, 1);
  const mean = clampNumber(toFiniteNumber(stat.mean, 0), -1, 1);
  const stdDev = toFiniteNumber(stat.std, toFiniteNumber(stat.stdev, toFiniteNumber(stat.stdDev, 0)));
  const histogram = histogramFromTitiler(stat.histogram, min, max, mean);

  return {
    min: Number(min.toFixed(4)),
    max: Number(max.toFixed(4)),
    mean: Number(mean.toFixed(4)),
    stdDev: Number(stdDev.toFixed(4)),
    histogram,
  };
};

const extractApiErrorText = async (response) => {
  try {
    const payload = await response.json();
    if (payload?.detail) {
      return typeof payload.detail === "string" ? payload.detail : JSON.stringify(payload.detail);
    }
    if (payload?.message) return String(payload.message);
    return JSON.stringify(payload);
  } catch (_error) {
    try {
      return await response.text();
    } catch (_innerError) {
      return "Unknown API error";
    }
  }
};

const buildSelectionFeatureFromPolygon = (polygon) => {
  const ring = polygon.map(([lat, lng]) => [lng, lat]);
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (!first || !last) {
    throw new Error("Invalid polygon ring.");
  }
  if (first[0] !== last[0] || first[1] !== last[1]) {
    ring.push([first[0], first[1]]);
  }
  return {
    type: "Feature",
    properties: {},
    geometry: {
      type: "Polygon",
      coordinates: [ring],
    },
  };
};

const buildBboxFromPolygon = (polygon) => {
  const bounds = polygonBounds(polygon);
  return [bounds.minLng, bounds.minLat, bounds.maxLng, bounds.maxLat];
};

const selectAssetPair = (assets = {}) => {
  const keys = Object.keys(assets);
  const redCandidates = ["red", "B04", "b04", "red-jp2"];
  const nirCandidates = ["nir", "nir08", "B08", "b08", "nir08-jp2", "nir-jp2"];
  const red = redCandidates.find((key) => keys.includes(key));
  const nir = nirCandidates.find((key) => keys.includes(key));
  if (!red || !nir) return null;
  return { red, nir };
};

const getDateRangeIso = ({ start, end }) => `${start.toISOString()}/${end.toISOString()}`;

export const getRollingDateRange = (daysBack = 180) => {
  const end = new Date();
  const start = new Date(end);
  start.setDate(start.getDate() - daysBack);
  return getDateRangeIso({ start, end });
};

const fetchEarthSearchScene = async ({ polygon, datetime }) => {
  const geometry = buildSelectionFeatureFromPolygon(polygon).geometry;
  const attempts = [
    {
      mode: "intersects",
      body: {
        collections: ["sentinel-2-l2a", "sentinel-2-c1-l2a"],
        intersects: geometry,
        datetime,
        limit: 35,
      },
    },
    {
      mode: "bbox",
      body: {
        collections: ["sentinel-2-l2a", "sentinel-2-c1-l2a"],
        bbox: buildBboxFromPolygon(polygon),
        datetime,
        limit: 35,
      },
    },
  ];

  const errors = [];
  for (const attempt of attempts) {
    const response = await fetch(`${EARTH_SEARCH_BASE_URL}/search`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(attempt.body),
    });

    if (!response.ok) {
      const detail = await extractApiErrorText(response);
      errors.push(`${attempt.mode}: ${detail}`);
      continue;
    }

    const payload = await response.json();
    const features = Array.isArray(payload?.features) ? payload.features : [];
    if (!features.length) {
      errors.push(`${attempt.mode}: no scenes`);
      continue;
    }

    const ranked = [...features]
      .map((item) => ({ item, cloud: toFiniteNumber(item?.properties?.["eo:cloud_cover"], 999) }))
      .sort((a, b) => a.cloud - b.cloud);
    const withBands = ranked.find(({ item }) => selectAssetPair(item.assets));
    if (!withBands) {
      errors.push(`${attempt.mode}: scene lacks usable red/nir bands`);
      continue;
    }

    const pair = selectAssetPair(withBands.item.assets);
    const itemUrl =
      withBands.item.links?.find((link) => link.rel === "self")?.href ||
      `${EARTH_SEARCH_BASE_URL}/collections/${withBands.item.collection}/items/${withBands.item.id}`;

    return {
      id: withBands.item.id,
      datetime: withBands.item.properties?.datetime || null,
      cloudCover: toFiniteNumber(withBands.item.properties?.["eo:cloud_cover"], 0),
      redAsset: pair.red,
      nirAsset: pair.nir,
      itemUrl,
    };
  }

  throw new Error(
    `Sentinel scene search failed: ${errors.join(" | ") || "No compatible scene found for this area/date."}`
  );
};

const fetchNdviStatsFromTitiler = async ({ polygon, scene }) => {
  const params = new URLSearchParams();
  params.set("url", scene.itemUrl);
  params.append("assets", scene.redAsset);
  params.append("assets", scene.nirAsset);
  params.set("asset_as_band", "false");
  params.set("expression", "(b2-b1)/(b2+b1)");

  const response = await fetch(`${TITILER_STATS_URL}?${params.toString()}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(buildSelectionFeatureFromPolygon(polygon)),
  });

  if (!response.ok) {
    const detail = await extractApiErrorText(response);
    throw new Error(`NDVI statistics request failed: ${detail}`);
  }

  const payload = await response.json();
  return parseTitilerStats(payload);
};

export const computeNdviForPolygon = async ({ polygon, datetime }) => {
  const scene = await fetchEarthSearchScene({ polygon, datetime });
  const stats = await fetchNdviStatsFromTitiler({ polygon, scene });
  return {
    stats,
    source: {
      provider: "Sentinel-2 L2A (Earth Search + TiTiler)",
      sceneId: scene.id,
      acquiredAt: scene.datetime,
      cloudCover: scene.cloudCover,
      redAsset: scene.redAsset,
      nirAsset: scene.nirAsset,
    },
  };
};

export const computeNdviTimeline = async (polygon, years = NDVI_TIMELINE_YEARS) => {
  const now = new Date();
  const currentYear = now.getUTCFullYear();
  const startYear = currentYear - years + 1;
  const timeline = [];

  for (let year = startYear; year <= currentYear; year += 1) {
    const start = new Date(Date.UTC(year, 0, 1, 0, 0, 0));
    const end = year === currentYear ? now : new Date(Date.UTC(year, 11, 31, 23, 59, 59));
    const datetime = getDateRangeIso({ start, end });
    try {
      const { stats, source } = await computeNdviForPolygon({ polygon, datetime });
      timeline.push({
        year,
        status: "OK",
        mean: stats.mean,
        min: stats.min,
        max: stats.max,
        stdDev: stats.stdDev,
        source,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Timeline NDVI failed";
      timeline.push({
        year,
        status: message.includes("No Sentinel-2 scene") ? "NO_SCENE" : "ERROR",
        mean: null,
        min: null,
        max: null,
        stdDev: null,
        source: null,
        reason: message.slice(0, 240),
      });
    }
  }

  return timeline;
};

const scoreWindow = (value, min, max, tolerance = 6) => {
  if (value >= min && value <= max) return 1;
  const distance = value < min ? min - value : value - max;
  const score = 1 - distance / tolerance;
  return clampNumber(score, 0, 1);
};

export const deriveAgricultureInsights = ({ ndviMean, rainfall7d, maxTempAvg, minTempAvg }) => {
  const cropModels = [
    { name: "Rice", ndvi: [0.35, 0.9], temp: [24, 34], rain: [25, 120] },
    { name: "Wheat", ndvi: [0.2, 0.75], temp: [14, 28], rain: [5, 45] },
    { name: "Maize", ndvi: [0.25, 0.85], temp: [18, 32], rain: [10, 70] },
    { name: "Millet", ndvi: [0.1, 0.65], temp: [20, 36], rain: [0, 35] },
    { name: "Pulses", ndvi: [0.18, 0.7], temp: [18, 32], rain: [5, 55] },
  ];

  const recommendedCrops = cropModels
    .map((crop) => {
      const ndviScore = scoreWindow(ndviMean, crop.ndvi[0], crop.ndvi[1], 0.3);
      const tempScore = scoreWindow(maxTempAvg, crop.temp[0], crop.temp[1], 8);
      const rainScore = scoreWindow(rainfall7d, crop.rain[0], crop.rain[1], 35);
      const totalScore = Math.round((ndviScore * 0.5 + tempScore * 0.3 + rainScore * 0.2) * 100);

      return {
        name: crop.name,
        suitability: totalScore,
      };
    })
    .sort((a, b) => b.suitability - a.suitability)
    .slice(0, 3);

  let irrigation = "Low irrigation need (~5-10 mm/week).";
  if (rainfall7d < 15 && maxTempAvg >= 30) {
    irrigation = "High irrigation need (~25-35 mm/week).";
  } else if (rainfall7d < 30) {
    irrigation = "Moderate irrigation need (~15-25 mm/week).";
  }

  const risks = [];
  if (rainfall7d < 10) risks.push("Dry spell risk in next 7 days");
  if (maxTempAvg > 34) risks.push("Heat stress risk for sensitive crops");
  if (ndviMean < 0.18) risks.push("Low vegetation vigor; consider soil conditioning");
  if (minTempAvg < 10) risks.push("Night-time cold stress possible");
  if (!risks.length) risks.push("No major short-term agricultural risk detected");

  const vegetationCondition =
    ndviMean >= 0.45
      ? "Healthy dense vegetation"
      : ndviMean >= 0.25
        ? "Moderate active vegetation"
        : ndviMean >= 0.1
          ? "Sparse vegetation"
          : "Very low vegetation cover";

  return {
    summary: `${vegetationCondition}. Weekly rainfall ${rainfall7d.toFixed(1)} mm, avg max temp ${maxTempAvg.toFixed(1)} C.`,
    recommendedCrops,
    irrigation,
    risks,
  };
};

export const searchLocation = async (query) => {
  const q = String(query || "").trim();
  if (!q || q.length < 2) {
    throw new Error("q must be at least 2 characters.");
  }

  const url = new URL(NOMINATIM_SEARCH_URL);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("addressdetails", "1");
  url.searchParams.set("limit", "5");
  url.searchParams.set("q", q);

  const response = await fetch(url, {
    headers: {
      "User-Agent": "soil-manager/1.0",
    },
  });
  if (!response.ok) {
    const detail = await extractApiErrorText(response);
    throw new Error(`Location search failed: ${detail}`);
  }

  const payload = await response.json();
  const items = Array.isArray(payload)
    ? payload
        .map((item) => {
          const lat = Number(item.lat);
          const lng = Number(item.lon);
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
          return {
            name: String(item.display_name || "").trim(),
            coords: [Number(lat.toFixed(6)), Number(lng.toFixed(6))],
            class: item.class || null,
            type: item.type || null,
          };
        })
        .filter(Boolean)
    : [];

  return { items };
};

