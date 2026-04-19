import { useEffect, useMemo, useState } from "react";
import { api } from "./api";
import NdviExplorer from "./NdviExplorer";

const TOKEN_KEY = "soil_manager_token";

const initialReadingForm = {
  temperature: "30",
  humidity: "60",
  soilValue: "650",
  soilStatus: "DRY",
  lightStatus: "DARK",
  cropStatus: "DRY - WATER",
  ndviValue: "",
};

const formatDateTime = (value) => {
  if (!value) return "-";
  return new Date(value).toLocaleString();
};

const formatNdvi = (value) => {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return "-";
  return Number(value).toFixed(2);
};

function App() {
  const [mode, setMode] = useState("login");
  const [token, setToken] = useState(localStorage.getItem(TOKEN_KEY) || "");
  const [user, setUser] = useState(null);
  const [authForm, setAuthForm] = useState({ name: "", email: "", password: "" });
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState("");

  const [latest, setLatest] = useState(null);
  const [readings, setReadings] = useState([]);
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [dashboardError, setDashboardError] = useState("");

  const [readingForm, setReadingForm] = useState(initialReadingForm);
  const [saveLoading, setSaveLoading] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [velloreDataset, setVelloreDataset] = useState(null);
  const [velloreComparison, setVelloreComparison] = useState(null);

  const cropStatusText = useMemo(() => {
    if (!latest) return "No data";
    const status = String(latest.cropStatus || "");
    if (status === "HEALTHY") return "Healthy";
    if (status.includes("DRY")) return "Needs water";
    if (status.includes("LOW LIGHT")) return "Needs light";
    return status || "No status";
  }, [latest]);

  const soilProfileText = useMemo(() => {
    if (!latest) return "No data";
    return latest.soilProfile || "No NDVI";
  }, [latest]);

  const comparisonText = useMemo(() => {
    if (!latest) return "";
    if (!velloreComparison?.assessment?.summary) {
      return "Live sensor data is available. Waiting for Vellore dataset comparison.";
    }
    return velloreComparison.assessment.summary;
  }, [latest, velloreComparison]);

  const loadDashboard = async (activeToken) => {
    setDashboardLoading(true);
    setDashboardError("");

    try {
      const [latestResult, readingsResult, velloreResult] = await Promise.all([
        api.getLatestReading(activeToken),
        api.getReadings(activeToken, 25),
        api.getVelloreLiveComparison(activeToken),
      ]);

      setLatest(latestResult.reading);
      setReadings(readingsResult.readings || []);
      setVelloreComparison(velloreResult?.comparison || null);
      setVelloreDataset(velloreResult?.dataset || null);
    } catch (error) {
      setDashboardError(error.message);
    } finally {
      setDashboardLoading(false);
    }
  };

  useEffect(() => {
    if (!token) {
      setUser(null);
      setLatest(null);
      setReadings([]);
      setVelloreComparison(null);
      setVelloreDataset(null);
      return;
    }

    let isMounted = true;

    api.me(token)
      .then((result) => {
        if (!isMounted) return;
        setUser(result.user);
        loadDashboard(token);
      })
      .catch(() => {
        if (!isMounted) return;
        handleLogout();
      });

    return () => {
      isMounted = false;
    };
  }, [token]);

  useEffect(() => {
    if (!token || !user) return undefined;

    const timer = setInterval(() => {
      loadDashboard(token);
    }, 15000);

    return () => clearInterval(timer);
  }, [token, user]);

  const handleAuthInput = (event) => {
    const { name, value } = event.target;
    setAuthForm((prev) => ({ ...prev, [name]: value }));
  };

  const handleReadingInput = (event) => {
    const { name, value } = event.target;
    setReadingForm((prev) => ({ ...prev, [name]: value }));
  };

  const handleAuthSubmit = async (event) => {
    event.preventDefault();
    setAuthLoading(true);
    setAuthError("");

    try {
      const payload = {
        email: authForm.email.trim(),
        password: authForm.password,
      };

      const result =
        mode === "register"
          ? await api.register({ ...payload, name: authForm.name.trim() })
          : await api.login(payload);

      localStorage.setItem(TOKEN_KEY, result.token);
      setToken(result.token);
      setUser(result.user);
      setAuthForm({ name: "", email: "", password: "" });
    } catch (error) {
      setAuthError(error.message);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem(TOKEN_KEY);
    setToken("");
    setUser(null);
  };

  const handleReadingSubmit = async (event) => {
    event.preventDefault();
    setSaveLoading(true);
    setSaveError("");

    try {
      const payload = {
        temperature: Number(readingForm.temperature),
        humidity: Number(readingForm.humidity),
        soilValue: Number(readingForm.soilValue),
        soilStatus: readingForm.soilStatus,
        lightStatus: readingForm.lightStatus,
        cropStatus: readingForm.cropStatus,
      };

      const ndviValue = readingForm.ndviValue.trim();
      if (ndviValue) {
        payload.ndviValue = Number(ndviValue);
      }

      await api.createReading(token, payload);

      setReadingForm(initialReadingForm);
      await loadDashboard(token);
    } catch (error) {
      setSaveError(error.message);
    } finally {
      setSaveLoading(false);
    }
  };

  if (!user) {
    return (
      <main className="auth-shell">
        <section className="auth-panel">
          <h1>Soil Manager</h1>
          <p className="subtitle">
            Monitor soil, temperature, humidity, and crop status with secure user access.
          </p>

          <div className="mode-toggle">
            <button
              type="button"
              className={mode === "login" ? "active" : ""}
              onClick={() => setMode("login")}
            >
              Login
            </button>
            <button
              type="button"
              className={mode === "register" ? "active" : ""}
              onClick={() => setMode("register")}
            >
              Register
            </button>
          </div>

          <form onSubmit={handleAuthSubmit} className="auth-form">
            {mode === "register" && (
              <label>
                Name
                <input
                  type="text"
                  name="name"
                  value={authForm.name}
                  onChange={handleAuthInput}
                  required
                />
              </label>
            )}

            <label>
              Email
              <input
                type="email"
                name="email"
                value={authForm.email}
                onChange={handleAuthInput}
                required
              />
            </label>

            <label>
              Password
              <input
                type="password"
                name="password"
                value={authForm.password}
                onChange={handleAuthInput}
                required
                minLength={6}
              />
            </label>

            {authError ? <p className="error">{authError}</p> : null}

            <button type="submit" disabled={authLoading}>
              {authLoading ? "Please wait..." : mode === "register" ? "Create account" : "Login"}
            </button>
          </form>
        </section>
      </main>
    );
  }

  return (
    <main className="dashboard-shell">
      <header className="topbar">
        <div>
          <h1>Soil Manager</h1>
          <p>Welcome, {user.name}</p>
        </div>
        <div className="topbar-actions">
          <button type="button" onClick={() => loadDashboard(token)} disabled={dashboardLoading}>
            Refresh
          </button>
          <button type="button" className="danger" onClick={handleLogout}>
            Logout
          </button>
        </div>
      </header>

      {dashboardError ? <p className="error">{dashboardError}</p> : null}

      <section className="metrics-grid">
        <article>
          <h2>Soil Profile</h2>
          <p className="value">{soilProfileText}</p>
        </article>
        <article>
          <h2>Crop Status</h2>
          <p className="value">{cropStatusText}</p>
        </article>
        <article>
          <h2>Temperature</h2>
          <p className="value">{latest ? `${latest.temperature} C` : "-"}</p>
        </article>
        <article>
          <h2>Humidity</h2>
          <p className="value">{latest ? `${latest.humidity} %` : "-"}</p>
        </article>
        <article>
          <h2>Last Update</h2>
          <p className="value small">{formatDateTime(latest?.createdAt)}</p>
        </article>
      </section>

      <section className="comparison-hero">
        <div className="comparison-header">
          <div>
            <p className="eyebrow">Vellore Dataset + Live Sensor</p>
            <h2>Live Comparison</h2>
            <p className="muted">
              Google-sourced Vellore climate dataset compared directly with your live sensor data.
            </p>
          </div>
          <div className="comparison-badges">
            <span className="chip">
              {velloreDataset ? "Dataset: Loaded" : "Dataset: Loading"}
            </span>
            <span className="chip">{latest ? "Sensor: Online" : "Sensor: Offline"}</span>
          </div>
        </div>
        <div className="comparison-grid">
          <div className="comparison-main">
            <p className="comparison-text">
              {comparisonText
                ? comparisonText
                : latest
                  ? "Waiting for Vellore comparison analysis..."
                  : "Waiting for live sensor data..."}
            </p>
            <div className="comparison-hint">
              Baseline month: {velloreComparison?.baseline?.monthName || "N/A"}
            </div>
          </div>
          <div className="comparison-side">
            <div className="comparison-card">
              <h3>Sensor Snapshot</h3>
              {latest ? (
                <div className="comparison-list">
                  <div className="comparison-row">
                    <span>Soil</span>
                    <strong>{latest.soilStatus} ({latest.soilValue})</strong>
                  </div>
                  <div className="comparison-row">
                    <span>Temperature</span>
                    <strong>{latest.temperature} C</strong>
                  </div>
                  <div className="comparison-row">
                    <span>Humidity</span>
                    <strong>{latest.humidity} %</strong>
                  </div>
                  <div className="comparison-row">
                    <span>Light</span>
                    <strong>{latest.lightStatus}</strong>
                  </div>
                  <div className="comparison-row">
                    <span>Crop</span>
                    <strong>{latest.cropStatus}</strong>
                  </div>
                </div>
              ) : (
                <p className="muted small">No live sensor data yet.</p>
              )}
            </div>
            <div className="comparison-card">
              <h3>Vellore Baseline</h3>
              {velloreComparison ? (
                <div className="comparison-list">
                  <div className="comparison-row">
                    <span>Month</span>
                    <strong>{velloreComparison.baseline?.monthName}</strong>
                  </div>
                  <div className="comparison-row">
                    <span>Temp Range</span>
                    <strong>
                      {velloreComparison.baseline?.avgLowC} C to {velloreComparison.baseline?.avgHighC} C
                    </strong>
                  </div>
                  <div className="comparison-row">
                    <span>Humidity</span>
                    <strong>{velloreComparison.baseline?.avgHumidityPct}%</strong>
                  </div>
                  <div className="comparison-row">
                    <span>Rainfall</span>
                    <strong>{velloreComparison.baseline?.avgRainfallMm} mm</strong>
                  </div>
                  <div className="comparison-row">
                    <span>Temp Delta</span>
                    <strong>{velloreComparison.delta?.temperatureC > 0 ? "+" : ""}{velloreComparison.delta?.temperatureC} C</strong>
                  </div>
                  <div className="comparison-row">
                    <span>Humidity Delta</span>
                    <strong>{velloreComparison.delta?.humidityPct > 0 ? "+" : ""}{velloreComparison.delta?.humidityPct}%</strong>
                  </div>
                  <div className="comparison-row">
                    <span>Alert Level</span>
                    <strong>{velloreComparison.assessment?.alertLevel || "N/A"}</strong>
                  </div>
                </div>
              ) : (
                <p className="muted small">Vellore baseline comparison will appear after live data is available.</p>
              )}
              {velloreDataset?.sources?.length ? (
                <p className="muted small">Source: {velloreDataset.sources[0].title}</p>
              ) : null}
            </div>
          </div>
        </div>
      </section>

      <section className="panel-grid">
        <article className="panel">
          <h2>Add Reading</h2>
          <form className="reading-form" onSubmit={handleReadingSubmit}>
            <label>
              Temperature (C)
              <input
                type="number"
                step="0.1"
                name="temperature"
                value={readingForm.temperature}
                onChange={handleReadingInput}
                required
              />
            </label>
            <label>
              Humidity (%)
              <input
                type="number"
                step="0.1"
                name="humidity"
                value={readingForm.humidity}
                onChange={handleReadingInput}
                required
              />
            </label>
            <label>
              Soil Value (0-1023)
              <input
                type="number"
                name="soilValue"
                value={readingForm.soilValue}
                onChange={handleReadingInput}
                required
              />
            </label>
            <label>
              Soil Status
              <select
                name="soilStatus"
                value={readingForm.soilStatus}
                onChange={handleReadingInput}
              >
                <option value="DRY">DRY</option>
                <option value="WET">WET</option>
              </select>
            </label>
            <label>
              Light Status
              <select
                name="lightStatus"
                value={readingForm.lightStatus}
                onChange={handleReadingInput}
              >
                <option value="BRIGHT">BRIGHT</option>
                <option value="DARK">DARK</option>
              </select>
            </label>
            <label>
              Crop Status
              <input
                type="text"
                name="cropStatus"
                value={readingForm.cropStatus}
                onChange={handleReadingInput}
                required
              />
            </label>
            <label>
              NDVI (-1 to 1)
              <input
                type="number"
                step="0.01"
                min="-1"
                max="1"
                name="ndviValue"
                value={readingForm.ndviValue}
                onChange={handleReadingInput}
                placeholder="0.45"
              />
            </label>

            {saveError ? <p className="error">{saveError}</p> : null}

            <button type="submit" disabled={saveLoading}>
              {saveLoading ? "Saving..." : "Save Reading"}
            </button>
          </form>
        </article>

        <article className="panel">
          <h2>Recent Readings</h2>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Temp</th>
                  <th>Humidity</th>
                  <th>Soil</th>
                  <th>Light</th>
                  <th>Status</th>
                  <th>NDVI</th>
                  <th>Soil Profile</th>
                </tr>
              </thead>
              <tbody>
                {readings.length === 0 ? (
                  <tr>
                    <td colSpan={8}>No readings yet</td>
                  </tr>
                ) : (
                  readings.map((reading) => (
                    <tr key={reading.id}>
                      <td>{formatDateTime(reading.createdAt)}</td>
                      <td>{reading.temperature} C</td>
                      <td>{reading.humidity} %</td>
                      <td>{`${reading.soilStatus} (${reading.soilValue})`}</td>
                      <td>{reading.lightStatus}</td>
                      <td>{reading.cropStatus}</td>
                      <td>
                        {reading.ndviValue !== null && reading.ndviValue !== undefined
                          ? `${formatNdvi(reading.ndviValue)}${reading.ndviCategory ? ` (${reading.ndviCategory})` : ""}`
                          : "-"}
                      </td>
                      <td>{reading.soilProfile || "-"}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </article>
      </section>

      <section className="ndvi-section">
        <NdviExplorer token={token} latest={latest} />
      </section>
    </main>
  );
}

export default App;
