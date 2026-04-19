import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import markerIcon2x from "leaflet/dist/images/marker-icon-2x.png";
import markerIcon from "leaflet/dist/images/marker-icon.png";
import markerShadow from "leaflet/dist/images/marker-shadow.png";

import { api } from "./api";

if (L?.Icon?.Default?.prototype && !L.Icon.Default.prototype._soilManagerIconFix) {
  delete L.Icon.Default.prototype._getIconUrl;
  L.Icon.Default.mergeOptions({
    iconRetinaUrl: markerIcon2x,
    iconUrl: markerIcon,
    shadowUrl: markerShadow,
  });
  L.Icon.Default.prototype._soilManagerIconFix = true;
}

const DEFAULT_LOCATION = {
  name: "Ballia, Uttar Pradesh",
  coords: [25.7584, 84.1489],
};

const MAP_LAYERS = [
  {
    id: "OSM",
    name: "OpenStreetMap",
    url: "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
    attribution: "&copy; OpenStreetMap contributors",
  },
  {
    id: "SAT",
    name: "Satellite (Esri)",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    attribution:
      "Tiles &copy; Esri — Source: Esri, i-cubed, USDA, USGS, AEX, GeoEye, Getmapping, Aerogrid, IGN, IGP, UPR-EGP, and the GIS User Community",
  },
];

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

const formatCoord = (coords) => {
  if (!coords || !Array.isArray(coords) || coords.length < 2) return "NA";
  return `${Number(coords[0]).toFixed(5)}, ${Number(coords[1]).toFixed(5)}`;
};

const parseLatLngQuery = (value) => {
  const match = String(value || "")
    .trim()
    .match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (!match) return null;
  const lat = Number(match[1]);
  const lng = Number(match[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return [lat, lng];
};

const toBoundsPayload = (bounds) => {
  const nw = bounds.getNorthWest();
  const ne = bounds.getNorthEast();
  const sw = bounds.getSouthWest();
  const se = bounds.getSouthEast();
  const center = bounds.getCenter();

  return {
    northWest: [Number(nw.lat.toFixed(6)), Number(nw.lng.toFixed(6))],
    northEast: [Number(ne.lat.toFixed(6)), Number(ne.lng.toFixed(6))],
    southWest: [Number(sw.lat.toFixed(6)), Number(sw.lng.toFixed(6))],
    southEast: [Number(se.lat.toFixed(6)), Number(se.lng.toFixed(6))],
    center: [Number(center.lat.toFixed(6)), Number(center.lng.toFixed(6))],
  };
};

const classifyLandByNdvi = (stats) => {
  if (!stats?.histogram?.length) return null;

  const total = stats.histogram.reduce((acc, entry) => acc + Number(entry.count || 0), 0) || 1;
  const high = stats.histogram
    .filter((entry) => Number(entry.bin) >= 0.45)
    .reduce((acc, entry) => acc + Number(entry.count || 0), 0);
  const moderate = stats.histogram
    .filter((entry) => Number(entry.bin) >= 0.2 && Number(entry.bin) < 0.45)
    .reduce((acc, entry) => acc + Number(entry.count || 0), 0);
  const negative = stats.histogram
    .filter((entry) => Number(entry.bin) < 0)
    .reduce((acc, entry) => acc + Number(entry.count || 0), 0);

  const highPct = (high / total) * 100;
  const moderatePct = (moderate / total) * 100;
  const negativePct = (negative / total) * 100;

  if (stats.mean >= 0.45 && highPct >= 30) {
    return {
      label: "Forest / Dense Vegetation",
      confidence: Math.min(95, Math.round(60 + highPct * 0.7)),
      reason: "High NDVI and strong dense-green share indicate forest or dense vegetation.",
    };
  }

  if (stats.mean >= 0.25 && highPct + moderatePct >= 45) {
    return {
      label: "Agriculture / Cropland",
      confidence: Math.min(92, Math.round(55 + (highPct + moderatePct) * 0.5)),
      reason: "Moderate-to-high NDVI values indicate active crop cover.",
    };
  }

  if (stats.mean >= 0.1) {
    return {
      label: "Grassland / Shrubland",
      confidence: 74,
      reason: "Medium NDVI suggests sparse-to-moderate vegetation.",
    };
  }

  if (stats.mean < 0 && negativePct > 55) {
    return {
      label: "Water / Wet Surface",
      confidence: 80,
      reason: "Negative NDVI dominance indicates water or saturated surface.",
    };
  }

  return {
    label: "Barren / Built-up",
    confidence: 72,
    reason: "Low NDVI response suggests bare soil, dry land, or built-up surface.",
  };
};

export default function NdviExplorer({ token }) {
  const [activeLocation, setActiveLocation] = useState(DEFAULT_LOCATION);
  const [activeBaseLayer, setActiveBaseLayer] = useState("SAT");
  const [isSearching, setIsSearching] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchError, setSearchError] = useState("");
  const [isProcessing, setIsProcessing] = useState(false);

  const [selectionStart, setSelectionStart] = useState(null);
  const [selectionEnd, setSelectionEnd] = useState(null);
  const [selectedBounds, setSelectedBounds] = useState(null);

  const [ndviStats, setNdviStats] = useState(null);
  const [ndviSource, setNdviSource] = useState(null);
  const [ndviError, setNdviError] = useState("");
  const [timeline, setTimeline] = useState([]);
  const [timelineError, setTimelineError] = useState("");
  const [agriInsights, setAgriInsights] = useState(null);
  const [agriError, setAgriError] = useState("");
  const [landClassification, setLandClassification] = useState(null);
  const [mapError, setMapError] = useState("");

  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const tileLayerRef = useRef(null);
  const selectionRectRef = useRef(null);
  const selectionStartRef = useRef(null);
  const selectionEndRef = useRef(null);

  const selectionStatus = selectionStart && !selectionEnd
    ? "Corner A selected. Click opposite corner."
    : selectedBounds
      ? "Area selected. NDVI computed."
      : "Click map to select first corner of area.";

  const clearSelectionRectangle = () => {
    if (selectionRectRef.current) {
      selectionRectRef.current.remove();
      selectionRectRef.current = null;
    }
  };

  const resetSelectionState = () => {
    selectionStartRef.current = null;
    selectionEndRef.current = null;
    setSelectionStart(null);
    setSelectionEnd(null);
    setSelectedBounds(null);
    setNdviStats(null);
    setNdviSource(null);
    setNdviError("");
    setTimeline([]);
    setTimelineError("");
    setAgriInsights(null);
    setAgriError("");
    setLandClassification(null);
    clearSelectionRectangle();
  };

  const processSelectionNdvi = async (selectionBounds) => {
    if (!token) return;
    setIsProcessing(true);
    setNdviStats(null);
    setNdviSource(null);
    setNdviError("");
    setTimeline([]);
    setTimelineError("");
    setAgriInsights(null);
    setAgriError("");
    setLandClassification(null);

    try {
      const currentPayload = await api.fetchCurrentNdvi(token, { selectionBounds, daysBack: 180 });
      const stats = currentPayload?.stats || null;
      if (!stats) {
        throw new Error("No NDVI stats returned.");
      }

      setNdviStats(stats);
      setLandClassification(classifyLandByNdvi(stats));
      setNdviSource(currentPayload?.source || null);

      try {
        const timelinePayload = await api.fetchNdviTimeline(token, { selectionBounds, years: 5 });
        setTimeline(Array.isArray(timelinePayload?.timeline) ? timelinePayload.timeline : []);
      } catch (timelineLoadError) {
        setTimeline([]);
        setTimelineError(
          timelineLoadError instanceof Error
            ? timelineLoadError.message
            : "Could not load NDVI timeline."
        );
      }

      try {
        const insights = await api.fetchAgriInsights(token, {
          coords: selectionBounds.center,
          ndviStats: stats,
        });
        setAgriInsights(insights);
        setAgriError("");
      } catch (insightError) {
        setAgriInsights(null);
        setAgriError(
          insightError instanceof Error
            ? insightError.message
            : "Failed to generate agricultural insights."
        );
      }
    } catch (error) {
      setNdviStats(null);
      setLandClassification({
        label: "Unavailable",
        confidence: 0,
        reason: "True NDVI could not be computed for this area right now.",
      });
      setNdviSource(null);
      setTimeline([]);
      setNdviError(error instanceof Error ? error.message : "Unknown NDVI error");
      setAgriInsights(null);
      setAgriError("");
    } finally {
      setIsProcessing(false);
    }
  };

  const handleMapClick = (event) => {
    if (!event?.latlng || isProcessing) return;
    const clickedPoint = [event.latlng.lat, event.latlng.lng];

    if (!selectionStartRef.current || selectionEndRef.current) {
      selectionStartRef.current = clickedPoint;
      selectionEndRef.current = null;
      setSelectionStart(clickedPoint);
      setSelectionEnd(null);
      setSelectedBounds(null);
      setNdviStats(null);
      setLandClassification(null);
      setNdviSource(null);
      setNdviError("");
      setAgriInsights(null);
      setAgriError("");
      setTimeline([]);
      setTimelineError("");
      clearSelectionRectangle();
      return;
    }

    const start = selectionStartRef.current;
    const end = clickedPoint;
    selectionEndRef.current = end;
    setSelectionEnd(end);

    const bounds = L.latLngBounds(L.latLng(start[0], start[1]), L.latLng(end[0], end[1]));
    const payload = toBoundsPayload(bounds);
    setSelectedBounds(payload);
    clearSelectionRectangle();
    if (mapInstanceRef.current) {
      selectionRectRef.current = L.rectangle(bounds, {
        color: "#2d6a4f",
        weight: 2,
        fillColor: "#2d6a4f",
        fillOpacity: 0.18,
      }).addTo(mapInstanceRef.current);
    }

    void processSelectionNdvi(payload);
  };

  const handleLocationSearch = async (event) => {
    event.preventDefault();
    if (!token) return;
    const query = searchQuery.trim();
    if (!query) {
      setSearchError("Enter a location to search.");
      return;
    }

    setIsSearching(true);
    setSearchError("");

    try {
      const directCoords = parseLatLngQuery(query);
      if (directCoords) {
        setActiveLocation({ name: "Custom Coordinates", coords: directCoords });
        resetSelectionState();
        if (mapInstanceRef.current) {
          mapInstanceRef.current.flyTo(directCoords, 13, { duration: 1.2 });
        }
        return;
      }

      const payload = await api.searchLocation(token, query);
      if (!Array.isArray(payload?.items) || !payload.items.length) {
        setSearchError("No matching location found.");
        return;
      }

      const match = payload.items[0];
      const coords = [Number(match.coords[0]), Number(match.coords[1])];
      const label = (match.name || query).split(",").slice(0, 2).join(",").trim();
      setActiveLocation({ name: label || query, coords });
      resetSelectionState();
      if (mapInstanceRef.current) {
        mapInstanceRef.current.flyTo(coords, 13, { duration: 1.2 });
      }
    } catch (error) {
      setSearchError(error instanceof Error ? error.message : "Search failed. Try another location.");
    } finally {
      setIsSearching(false);
    }
  };

  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return;
    try {
      const map = L.map(mapContainerRef.current).setView(activeLocation.coords, 12);
      const layerConfig = MAP_LAYERS.find((layer) => layer.id === activeBaseLayer) || MAP_LAYERS[1];
      tileLayerRef.current = L.tileLayer(layerConfig.url, {
        attribution: layerConfig.attribution,
        maxZoom: 19,
      }).addTo(map);

      mapInstanceRef.current = map;
      setTimeout(() => map.invalidateSize(), 120);
      map.on("click", handleMapClick);
      setMapError("");

      return () => {
        map.off("click", handleMapClick);
        map.remove();
        mapInstanceRef.current = null;
        tileLayerRef.current = null;
        selectionRectRef.current = null;
      };
    } catch (error) {
      setMapError(error instanceof Error ? error.message : "Failed to initialize map.");
      return undefined;
    }
  }, []);

  useEffect(() => {
    if (!tileLayerRef.current) return;
    const layerConfig = MAP_LAYERS.find((layer) => layer.id === activeBaseLayer);
    if (!layerConfig) return;
    tileLayerRef.current.setUrl(layerConfig.url);
    tileLayerRef.current.options.attribution = layerConfig.attribution;
  }, [activeBaseLayer]);

  return (
    <div className="ndvi-grid">
      <div className="panel ndvi-controls">
        <h2>NDVI Explorer</h2>
        <p className="muted">
          Search a location, select a rectangle on the map, and get NDVI + agricultural insights.
        </p>

        <form onSubmit={handleLocationSearch} className="ndvi-search">
          <label>
            Search Location
            <div className="ndvi-search-row">
              <input
                type="text"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="City, village, or lat,lng"
              />
              <button type="submit" disabled={isSearching || !token}>
                {isSearching ? "Searching..." : "Search"}
              </button>
            </div>
          </label>
          {searchError ? <p className="error">{searchError}</p> : null}
          <p className="muted small">Selected: {activeLocation.name}</p>
        </form>

        <div className="ndvi-card">
          <p className="label">Area Selection</p>
          <p className="muted small">{selectionStatus}</p>
          <p className="muted small">Point A: {formatCoord(selectionStart)}</p>
          <p className="muted small">Point B: {formatCoord(selectionEnd)}</p>
          {selectedBounds ? (
            <p className="muted small">
              Center: {formatCoord(selectedBounds.center)}
            </p>
          ) : null}
          <button type="button" className="ghost" onClick={resetSelectionState}>
            Clear Selection
          </button>
        </div>

        <div className="ndvi-card">
          <p className="label">Base Map</p>
          <div className="toggle-row">
            {MAP_LAYERS.map((layer) => (
              <button
                key={layer.id}
                type="button"
                className={activeBaseLayer === layer.id ? "active" : ""}
                onClick={() => setActiveBaseLayer(layer.id)}
              >
                {layer.name.split(" ")[0]}
              </button>
            ))}
          </div>
        </div>

        {ndviSource ? (
          <div className="ndvi-card">
            <p className="label">NDVI Source</p>
            <p className="muted small">{ndviSource.provider}</p>
            <p className="muted small">Scene: {ndviSource.sceneId}</p>
            <p className="muted small">Date: {ndviSource.acquiredAt || "NA"}</p>
            <p className="muted small">Cloud Cover: {Number(ndviSource.cloudCover || 0).toFixed(1)}%</p>
          </div>
        ) : null}

        {ndviError ? (
          <div className="ndvi-card error-box">
            <p className="label">NDVI Error</p>
            <p className="small">{ndviError}</p>
          </div>
        ) : null}

        {landClassification ? (
          <div className="ndvi-card">
            <p className="label">Land Type</p>
            <p className="value">{landClassification.label}</p>
            <p className="muted small">{landClassification.reason}</p>
            {landClassification.confidence ? (
              <p className="muted small">Confidence: {landClassification.confidence}%</p>
            ) : null}
          </div>
        ) : null}

        {ndviStats ? (
          <div className="ndvi-card">
            <p className="label">NDVI Stats</p>
            <p className="muted small">
              Mean: <strong>{Number(ndviStats.mean || 0).toFixed(3)}</strong>
            </p>
            <p className="muted small">
              Min / Max: {Number(ndviStats.min || 0).toFixed(3)} / {Number(ndviStats.max || 0).toFixed(3)}
            </p>
            <p className="muted small">Std Dev: {Number(ndviStats.stdDev || 0).toFixed(3)}</p>
          </div>
        ) : null}

        {agriInsights ? (
          <div className="ndvi-card">
            <p className="label">Agricultural Insights</p>
            <p className="muted small">{agriInsights.summary}</p>
            <p className="muted small">
              Weather (7d): Rain {agriInsights.weather?.rainfall7d ?? "NA"} mm, Max Temp{" "}
              {agriInsights.weather?.maxTempAvg ?? "NA"} C
            </p>
            <p className="muted small">Irrigation: {agriInsights.irrigation}</p>
            <div className="chip-row">
              {(agriInsights.recommendedCrops || []).map((crop) => (
                <span key={crop.name} className="chip">
                  {crop.name} ({crop.suitability}%)
                </span>
              ))}
            </div>
          </div>
        ) : null}

        {agriError ? (
          <div className="ndvi-card warning-box">
            <p className="label">Agricultural Insights Error</p>
            <p className="small">{agriError}</p>
          </div>
        ) : null}

      </div>

      <div className="panel ndvi-map">
        <div className="map-header">
          <div>
            <h2>NDVI Map</h2>
            <p className="muted small">Click two corners to select the land area.</p>
          </div>
          <div className="chip-row">
            <span className="chip">
              {selectedBounds ? "Area Selected" : "No Selection"}
            </span>
            {isProcessing ? <span className="chip">Processing...</span> : null}
          </div>
        </div>
        {mapError ? (
          <div className="ndvi-card error-box">
            <p className="label">Map Error</p>
            <p className="small">{mapError}</p>
          </div>
        ) : null}
        <div ref={mapContainerRef} className="map-frame" />

        <div className="ndvi-card timeline-card">
          <p className="label">NDVI Timeline (Yearly)</p>
          {timeline.length ? (
            <div className="timeline-table">
              {timeline.map((item) => (
                <div key={item.year} className="timeline-row">
                  <span>{item.year}</span>
                  <span>
                    {item.status === "OK" ? Number(item.mean || 0).toFixed(3) : item.status}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="muted small">Timeline appears after NDVI loads for a selected region.</p>
          )}
          {timelineError ? <p className="muted small">{timelineError}</p> : null}
        </div>
      </div>
    </div>
  );
}
