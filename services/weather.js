// Weather-based irrigation advice — powered by WeatherAPI.com
const axios = require('axios');

const WEATHER_CACHE_TTL = 15 * 60 * 1000; // 15 minutes
const cache = new Map(); // "lat,lon" -> { data, fetchedAt }

async function fetchWeather(latitude, longitude) {
  const apiKey = process.env.WEATHER_API_KEY;
  const url = `https://api.weatherapi.com/v1/forecast.json?key=${apiKey}&q=${latitude},${longitude}&days=1&aqi=no&alerts=no`;
  const response = await axios.get(url, { timeout: 8000 });
  return response.data;
}

function buildAdvice(data, avgSoilMoisture) {
  const current  = data.current  || {};
  const forecast = data.forecast?.forecastday?.[0] || {};
  const hours    = forecast.hour || [];

  const now = Date.now();

  // Find upcoming rain in the next 6 hours
  let rainExpected = false;
  let rainWithinHours = null;
  let rainProbability = null;
  let rainMm = null;

  for (const h of hours) {
    const hTime = new Date(h.time).getTime();
    if (hTime < now - 60 * 60 * 1000) continue; // skip past hours
    const hoursAway = Math.round((hTime - now) / (60 * 60 * 1000));
    if (hoursAway > 6) break;
    if ((h.chance_of_rain ?? 0) >= 50 || (h.precip_mm ?? 0) >= 1) {
      rainExpected     = true;
      rainWithinHours  = hoursAway || 1;
      rainProbability  = h.chance_of_rain;
      rainMm           = h.precip_mm;
      break;
    }
  }

  const maxTemp = forecast.day?.maxtemp_c ?? current.temp_c ?? 0;
  const avgHum  = current.humidity ?? 0;

  const soil = typeof avgSoilMoisture === 'number' && !Number.isNaN(avgSoilMoisture)
    ? Math.round(avgSoilMoisture) : null;

  const adjustments = [];
  if (maxTemp >= 35) adjustments.push(`High temperature forecast (${Math.round(maxTemp)}°C) — evaporation is high, prefer irrigating early morning or evening and consider a longer cycle.`);
  if (avgHum >= 80)  adjustments.push(`High humidity (${Math.round(avgHum)}%) — soil loses less water, a shorter cycle may be enough.`);

  let decision, reason;

  if (rainExpected) {
    if (soil !== null && soil < 15) {
      decision = 'irrigate-short';
      reason   = `Soil is critically dry (${soil}%) despite rain expected in ${rainWithinHours}h — run a short cycle now, the rain will finish the job.`;
    } else {
      decision = 'postpone';
      reason   = `Rain expected within ${rainWithinHours}h (${rainProbability}% chance, ~${rainMm}mm) — postpone irrigation to save water.`;
    }
  } else if (soil !== null && soil < 30) {
    decision = 'irrigate';
    reason   = `Average soil moisture is low (${soil}%) and no rain is expected — irrigation recommended now.`;
  } else {
    decision = 'skip';
    reason   = soil !== null
      ? `Soil moisture is adequate (${soil}%) and no rain expected soon — no irrigation needed right now.`
      : `No rain expected in the next hours — irrigation not urgently needed.`;
  }

  return {
    decision,
    reason,
    adjustments,
    rain: { expected: rainExpected, withinHours: rainWithinHours, probability: rainProbability, mm: rainMm },
    soilMoisture: soil,
    forecast: {
      maxTemp:     Math.round(maxTemp),
      avgHumidity: Math.round(avgHum),
      description: current.condition?.text || 'Unknown',
    },
  };
}

async function getWeatherReport(latitude, longitude, avgSoilMoisture) {
  const key = `${Number(latitude).toFixed(2)},${Number(longitude).toFixed(2)}`;
  const cached = cache.get(key);
  let data;

  if (cached && Date.now() - cached.fetchedAt < WEATHER_CACHE_TTL) {
    data = cached.data;
  } else {
    data = await fetchWeather(latitude, longitude);
    cache.set(key, { data, fetchedAt: Date.now() });
  }

  const current  = data.current  || {};
  const forecast = data.forecast?.forecastday?.[0] || {};
  const hours    = forecast.hour || [];
  const now      = Date.now();

  const hourly = hours
    .filter(h => new Date(h.time).getTime() >= now - 60 * 60 * 1000)
    .slice(0, 12)
    .map(h => ({
      time:            h.time,
      temperature:     h.temp_c,
      humidity:        h.humidity,
      rainProbability: h.chance_of_rain,
      rainMm:          h.precip_mm,
    }));

  const advice = buildAdvice(data, avgSoilMoisture);

  return {
    location: { latitude: Number(latitude), longitude: Number(longitude) },
    current: {
      temperature:   current.temp_c,
      humidity:      current.humidity,
      precipitation: current.precip_mm,
      description:   current.condition?.text || 'Unknown',
    },
    hourly,
    advice,
  };
}

module.exports = { getWeatherReport };
