const API_BASE = import.meta.env.VITE_API_URL || "http://localhost:4000/api";

const parseResponse = async (response) => {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.message || "Request failed");
  }
  return data;
};

export const api = {
  register: (payload) =>
    fetch(`${API_BASE}/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }).then(parseResponse),

  login: (payload) =>
    fetch(`${API_BASE}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }).then(parseResponse),

  me: (token) =>
    fetch(`${API_BASE}/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
    }).then(parseResponse),

  getLatestReading: (token) =>
    fetch(`${API_BASE}/readings/latest`, {
      headers: { Authorization: `Bearer ${token}` },
    }).then(parseResponse),

  getReadings: (token, limit = 20) =>
    fetch(`${API_BASE}/readings?limit=${limit}`, {
      headers: { Authorization: `Bearer ${token}` },
    }).then(parseResponse),

  createReading: (token, payload) =>
    fetch(`${API_BASE}/readings`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    }).then(parseResponse),

  searchLocation: (token, query) =>
    fetch(`${API_BASE}/geo/search?q=${encodeURIComponent(query)}`, {
      headers: { Authorization: `Bearer ${token}` },
    }).then(parseResponse),

  fetchCurrentNdvi: (token, payload) =>
    fetch(`${API_BASE}/ndvi/current`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    }).then(parseResponse),

  fetchNdviTimeline: (token, payload) =>
    fetch(`${API_BASE}/ndvi/timeline`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    }).then(parseResponse),

  fetchAgriInsights: (token, payload) =>
    fetch(`${API_BASE}/agri/insights`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    }).then(parseResponse),

  getVelloreDataset: (token) =>
    fetch(`${API_BASE}/vellore/dataset`, {
      headers: { Authorization: `Bearer ${token}` },
    }).then(parseResponse),

  getVelloreLiveComparison: (token) =>
    fetch(`${API_BASE}/vellore/compare/live`, {
      headers: { Authorization: `Bearer ${token}` },
    }).then(parseResponse),
};
