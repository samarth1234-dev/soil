import "dotenv/config";
import { SerialPort } from "serialport";
import { ReadlineParser } from "@serialport/parser-readline";

const serialPath = process.env.SERIAL_PORT || "/dev/ttyUSB0";
const baudRate = Number(process.env.SERIAL_BAUD || 9600);
const backendUrl = process.env.BACKEND_API_URL || "http://localhost:4000/api/readings/device";
const deviceKey = process.env.DEVICE_API_KEY;

if (!deviceKey) {
  throw new Error("DEVICE_API_KEY is required for serial ingestion");
}

const port = new SerialPort({ path: serialPath, baudRate });
const parser = port.pipe(new ReadlineParser({ delimiter: "\n" }));

console.log(`Listening on ${serialPath} @ ${baudRate}`);
console.log(`Forwarding to ${backendUrl}`);

const mapPayload = (raw) => {
  const payload = JSON.parse(raw);
  const ndviCandidate = Number(payload.ndviValue);

  const mapped = {
    temperature: Number(payload.temperature),
    humidity: Number(payload.humidity),
    soilValue: Number(payload.soilValue),
    soilStatus: String(payload.soilStatus || "").toUpperCase(),
    lightStatus: String(payload.lightStatus || "").toUpperCase(),
    cropStatus: String(payload.cropStatus || "UNKNOWN"),
  };

  if (Number.isFinite(ndviCandidate)) {
    mapped.ndviValue = ndviCandidate;
  }

  return mapped;
};

parser.on("data", async (line) => {
  const trimmed = line.trim();
  if (!trimmed.startsWith("{")) {
    return;
  }

  try {
    const body = mapPayload(trimmed);

    const response = await fetch(backendUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-device-key": deviceKey,
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const text = await response.text();
      console.error("Forward failed:", text);
      return;
    }

    console.log("Reading saved", body);
  } catch (error) {
    console.error("Skip invalid serial line:", trimmed);
  }
});

port.on("error", (error) => {
  console.error("Serial port error:", error.message);
});
