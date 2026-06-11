// Validate natal chart computation against the user's reference chart app.
// Birth: 3 Dec 1990, 09:00 AEDT (UTC+11) -> 1990-12-02T22:00:00Z, Melbourne (-37.8136, 144.9631)
const A = require('./astronomy.browser.min.js');

const birth = new Date(Date.UTC(1990, 11, 2, 22, 0, 0));
const LAT = -37.8136, LON = 144.9631;

const SIGNS = ['Aries','Taurus','Gemini','Cancer','Leo','Virgo','Libra','Scorpio','Sagittarius','Capricorn','Aquarius','Pisces'];
function fmt(lon) {
  lon = ((lon % 360) + 360) % 360;
  const sign = SIGNS[Math.floor(lon / 30)];
  const d = lon % 30;
  const deg = Math.floor(d);
  const min = Math.round((d - deg) * 60);
  return `${String(deg).padStart(2,'0')}°${String(min).padStart(2,'0')}' ${sign}`;
}

function geoLon(body, date) {
  if (body === 'Moon') return A.EclipticGeoMoon(date).lon;
  const vec = A.GeoVector(A.Body[body], date, true);
  return A.Ecliptic(vec).elon;
}

const bodies = ['Sun','Moon','Mercury','Venus','Mars','Jupiter','Saturn','Uranus','Neptune','Pluto'];
for (const b of bodies) {
  console.log(b.padEnd(8), fmt(geoLon(b, birth)));
}

// Ascendant & MC
const gast = A.SiderealTime(birth); // hours
const ramc = ((gast * 15 + LON) % 360 + 360) % 360; // local sidereal time in degrees
const eps = 23.4393 * Math.PI / 180;
const ramcR = ramc * Math.PI / 180;
const phi = LAT * Math.PI / 180;

let mc = Math.atan2(Math.sin(ramcR), Math.cos(ramcR) * Math.cos(eps)) * 180 / Math.PI;
mc = ((mc % 360) + 360) % 360;

let asc = Math.atan2(-Math.cos(ramcR), Math.sin(ramcR) * Math.cos(eps) + Math.tan(phi) * Math.sin(eps)) * 180 / Math.PI;
asc = ((asc % 360) + 360) % 360;

console.log('RAMC    ', ramc.toFixed(2));
console.log('MC      ', fmt(mc));
console.log('Asc     ', fmt(asc));

// Retrograde check at birth (for the R markers in the wheel)
for (const b of bodies.slice(2)) {
  const before = geoLon(b, new Date(birth.getTime() - 86400000));
  const after = geoLon(b, new Date(birth.getTime() + 86400000));
  let diff = after - before;
  while (diff > 180) diff -= 360;
  while (diff < -180) diff += 360;
  if (diff < 0) console.log('RETRO   ', b);
}
