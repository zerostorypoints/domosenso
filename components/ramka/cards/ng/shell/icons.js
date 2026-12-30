// The shell's line icons (the v13 prototype's set), drawn in currentColor. `icon(name)` gives the
// <svg>; an attention item's Material Design name (mdi:…) maps onto the nearest of these.
const PATHS = {
  timer: '<circle cx="12" cy="14" r="8"/><path d="M9 2h6m-3 0v4m0 8V9m6-1 2-2"/>',
  home: '<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-5h4v5"/>',
  controls: '<path d="M5 4v6M5 14v6M12 4v3M12 11v9M19 4v9M19 17v3"/><circle cx="5" cy="12" r="2"/><circle cx="12" cy="9" r="2"/><circle cx="19" cy="15" r="2"/>',
  climate: '<path d="M14 14.8V5a2 2 0 1 0-4 0v9.8a4 4 0 1 0 4 0Z"/><path d="M12 17.5v-6"/>',
  air: '<path d="M3 8h11a3 3 0 1 0-3-3"/><path d="M3 12h16a3 3 0 1 1-3 3"/><path d="M3 16h7"/>',
  music: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
  speaker: '<rect x="6" y="3" width="12" height="18" rx="2.5"/><circle cx="12" cy="14" r="3.4"/><circle cx="12" cy="7" r="1.2"/>',
  photos: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m21 16-5-5-8 8"/>',
  plants: '<path d="M5 19c0-8 5-14 15-14 0 10-6 15-14 15"/><path d="M5 19 13 11"/>',
  status: '<rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  more: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
  ambient: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z"/>',
  alert: '<path d="M12 8v5"/><path d="M12 16.5v.01"/><path d="M10.3 3.9 2.6 17.5A2 2 0 0 0 4.3 20.5h15.4a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/>',
  wind: '<path d="M3 8h10a3 3 0 1 0-3-3M3 12h15a3 3 0 1 1-3 3M3 16h6"/>',
  battery: '<rect x="3" y="7" width="16" height="10" rx="2"/><path d="M21 11v2"/><path d="M11 9.5v3M11 14.5v.01"/>',
  expand: '<path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/>',
  whole: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  turn: '<path d="M20 12a8 8 0 1 1-2.6-5.9"/><path d="M20 3v4.5h-4.5"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  bell: '<path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15Z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  fog: '<path d="M7 13a4 4 0 0 1 .5-7.97A5 5 0 0 1 17 7a3 3 0 0 1 .5 6"/><path d="M4 17h16M7 20.5h10"/>',
  weather: '<path d="M9 3.5v1.6M3.9 5.9 5 7M2 11h1.6M14.1 5.9 13 7M5.9 13.2A3.8 3.8 0 1 1 12.4 9.6"/><path d="M9.5 20a3.6 3.6 0 0 1 .4-7.18A4.4 4.4 0 0 1 18.2 14a3 3 0 0 1 .3 6Z"/>',
  cloud: '<path d="M7 18a4 4 0 0 1 .5-7.97A5 5 0 0 1 17 11a3 3 0 0 1 .5 6.97Z"/>',
  rain: '<path d="M7 14a4 4 0 0 1 .5-7.97A5 5 0 0 1 17 7a3 3 0 0 1 .5 6.97"/><path d="M8 17l-1 3M12 17l-1 3M16 17l-1 3"/>',
  snow: '<path d="M7 14a4 4 0 0 1 .5-7.97A5 5 0 0 1 17 7a3 3 0 0 1 .5 6.97"/><path d="M8 18v.01M12 17v.01M16 18v.01M10 21v.01M14 21v.01"/>',
  energy: '<path d="M13 2 4 14h7l-1 8 9-12h-7Z"/>',
  washer: '<rect x="4" y="3" width="16" height="18" rx="2.5"/><circle cx="12" cy="13.5" r="4.5"/><path d="M8.4 14.5c1.2-1 2.4-1 3.6 0s2.4 1 3.6 0M7.5 6h2"/>',
  kitchen: '<path d="M7 3v5a2.5 2.5 0 0 1-5 0V3M4.5 3v18M17 13V3c-2.6 1-4 3.6-4 7v3h4Zm0 0v8" transform="translate(2 0)"/>',
  appliances: '<rect x="4" y="3" width="16" height="18" rx="2.5"/><circle cx="12" cy="13.5" r="4.5"/><path d="M7.5 6h2M14.5 6h2"/>',
  tv: '<rect x="3" y="4.5" width="18" height="12" rx="1.5"/><path d="M8.5 20h7M12 16.5V20"/>',
  air_conditioner: '<rect x="3" y="4" width="18" height="8" rx="2"/><path d="M6.5 9h11M8 15.5c0 1.5-1.5 1.5-1.5 3.5M12 15.5v4M16 15.5c0 1.5 1.5 1.5 1.5 3.5"/>',
  energy_details: '<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>',
  bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7Z"/>',
  cooker: '<path d="M6 4h12M7 4l1 9h8l1-9M17 6h2.5v5H16.5M5 13h14v7H5zM8 16.5h5"/><circle cx="16" cy="16.5" r="1"/>',
  oven: '<rect x="4" y="3" width="16" height="18" rx="2.5"/><path d="M4 8h16M7.5 5.5h1M15 5.5h1.5M8 11h8v6H8z"/>',
  hob: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="8.5" cy="9" r="2"/><circle cx="15.5" cy="9" r="2.6"/><circle cx="8.5" cy="15" r="2.6"/><circle cx="15.5" cy="15" r="2"/>',
  kettle: '<path d="M7 7h8l1 10H6zM9 7V5h4v2M7 8.5 4 7M16 9h1.5a2 2 0 0 1 2 2v2a2 2 0 0 1-2 2H16M5 20h12"/>',
  printer_3d: '<path d="M4 3h16v18H4zM4 7h16M9 7v3h6V7M12 10v2M9 18c-1-2-1-3 0-5h6c1 2 1 3 0 5M7 18h10"/>',
  coffee_machine: '<path d="M5 3h14v5H5zM5 8v13h14v-2.5H9V8M12.5 8v2.5h3V8M11.5 13h5v2a2.5 2.5 0 0 1-5 0z"/>',
  fridge: '<rect x="6" y="3" width="12" height="18" rx="2"/><path d="M6 14h12M15 7.5v3M15 16.5v1.5"/>',
  floor_heating: '<path d="M8 3c0 1.8-1.5 1.8-1.5 3.6M12.7 3c0 1.8-1.5 1.8-1.5 3.6M17.4 3c0 1.8-1.5 1.8-1.5 3.6"/><path d="M4 10h14a2 2 0 0 1 0 4H6a2 2 0 0 0 0 4h14"/>',
  water_heater: '<rect x="6.5" y="2.5" width="11" height="16" rx="4"/><path d="M9.8 18.5v3M14.2 18.5v3M12 6.8c1.5 1.8 2.3 2.9 2.3 4.1a2.3 2.3 0 0 1-4.6 0c0-1.2.8-2.3 2.3-4.1z"/>',
  battery_store: '<rect x="5" y="5" width="14" height="16" rx="2.5"/><path d="M9.5 5V3h5v2M12.8 8.5 9.8 13.5h4.4l-3 4.5"/>',
  device: '<rect x="5" y="4" width="14" height="16" rx="2.5"/><path d="M9 8h6"/><circle cx="12" cy="14" r="2.5"/>',
  // The controls' icons (v13 #p-controls).
  bulb: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3Z"/>',
  blinds: '<path d="M4 4h16M5 4v9h14V4M5 7h14M5 10h14M12 13v4"/><circle cx="12" cy="18.5" r="1.5"/>',
  play: '<path d="M8 5v14l11-7Z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M8 5v14M16 5v14" stroke-width="3"/>',
  prev: '<path d="M18 6v12l-9-6Z" fill="currentColor" stroke="none"/><path d="M6 6v12" stroke-width="2.2"/>',
  next: '<path d="M6 6v12l9-6Z" fill="currentColor" stroke="none"/><path d="M18 6v12" stroke-width="2.2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  power: '<path d="M12 3v8"/><path d="M6.3 6.8a8 8 0 1 0 11.4 0"/>',
  down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  stop: '<rect x="7" y="7" width="10" height="10" rx="2"/>',
};

export const icon = (name, cls = "i") =>
  `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${PATHS[name] ?? PATHS.alert}</svg>`;

const MDI = {
  "mdi:molecule-co2": "air", "mdi:air-filter": "air", "mdi:weather-windy": "wind", "mdi:weather-windy-variant": "wind",
  "mdi:battery-alert": "battery", "mdi:battery-alert-variant-outline": "battery", "mdi:thermometer": "climate",
  "mdi:leaf": "plants", "mdi:sprout": "plants", "mdi:calendar": "calendar", "mdi:music": "music",
  // The notices' and attention items' own (a plant to water) and the weather warnings' types
  // (cards/lib/weather-warnings.js TYPE_ICONS) that have a drawn neighbour.
  "mdi:watering-can": "plants", "mdi:flower": "plants", "mdi:weather-pouring": "rain", "mdi:weather-lightning": "bolt",
  "mdi:weather-fog": "fog", "mdi:snowflake-alert": "snow", "mdi:snowflake-thermometer": "snow", "mdi:thermometer-high": "climate",
};
export const mdiIcon = (mdi) => icon(MDI[mdi] ?? "alert");

const WEATHER = {
  "sunny": "sun", "clear-night": "ambient", "fog": "fog", "cloudy": "cloud", "partlycloudy": "cloud",
  "rainy": "rain", "pouring": "rain", "snowy": "snow", "snowy-rainy": "snow", "hail": "snow",
  "lightning": "bolt", "lightning-rainy": "bolt", "windy": "wind", "windy-variant": "wind",
};
export const weatherIcon = (condition) => icon(WEATHER[condition] ?? "cloud");
