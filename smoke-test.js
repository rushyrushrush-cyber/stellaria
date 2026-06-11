// Replicates the heavy computation paths from app.js in node, with timing,
// to rule out hangs before browser testing.
const A = require('./astronomy.browser.min.js');
const t0 = Date.now();
const lap = (label) => console.log(label.padEnd(22), (Date.now() - t0) + 'ms');

const PLANETS = ['Sun','Moon','Mercury','Venus','Mars','Jupiter','Saturn','Uranus','Neptune','Pluto'];
const norm = (x) => ((x % 360) + 360) % 360;
const signIdx = (lon) => Math.floor(norm(lon) / 30);
function geoLon(body, date) {
  if (body === 'Moon') return A.EclipticGeoMoon(date).lon;
  return A.Ecliptic(A.GeoVector(A.Body[body], date, true)).elon;
}
function motion(body, date) {
  const a = geoLon(body, new Date(date.getTime() - 43200000));
  const b = geoLon(body, new Date(date.getTime() + 43200000));
  let d = b - a; while (d > 180) d -= 360; while (d < -180) d += 360;
  return d;
}

const now = new Date();
const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
const noon = new Date(midnight.getTime() + 12 * 3600000);

const pos = {};
for (const p of PLANETS) pos[p] = geoLon(p, noon);
lap('positions');
for (const p of PLANETS.slice(2)) motion(p, noon);
lap('motions');

const mq = A.SearchMoonQuarter(midnight);
console.log('  next quarter:', mq.quarter, mq.time.date.toISOString());
lap('SearchMoonQuarter');
let q = mq;
for (let i = 0; i < 3; i++) q = A.NextMoonQuarter(q);
lap('NextMoonQuarter x3');

console.log('  MoonPhase:', A.MoonPhase(noon).toFixed(1), 'frac:', A.Illumination(A.Body.Moon, noon).phase_fraction.toFixed(2));
lap('phase+illum');

function nextStation(p, horizonDays, stepDays) {
  const start = motion(p, noon) < 0;
  const t00 = noon.getTime();
  for (let t = t00 + stepDays * 86400000; t < t00 + horizonDays * 86400000; t += stepDays * 86400000) {
    if ((motion(p, new Date(t)) < 0) !== start) {
      let lo = t - stepDays * 86400000, hi = t;
      while (hi - lo > 43200000) {
        const mid = (lo + hi) / 2;
        if ((motion(p, new Date(mid)) < 0) !== start) hi = mid; else lo = mid;
      }
      return new Date(hi);
    }
  }
  return null;
}
const SCAN = { Mercury: [150, 2], Venus: [620, 3], Mars: [800, 3], Jupiter: [420, 3], Saturn: [420, 3], Uranus: [420, 3], Neptune: [420, 3], Pluto: [420, 3] };
for (const p of Object.keys(SCAN)) {
  const st = nextStation(p, SCAN[p][0], SCAN[p][1]);
  console.log('  station', p, st ? st.toISOString().slice(0, 10) : 'none');
}
lap('stations');

const solar = A.SearchGlobalSolarEclipse(noon);
const lunar = A.SearchLunarEclipse(noon);
console.log('  solar:', solar.kind, solar.peak.date.toISOString().slice(0, 10));
console.log('  lunar:', lunar.kind, lunar.peak.date.toISOString().slice(0, 10));
lap('eclipses');
console.log('DONE');
