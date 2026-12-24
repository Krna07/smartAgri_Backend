// Weather-based irrigation advice — powered by Open-Meteo (free, no API key)
const WEATHER_CACHE_TTL = 15 * 60 * 1000; // 15 minutes
const cache = new Map(); // "lat,lon" -> { data, fetchedAt }

const WEATHER_CODES = {
  0: 'Clear sky', 1: 'Mostly clear', 2: 'Partly cloudy', 3: 'Overcast',
  45: 'Fog', 48: 'Rime fog', 51: 'Light drizzle', 53: 'Drizzle', 55: 'Heavy drizzle',
  61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 71: 'Light snow', 73: 'Snow',
  75: 'Heavy snow', 80: 'Rain showers', 81: 'Rain showers', 82: 'Violent showers',
  95: 'Thunderstorm', 96: 'Thunderstorm + hail', 99: 'Severe thunderstorm',
};

const describeCode = (code) => WEATHER_CODES[code] || 'Unknown';

async function fetchWeather(latitude, longitude) {
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}` +
    `&current=temperature_2m,relative_humidity_2m,precipitation,weather_code` +
    `&hourly=temperature_2m,relative_humidity_2m,precipitation_probability,precipitation` +
    `&forecast_days=1&timezone=auto`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`Open-Meteo responded ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function getForecastHours(weather, horizon = 12) {
  const h = weather.hourly || {};
  const times = h.time || [];
  const now = Date.now();
  const out = [];
  for (let i = 0; i < times.length && out.length < horizon; i++) {
    const t = new Date(times[i]).getTime();
    if (t < now - 60 * 60 * 1000) continue; // skip past hours
    out.push({
      time: times[i],
      temperature: h.temperature_2m?.[i] ?? null,
      humidity: h.relative_humidity_2m?.[i] ?? null,
      rainProbability: h.precipitation_probability?.[i] ?? 0,
      rainMm: h.precipitation?.[i] ?? 0,
    });
  }
  return out;
}

function findIncomingRain(hours, horizon = 6) {
  // Rain counts as "expected" if probability >= 50% or forecast mm >= 1 within horizon hours
  for (let i = 0; i < Math.min(hours.length, horizon); i++) {
    const hh = hours[i];
    if ((hh.rainProbability ?? 0) >= 50 || (hh.rainMm ?? 0) >= 1) {
      return { expected: true, withinHours: i + 1, probability: hh.rainProbability, mm: hh.rainMm };
    }
  }
  return { expected: false, withinHours: null, probability: null, mm: null };
}

function buildAdvice(weather, hours, rain, avgSoilMoisture) {
  const current = weather.current || {};
  const temps = hours.map(x => x.temperature).filter(v => typeof v === 'number');
  const hums = hours.map(x => x.humidity).filter(v => typeof v === 'number');
  const maxTemp = temps.length ? Math.max(...temps) : (current.temperature_2m ?? 0);
  const avgHum = hums.length ? hums.reduce((a, b) => a + b, 0) / hums.length : (current.relative_humidity_2m ?? 0);

  const soil = typeof avgSoilMoisture === 'number' && !Number.isNaN(avgSoilMoisture)
    ? Math.round(avgSoilMoisture) : null;

  const adjustments = [];
  if (maxTemp >= 35) adjustments.push(`High temperature forecast (${Math.round(maxTemp)}°C) — evaporation is high, prefer irrigating early morning or evening and consider a longer cycle.`);
  if (avgHum >= 80) adjustments.push(`High humidity forecast (${Math.round(avgHum)}%) — soil loses less water, a shorter cycle may be enough.`);

  let decision, reason;

  if (rain.expected) {
    if (soil !== null && soil < 15) {
      decision = 'irrigate-short';
      reason = `Soil is critically dry (${soil}%) despite rain expected in ${rain.withinHours}h — run a short cycle now, the rain will finish the job.`;
    } else {
      decision = 'postpone';
      reason = `Rain expected within ${rain.withinHours}h (${rain.probability}% chance, ~${rain.mm}mm) — postpone irrigation to save water.`;
    }
  } else if (soil !== null && soil < 30) {
    decision = 'irrigate';
    reason = `Average soil moisture is low (${soil}%) and no rain is expected — irrigation recommended now.`;
  } else {
    decision = 'skip';
    reason = soil !== null
      ? `Soil moisture is adequate (${soil}%) and no rain is expected soon — no irrigation needed right now.`
      : `No rain expected in the next hours — irrigation not urgently needed.`;
  }

  return {
    decision, // 'postpone' | 'irrigate' | 'irrigate-short' | 'skip'
    reason,
    adjustments,
    rain,
    soilMoisture: soil,
    forecast: {
      maxTemp: Math.round(maxTemp),
      avgHumidity: Math.round(avgHum),
      description: describeCode(current.weather_code),
    },
  };
}

async function getWeatherReport(latitude, longitude, avgSoilMoisture) {
  const key = `${Number(latitude).toFixed(2)},${Number(longitude).toFixed(2)}`;
  const cached = cache.get(key);
  let weather;
  if (cached && Date.now() - cached.fetchedAt < WEATHER_CACHE_TTL) {
    weather = cached.data;
  } else {
    weather = await fetchWeather(latitude, longitude);
    cache.set(key, { data: weather, fetchedAt: Date.now() });
  }

  const hours = getForecastHours(weather, 12);
  const rain = findIncomingRain(hours, 6);
  const advice = buildAdvice(weather, hours, rain, avgSoilMoisture);

  const current = weather.current || {};
  return {
    location: { latitude: Number(latitude), longitude: Number(longitude) },
    current: {
      temperature: current.temperature_2m,
      humidity: current.relative_humidity_2m,
      precipitation: current.precipitation,
      description: describeCode(current.weather_code),
    },
    hourly: hours.slice(0, 12),
    advice,
  };
}

module.exports = { getWeatherReport };
