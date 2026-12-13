// The body layers of the classic Ramka, bottom to top (SPEC-080, "Layers"). A body layer beats
// everything inside Home Assistant's dashboard; among the layers the z-index decides. The other
// cards keep their own literals; lib/layers.test.mjs pins them to this table.
//
//   zoneTitle          the ambient top zone's quiet title (corner-taps-card.js), under every other layer
//   music, musicTabs   the HiFiSync music view and its tabs (lib/hifisync-music.js)
//   weatherBanner      the weather banner (weather-banner-card.js)
//   noticesTop         the notice pill and the notice banner (notices-card.js, data-ramka-notices="top")
//   noticesCentre      the notice centre (notices-card.js, data-ramka-notices="centre")
//   timer              the timer pill, its sound button and its alarm (timer-status-card.js)
//   shield, corners    the tap shield and the pause corner (corner-taps-card.js)
//   noticesAlarm       the notice full screen (notices-card.js, data-ramka-notices="alarm")

export const LAYERS = Object.freeze({
  zoneTitle: 7,
  music: 9800,
  musicTabs: 9801,
  weatherBanner: 9850,
  noticesTop: 9860,
  noticesCentre: 9870,
  timer: 9900,
  shield: 9998,
  corners: 9999,
  noticesAlarm: 10010,
});
