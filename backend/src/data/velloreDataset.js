const VELLORE_LOCATION = {
  name: "Vellore, Tamil Nadu, India",
  latitude: 12.9165,
  longitude: 79.1325,
};

const MONTHLY_CLIMATE = [
  { month: 1, monthName: "January", avgHighC: 29.5, avgLowC: 17.4, avgHumidityPct: 63, avgRainfallMm: 7 },
  { month: 2, monthName: "February", avgHighC: 32.2, avgLowC: 18.1, avgHumidityPct: 53, avgRainfallMm: 5 },
  { month: 3, monthName: "March", avgHighC: 35.4, avgLowC: 21.2, avgHumidityPct: 53, avgRainfallMm: 17 },
  { month: 4, monthName: "April", avgHighC: 38.5, avgLowC: 24.8, avgHumidityPct: 53, avgRainfallMm: 19 },
  { month: 5, monthName: "May", avgHighC: 39.4, avgLowC: 27.8, avgHumidityPct: 47, avgRainfallMm: 29 },
  { month: 6, monthName: "June", avgHighC: 35.8, avgLowC: 26.7, avgHumidityPct: 52, avgRainfallMm: 51 },
  { month: 7, monthName: "July", avgHighC: 34.3, avgLowC: 25.7, avgHumidityPct: 56, avgRainfallMm: 65 },
  { month: 8, monthName: "August", avgHighC: 33.8, avgLowC: 24.8, avgHumidityPct: 62, avgRainfallMm: 70 },
  { month: 9, monthName: "September", avgHighC: 33.0, avgLowC: 23.7, avgHumidityPct: 69, avgRainfallMm: 91 },
  { month: 10, monthName: "October", avgHighC: 31.3, avgLowC: 22.2, avgHumidityPct: 75, avgRainfallMm: 129 },
  { month: 11, monthName: "November", avgHighC: 29.2, avgLowC: 19.9, avgHumidityPct: 79, avgRainfallMm: 97 },
  { month: 12, monthName: "December", avgHighC: 28.2, avgLowC: 18.4, avgHumidityPct: 78, avgRainfallMm: 40 },
];

const SOURCES = [
  {
    title: "Weather Atlas: Climate and monthly weather forecast Vellore, India",
    url: "https://www.weather-atlas.com/en/india/vellore-climate",
    fields: [
      "Average monthly high/low temperature",
      "Average monthly humidity",
      "Average monthly rainfall",
    ],
    fetchedAt: "2026-04-18",
  },
  {
    title: "Wikipedia: Vellore (Geography and climate)",
    url: "https://en.wikipedia.org/wiki/Vellore",
    fields: [
      "City-level humidity and rainfall context",
      "Overall climate range context",
    ],
    fetchedAt: "2026-04-18",
  },
];

const midpoint = (a, b) => Number(((Number(a) + Number(b)) / 2).toFixed(1));

const getTemperatureStatus = (temperature, baseline) => {
  const lowGuard = baseline.avgLowC - 2;
  const highGuard = baseline.avgHighC + 2;
  if (temperature < lowGuard) return "LOW";
  if (temperature > highGuard) return "HIGH";
  return "NORMAL";
};

const getHumidityStatus = (humidity, baseline) => {
  const lowGuard = baseline.avgHumidityPct - 10;
  const highGuard = baseline.avgHumidityPct + 10;
  if (humidity < lowGuard) return "LOW";
  if (humidity > highGuard) return "HIGH";
  return "NORMAL";
};

const getSoilConditionStatus = (reading, baseline) => {
  if (reading.soilStatus === "DRY" && baseline.avgRainfallMm <= 30) return "SEASONALLY_EXPECTED_DRY";
  if (reading.soilStatus === "DRY" && baseline.avgRainfallMm > 30) return "DRIER_THAN_USUAL";
  if (reading.soilStatus === "WET" && baseline.avgRainfallMm >= 70) return "SEASONALLY_EXPECTED_WET";
  if (reading.soilStatus === "WET" && baseline.avgRainfallMm < 30) return "WETTER_THAN_USUAL";
  return "NEUTRAL";
};

const buildSummary = ({ monthName, tempStatus, humidityStatus, soilConditionStatus, deltaTemp, deltaHumidity }) => {
  const summaryParts = [];

  if (tempStatus === "HIGH") {
    summaryParts.push(`Temperature is ${Math.abs(deltaTemp).toFixed(1)} C above Vellore ${monthName} baseline.`);
  } else if (tempStatus === "LOW") {
    summaryParts.push(`Temperature is ${Math.abs(deltaTemp).toFixed(1)} C below Vellore ${monthName} baseline.`);
  } else {
    summaryParts.push(`Temperature is aligned with Vellore ${monthName} baseline.`);
  }

  if (humidityStatus === "HIGH") {
    summaryParts.push(`Humidity is ${Math.abs(deltaHumidity).toFixed(1)}% above expected.`);
  } else if (humidityStatus === "LOW") {
    summaryParts.push(`Humidity is ${Math.abs(deltaHumidity).toFixed(1)}% below expected.`);
  } else {
    summaryParts.push("Humidity is near the expected monthly pattern.");
  }

  if (soilConditionStatus === "DRIER_THAN_USUAL") {
    summaryParts.push("Soil is drier than usual for this month in Vellore.");
  } else if (soilConditionStatus === "WETTER_THAN_USUAL") {
    summaryParts.push("Soil appears wetter than usual for this month in Vellore.");
  } else if (soilConditionStatus === "SEASONALLY_EXPECTED_DRY") {
    summaryParts.push("Dry soil is seasonally expected for this month.");
  } else if (soilConditionStatus === "SEASONALLY_EXPECTED_WET") {
    summaryParts.push("Wet soil is seasonally expected for this month.");
  }

  return summaryParts.join(" ");
};

export const getVelloreDataset = () => ({
  location: VELLORE_LOCATION,
  monthlyClimate: MONTHLY_CLIMATE.map((item) => ({
    ...item,
    avgMidTempC: midpoint(item.avgLowC, item.avgHighC),
  })),
  sources: SOURCES,
  generatedAt: new Date().toISOString(),
});

export const getCurrentMonthBaseline = (now = new Date()) => {
  const month = now.getMonth() + 1;
  const record = MONTHLY_CLIMATE.find((item) => item.month === month) || MONTHLY_CLIMATE[0];
  return {
    ...record,
    avgMidTempC: midpoint(record.avgLowC, record.avgHighC),
  };
};

export const compareLiveReadingWithVellore = (reading, now = new Date()) => {
  const baseline = getCurrentMonthBaseline(now);
  const liveTemperature = Number(reading.temperature);
  const liveHumidity = Number(reading.humidity);

  const deltaTemp = Number((liveTemperature - baseline.avgMidTempC).toFixed(1));
  const deltaHumidity = Number((liveHumidity - baseline.avgHumidityPct).toFixed(1));

  const tempStatus = getTemperatureStatus(liveTemperature, baseline);
  const humidityStatus = getHumidityStatus(liveHumidity, baseline);
  const soilConditionStatus = getSoilConditionStatus(reading, baseline);

  const alertLevel = [tempStatus, humidityStatus].filter((status) => status !== "NORMAL").length >= 2
    ? "HIGH"
    : [tempStatus, humidityStatus].some((status) => status !== "NORMAL")
      ? "MEDIUM"
      : "LOW";

  return {
    comparedAt: new Date().toISOString(),
    baseline,
    live: {
      temperature: liveTemperature,
      humidity: liveHumidity,
      soilStatus: reading.soilStatus,
      soilValue: reading.soilValue,
      lightStatus: reading.lightStatus,
      cropStatus: reading.cropStatus,
      createdAt: reading.createdAt,
    },
    delta: {
      temperatureC: deltaTemp,
      humidityPct: deltaHumidity,
    },
    assessment: {
      tempStatus,
      humidityStatus,
      soilConditionStatus,
      alertLevel,
      summary: buildSummary({
        monthName: baseline.monthName,
        tempStatus,
        humidityStatus,
        soilConditionStatus,
        deltaTemp,
        deltaHumidity,
      }),
    },
  };
};
