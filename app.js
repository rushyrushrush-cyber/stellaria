'use strict';
/* ============================================================
   Stellaria — live astrology engine
   Positions computed with astronomy-engine (VSOP87 / NOVAS
   lineage — the models behind NASA JPL & USNO ephemerides).
   Interpretation: classical Western tropical astrology.
   ============================================================ */

const A = Astronomy;
const VS = '\u{FE0E}'; // force text (non-emoji) presentation of glyphs

/* ============================================================
   Profiles — each person's birth data drives their own chart.
   Stored locally (never published); the active profile feeds the
   whole app, so switching profiles re-skins every tab.
   ============================================================ */

/* --- timezone math: convert a local wall-clock birth time to UTC,
   correctly accounting for historical daylight-saving via the
   browser's built-in IANA timezone database (Intl). --- */
function tzOffsetMinutes(ms, tz) {
  // Minutes east of UTC that `tz` observed at the instant `ms`.
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hour12: false,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  const p = {};
  for (const part of dtf.formatToParts(new Date(ms))) p[part.type] = part.value;
  const hour = p.hour === '24' ? 0 : Number(p.hour); // some engines emit '24' at midnight
  const asUTC = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), hour, Number(p.minute), Number(p.second));
  return Math.round((asUTC - ms) / 60000);
}
function zonedToUTC(y, mo, d, h, mi, tz) {
  // The UTC instant whose local time in `tz` is the given wall clock.
  const naive = Date.UTC(y, mo, d, h, mi);
  let guess = naive - tzOffsetMinutes(naive, tz) * 60000;
  guess = naive - tzOffsetMinutes(guess, tz) * 60000; // 2nd pass settles DST edges
  return new Date(guess);
}

/* The original embedded chart — seeds the first profile so the app
   opens exactly as before for the owner. `mo` is 0-based (Date style). */
const DEFAULT_PROFILE = {
  id: 'default',
  name: 'Jack',
  birth: { y: 1990, mo: 11, d: 3, h: 9, mi: 0, timeKnown: true },
  place: { label: 'Melbourne, Australia', lat: -37.8136, lon: 144.9631, tz: 'Australia/Melbourne' },
};

/* --- profile storage (localStorage) --- */
const STORE_KEY = 'stellaria.profiles';
let _store = null; // { profiles: [...], activeId }
function loadStore() {
  if (_store) return _store;
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) _store = JSON.parse(raw);
  } catch (e) { /* ignore corrupt/blocked storage */ }
  if (!_store || !Array.isArray(_store.profiles) || !_store.profiles.length) {
    _store = { profiles: [DEFAULT_PROFILE], activeId: DEFAULT_PROFILE.id };
    saveStore();
  }
  return _store;
}
function saveStore() { try { localStorage.setItem(STORE_KEY, JSON.stringify(_store)); } catch (e) {} }
function getProfiles() { return loadStore().profiles; }
function getActiveProfile() {
  const s = loadStore();
  return s.profiles.find((p) => p.id === s.activeId) || s.profiles[0];
}
function addProfile(p) { const s = loadStore(); s.profiles.push(p); s.activeId = p.id; saveStore(); }
function deleteProfile(id) {
  const s = loadStore();
  if (s.profiles.length <= 1) return false; // keep at least one
  s.profiles = s.profiles.filter((p) => p.id !== id);
  if (s.activeId === id) s.activeId = s.profiles[0].id;
  saveStore();
  return true;
}
const newId = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/* --- city search via Open-Meteo geocoding (free, no key, CORS-ok).
   Network is only used while adding a profile; daily use is offline. --- */
async function geocodeCity(query) {
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=8&language=en&format=json`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('geocode failed');
  const data = await res.json();
  return (data.results || []).map((r) => ({
    label: [r.name, r.admin1, r.country].filter(Boolean).join(', '),
    lat: r.latitude, lon: r.longitude, tz: r.timezone,
  }));
}

/* ---------------- reference tables ---------------- */
const SIGNS = [
  { name: 'Aries',       glyph: '♈', el: 'fire',  mode: 'cardinal' },
  { name: 'Taurus',      glyph: '♉', el: 'earth', mode: 'fixed' },
  { name: 'Gemini',      glyph: '♊', el: 'air',   mode: 'mutable' },
  { name: 'Cancer',      glyph: '♋', el: 'water', mode: 'cardinal' },
  { name: 'Leo',         glyph: '♌', el: 'fire',  mode: 'fixed' },
  { name: 'Virgo',       glyph: '♍', el: 'earth', mode: 'mutable' },
  { name: 'Libra',       glyph: '♎', el: 'air',   mode: 'cardinal' },
  { name: 'Scorpio',     glyph: '♏', el: 'water', mode: 'fixed' },
  { name: 'Sagittarius', glyph: '♐', el: 'fire',  mode: 'mutable' },
  { name: 'Capricorn',   glyph: '♑', el: 'earth', mode: 'cardinal' },
  { name: 'Aquarius',    glyph: '♒', el: 'air',   mode: 'fixed' },
  { name: 'Pisces',      glyph: '♓', el: 'water', mode: 'mutable' },
];
const EL_COLOR = { fire: 'var(--fire)', earth: 'var(--earth)', air: 'var(--air)', water: 'var(--water)' };

const PLANETS = ['Sun','Moon','Mercury','Venus','Mars','Jupiter','Saturn','Uranus','Neptune','Pluto'];
const GLYPH = {
  Sun:'☉', Moon:'☽', Mercury:'☿', Venus:'♀', Mars:'♂', Jupiter:'♃',
  Saturn:'♄', Uranus:'♅', Neptune:'♆', Pluto:'♇', Asc:'Asc', MC:'MC',
};
const g = (p) => (GLYPH[p].length > 2 ? GLYPH[p] : GLYPH[p] + VS);

const ASPECT_DEFS = [
  { type: 'conjunction', angle: 0,   orb: 6,   sym: '☌', quality: 'fusion'  },
  { type: 'sextile',     angle: 60,  orb: 3.5, sym: '⚹', quality: 'flow'    },
  { type: 'square',      angle: 90,  orb: 5,   sym: '□', quality: 'tension' },
  { type: 'trine',       angle: 120, orb: 5,   sym: '△', quality: 'flow'    },
  { type: 'opposition',  angle: 180, orb: 6,   sym: '☍', quality: 'balance' },
];

/* ---------------- math helpers ---------------- */
const norm = (x) => ((x % 360) + 360) % 360;
const sep = (a, b) => { const d = Math.abs(norm(a) - norm(b)); return d > 180 ? 360 - d : d; };
const signIdx = (lon) => Math.floor(norm(lon) / 30);
const signOf = (lon) => SIGNS[signIdx(lon)];

function fmtPos(lon) {
  const d = norm(lon) % 30;
  const deg = Math.floor(d);
  const min = Math.round((d - deg) * 60);
  return `${deg}°${String(min).padStart(2, '0')}′ ${signOf(lon).name}`;
}
const ORDINAL = ['1st','2nd','3rd','4th','5th','6th','7th','8th','9th','10th','11th','12th'];

function geoLon(body, date) {
  if (body === 'Moon') return A.EclipticGeoMoon(date).lon;
  return A.Ecliptic(A.GeoVector(A.Body[body], date, true)).elon;
}
function motion(body, date) {
  const a = geoLon(body, new Date(date.getTime() - 43200000));
  const b = geoLon(body, new Date(date.getTime() + 43200000));
  let d = b - a;
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  return d; // degrees per day; negative = retrograde
}
function positions(date) {
  const out = {};
  for (const p of PLANETS) out[p] = geoLon(p, date);
  return out;
}
function anglesFor(date, lat, lonE) {
  const ramc = norm(A.SiderealTime(date) * 15 + lonE);
  const eps = 23.4393 * Math.PI / 180, rr = ramc * Math.PI / 180, phi = lat * Math.PI / 180;
  const mc = norm(Math.atan2(Math.sin(rr), Math.cos(rr) * Math.cos(eps)) * 180 / Math.PI);
  let asc = norm(Math.atan2(-Math.cos(rr), Math.sin(rr) * Math.cos(eps) + Math.tan(phi) * Math.sin(eps)) * 180 / Math.PI);
  if (norm(asc - mc) >= 180) asc = norm(asc + 180); // Asc must rise in the east
  return { asc, mc };
}

/* mulberry32 seeded PRNG, seeded from local date string */
function dayRng(dateStr, salt) {
  let h = 1779033703 ^ (dateStr + salt).length;
  for (let i = 0; i < (dateStr + salt).length; i++) {
    h = Math.imul(h ^ (dateStr + salt).charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return function () {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}
const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];

/* ---------------- natal chart (per active profile) ---------------- */
function profileBirthUTC(p) {
  const b = p.birth;
  // Unknown birth time -> noon, which keeps planet signs reliable while
  // the Ascendant/houses are flagged approximate in the UI.
  return zonedToUTC(b.y, b.mo, b.d, b.timeKnown ? b.h : 12, b.timeKnown ? b.mi : 0, p.place.tz);
}
function computeNatal(p) {
  const birthUTC = profileBirthUTC(p);
  const pos = positions(birthUTC);
  const retro = {};
  for (const pl of PLANETS.slice(2)) retro[pl] = motion(pl, birthUTC) < 0;
  const { asc, mc } = anglesFor(birthUTC, p.place.lat, p.place.lon);
  return { pos, retro, asc, mc, ascSign: signIdx(asc), birthUTC };
}

let activeProfile = getActiveProfile();
let natal = computeNatal(activeProfile);
const wholeSignHouse = (lon) => ((signIdx(lon) - natal.ascSign + 12) % 12) + 1;

/* A readable birth-data label for the active profile (replaces the old
   BIRTH_LABEL constant). */
function fmtClock(h, mi) {
  const ap = h < 12 ? 'AM' : 'PM';
  return `${((h + 11) % 12) + 1}:${String(mi).padStart(2, '0')} ${ap}`;
}
function fmtBirthLabel(p) {
  const b = p.birth;
  const dstr = new Date(b.y, b.mo, b.d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  const tstr = b.timeKnown ? ` · ${fmtClock(b.h, b.mi)}` : ' · time unknown';
  return `${dstr}${tstr} · ${p.place.label}`;
}

/* ============================================================
   Interpretation content — classical tropical tradition
   ============================================================ */

/* Generic per-sign voice, used to build the big-three read for ANY
   profile (Sun = core, Moon = inner needs, rise = how they arrive,
   path = Midheaven/career flavour). */
const SIGN_TRAIT = {
  Aries:       { sun: 'a pioneering, restless core — built to start things and lead from the front', moon: 'feelings come fast and hot; you need action and directness to feel safe', rise: 'bold, direct and a little impatient — people feel you arrive', path: 'work where initiative, courage and going first are the whole point' },
  Taurus:      { sun: 'a steady, sensual core that values security, comfort and what lasts', moon: 'you settle through routine, touch and good food; sudden change unsettles you', rise: 'calm, grounded and unhurried — you put a room at ease', path: 'a path built on patience and craft, where steady hands win in the end' },
  Gemini:      { sun: 'a curious, quicksilver core — built to talk, learn and connect the dots', moon: 'you process feelings out loud; variety is self-care and boredom the enemy', rise: 'bright, chatty and quick — you arrive mid-sentence and curious', path: 'a path of words, ideas and many hats, where versatility is the craft' },
  Cancer:      { sun: 'a tender, protective core that leads with feeling and memory', moon: 'you need belonging and a safe nest; you read the room before it speaks', rise: 'soft, watchful and caring — you meet people with your guard half-up', path: 'work that nurtures or protects, where care itself is the professional edge' },
  Leo:         { sun: 'a warm, generous core that shines brightest when it creates and is seen', moon: 'you need warmth, recognition and play; pride guards a soft heart', rise: 'radiant and dramatic — you walk in like the lights just came up', path: 'a path on a stage of some kind, where heart and presence lead' },
  Virgo:       { sun: 'a precise, helpful core that quietly improves whatever it touches', moon: 'you steady yourself through order, usefulness and small reliable routines', rise: 'neat, modest and observant — you read the details first', path: 'work of skill, service and craft, where getting it right is the reward' },
  Libra:       { sun: 'a fair-minded, relational core drawn to beauty, balance and the other', moon: 'you need harmony and partnership; discord throws off your whole weather', rise: 'gracious, poised and charming — you meet people halfway by instinct', path: 'a path of partnership, fairness and aesthetics, where balance is the craft' },
  Scorpio:     { sun: 'an intense, all-or-nothing core that regenerates through deep truth', moon: 'you feel in extremes and in private; trust is earned, never simply given', rise: 'magnetic and guarded — people sense your depth before they see it', path: 'work involving depth, power or transformation, where nothing stays on the surface' },
  Sagittarius: { sun: 'an honest, freedom-loving core — built to explore, learn and tell the truth', moon: 'you need room to roam and a horizon; optimism is your reset button', rise: 'open, restless and frank — you arrive ready for the next adventure', path: 'a path of travel, teaching or meaning, where the big picture is the craft' },
  Capricorn:   { sun: 'a disciplined, ambitious core that builds slowly and permanently', moon: 'you steady yourself through competence, structure and earned respect', rise: 'composed and capable — people read you as steadier (and older) than you feel', path: 'a path of authority and mastery, where the long game is the whole game' },
  Aquarius:    { sun: 'an inventive, independent core loyal to ideas and the greater good', moon: 'you need space and a tribe; you feel safest a step back from the crowd', rise: 'cool, original and a little offbeat — you arrive on your own frequency', path: 'work that innovates or serves a community, where originality is the craft' },
  Pisces:      { sun: 'a dreamy, compassionate core that softens the line between self and other', moon: 'you feel everything and absorb the room; solitude is how you refill', rise: 'gentle, fluid and otherworldly — people are never quite sure where you end', path: 'creative or caring work, where imagination and empathy are the craft' },
};
/* Fire & air harmonise; earth & water harmonise. */
const elementHarmony = (a, b) => ((a === 'fire' || a === 'air') === (b === 'fire' || b === 'air'));

const NATAL_TEXT = {
  Sun:     { sign: 'Sagittarius', text: 'Your core runs on honesty, freedom and the long view — built to explore, learn, and tell the truth with humour.' },
  Moon:    { sign: 'Gemini',      text: 'You process feelings out loud — talking, reading, joking. Variety is genuine self-care; boredom is the only real enemy.' },
  Mercury: { sign: 'Capricorn',   text: 'A pragmatic, dry-witted mind. You say less than you know, and people learn to take your word seriously.' },
  Venus:   { sign: 'Sagittarius', text: 'In love and taste you need honesty, laughter and room to roam. Affection grows on adventures, not schedules.' },
  Mars:    { sign: 'Gemini',      text: 'Your drive is mental first — you win with words, agility and timing. Born under Mars retrograde, your best moves are strategic, not impulsive.' },
  Jupiter: { sign: 'Leo',         text: 'Luck finds you through generosity and big-heartedness. Retrograde at birth: growth begins as an inside job, then turns public.' },
  Saturn:  { sign: 'Capricorn',   text: 'Saturn in its home sign — discipline is a native language. You build slowly and permanently; authority arrives with age.' },
  Uranus:  { sign: 'Capricorn',   text: 'Part of the generation rewiring institutions — you innovate inside structures rather than burning them down.' },
  Neptune: { sign: 'Capricorn',   text: 'Your generation dreams in practical materials — idealism about work, systems and what “real” success means.' },
  Pluto:   { sign: 'Scorpio',     text: 'Pluto at full strength in its own sign — a generation of deep feelers. You regenerate through radical honesty.' },
};
const ANGLE_TEXT = {
  Asc: { sign: 'Capricorn', text: 'You meet the world composed and capable — people read you as steadier (and older) than you feel. Dry humour is the tell.' },
  MC:  { sign: 'Libra',     text: 'Your public path favours partnership, fairness and aesthetics — careers where balance and people skills are the craft.' },
};

const TRANSIT_THEME = {
  Sun: 'the spotlight of vitality and attention',
  Moon: 'a fast-moving wave of mood and instinct',
  Mercury: 'a current of ideas, messages and small decisions',
  Venus: 'an invitation toward pleasure, beauty and connection',
  Mars: 'a surge of drive, courage and friction',
  Jupiter: 'a tide of growth, luck and bigger meaning',
  Saturn: 'a season of structure, tests and slow rewards',
  Uranus: 'a jolt of change, freedom and surprise',
  Neptune: 'a mist of imagination, longing and dissolving edges',
  Pluto: 'a deep current of power, truth and transformation',
};
const NATAL_DOMAIN = {
  Sun: 'your core self and sense of purpose',
  Moon: 'your inner world and emotional needs',
  Mercury: 'your mind and voice',
  Venus: 'your heart, taste and relationships',
  Mars: 'your drive and desire',
  Jupiter: 'your faith, growth and luck',
  Saturn: 'your discipline and long game',
  Uranus: 'your independent streak',
  Neptune: 'your dreams and intuition',
  Pluto: 'your depths and resilience',
  Asc: 'your identity and the way you meet the world',
  MC: 'your career and public life',
};
const ASPECT_BODY = {
  conjunction: (t, n) => `${cap(t)} pours straight into ${n}. Something wants to begin here — notice what starts, however small.`,
  sextile:     (t, n) => `${cap(t)} opens an easy door for ${n}. One deliberate step today turns this into real luck.`,
  square:      (t, n) => `${cap(t)} pushes against ${n}. The friction is fuel — let it show you what needs adjusting instead of forcing the old way.`,
  trine:       (t, n) => `${cap(t)} flows effortlessly toward ${n}. Things click in this part of life today — use the ease while it lasts.`,
  opposition:  (t, n) => `${cap(t)} pulls at ${n} from across the sky. Balance is the lesson: meet whatever stands opposite you halfway.`,
};
function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

const HOUSE_DOMAIN = [
  'self, body and new beginnings', 'money, talent and self-worth', 'words, siblings and daily orbit',
  'home, roots and belonging', 'play, romance and creation', 'work, habits and health',
  'partnership and one-to-one bonds', 'intimacy, debts and shared depths', 'travel, study and belief',
  'career, calling and reputation', 'friends, allies and the future', 'rest, dreams and the unseen',
];

const MOON_FLAVOR = {
  Aries: 'the mood is quick, bold and a little impatient', Taurus: 'the mood is slow, sensual and steady',
  Gemini: 'the mood is curious, talkative and quicksilver', Cancer: 'the mood is tender, protective and tidal',
  Leo: 'the mood is warm, dramatic and generous', Virgo: 'the mood is precise, helpful and a touch critical',
  Libra: 'the mood is social, fair-minded and aesthetic', Scorpio: 'the mood is intense, private and all-or-nothing',
  Sagittarius: 'the mood is restless, hopeful and hungry for horizon', Capricorn: 'the mood is sober, ambitious and dry-humoured',
  Aquarius: 'the mood is detached, inventive and communal', Pisces: 'the mood is porous, dreamy and compassionate',
};

const CLOSING = {
  smooth: [
    'Say yes a little faster than usual — today rewards momentum.',
    'Ease like this is rare currency. Spend some of it on something you have been postponing.',
    'A good day to begin: the sky is greasing the wheels, not testing them.',
    'Let the day be simple. Simple is on offer.',
  ],
  tense: [
    'Move deliberately. Today’s friction is information, not punishment.',
    'Do not pick the fight — but do read what the irritation is pointing at.',
    'Slow is smooth, smooth is fast. Especially today.',
    'Pressure days build the muscle the easy days get to enjoy.',
  ],
  mixed: [
    'A both/and kind of day — take the openings, sidestep the snags, and keep your humour close.',
    'Hold optimism and patience in equal measure today; the sky is asking for both.',
    'Stay light on your feet: the sky is dealing both kinds of cards today.',
    'Talk it through, then decide — today rewards a clear head over a fast one.',
  ],
};

const AFFIRMATIONS = [
  'I aim my arrow at the horizon, and I trust where it lands.',
  'My honesty is a gift, and I deliver it with warmth.',
  'I am allowed to be both the explorer and the architect.',
  'Curiosity is my compass; patience is my map.',
  'I build slowly, and what I build stays built.',
  'My restlessness is a signal, not a flaw — it points toward growth.',
  'I speak my truth, and the right people lean in.',
  'Freedom and commitment can live in the same house. Mine.',
  'I let today be interesting rather than perfect.',
  'The long view is my superpower; I zoom out before I react.',
  'I trade worry for wonder, one breath at a time.',
  'My laughter is medicine — for me first, then everyone else.',
  'I am old enough to know better and young enough to do it anyway.',
  'What I seek is also seeking me — I keep walking toward it.',
  'I let small joys count. They are the compound interest of a good life.',
  'My mind is quick; today I let it be kind as well.',
  'I do not chase. I attract, by being exactly what I am.',
  'Every horizon I reach reveals another — and that is the point.',
  'I finish one thing today, completely, and let it be enough.',
  'The stars incline; I decide.',
  'I am the steady hand and the wild idea in one body.',
  'Today I choose the adventure that is actually in front of me.',
  'I let people see the warmth behind my composure.',
  'I water what I want to grow, and only that.',
];

const TAROT = [
  { n: '0', name: 'The Fool', glyph: '🜍', kw: 'leap · innocence · trust', msg: 'Step off the comfortable ledge — the path appears under the foot that moves first.' },
  { n: 'I', name: 'The Magician', glyph: '∞', kw: 'will · focus · craft', msg: 'You already hold every tool this situation needs. Pick one up and use it today.' },
  { n: 'II', name: 'The High Priestess', glyph: '☽', kw: 'intuition · stillness', msg: 'The answer is not in more information. Sit quietly and you will find you already know.' },
  { n: 'III', name: 'The Empress', glyph: '♀', kw: 'abundance · nurture', msg: 'Tend something today — a body, a garden, an idea. Growth follows attention.' },
  { n: 'IV', name: 'The Emperor', glyph: '♈', kw: 'order · authority', msg: 'Structure is not the enemy of freedom; it is its skeleton. Set one firm boundary.' },
  { n: 'V', name: 'The Hierophant', glyph: '♉', kw: 'tradition · teaching', msg: 'Learn from someone who has walked the road — or be that person for someone else.' },
  { n: 'VI', name: 'The Lovers', glyph: '♊', kw: 'choice · union', msg: 'A real choice is in front of you. Choose with your values, not your fears.' },
  { n: 'VII', name: 'The Chariot', glyph: '♋', kw: 'victory · willpower', msg: 'Hold the reins of two opposing forces and drive forward anyway. Momentum is yours.' },
  { n: 'VIII', name: 'Strength', glyph: '♌', kw: 'courage · gentleness', msg: 'The lion is tamed with a soft hand, not a whip. Lead with quiet confidence today.' },
  { n: 'IX', name: 'The Hermit', glyph: '♍', kw: 'solitude · wisdom', msg: 'Step back from the noise. One hour alone will give you what ten meetings cannot.' },
  { n: 'X', name: 'Wheel of Fortune', glyph: '♃', kw: 'cycles · turning point', msg: 'The wheel is turning in your favour. Stay alert — luck favours the one who notices.' },
  { n: 'XI', name: 'Justice', glyph: '♎', kw: 'truth · balance', msg: 'Weigh it honestly, including your own part. The fair decision is also the freeing one.' },
  { n: 'XII', name: 'The Hanged Man', glyph: '♆', kw: 'surrender · new angle', msg: 'Stop pushing. Hang upside-down for a moment and the problem rearranges itself.' },
  { n: 'XIII', name: 'Death', glyph: '♏', kw: 'endings · renewal', msg: 'Let the finished thing be finished. Every ending is compost for what is coming.' },
  { n: 'XIV', name: 'Temperance', glyph: '♐', kw: 'alchemy · patience', msg: 'Blend the opposites — work and rest, heart and head. The middle path is the magic.' },
  { n: 'XV', name: 'The Devil', glyph: '♑', kw: 'attachment · shadow', msg: 'Notice the chain you could simply lift off. Naming the habit is half the escape.' },
  { n: 'XVI', name: 'The Tower', glyph: '♂', kw: 'revelation · release', msg: 'If something shaky falls today, let it. You were never meant to live in it.' },
  { n: 'XVII', name: 'The Star', glyph: '♒', kw: 'hope · guidance', msg: 'After the storm, the clear sky. Pour your energy generously — it will be replenished.' },
  { n: 'XVIII', name: 'The Moon', glyph: '☾', kw: 'dreams · the unknown', msg: 'Not everything is what it seems today. Move slowly and trust your animal instincts.' },
  { n: 'XIX', name: 'The Sun', glyph: '☉', kw: 'joy · clarity', msg: 'Full daylight on your path. Be unguardedly glad about something, out loud.' },
  { n: 'XX', name: 'Judgement', glyph: '♇', kw: 'awakening · calling', msg: 'Something is calling you to rise to a bigger version of the plan. Answer it.' },
  { n: 'XXI', name: 'The World', glyph: '♄', kw: 'completion · wholeness', msg: 'A cycle closes. Take the lap of honour before you start the next loop.' },
];

const LUCKY_COLORS = [
  { name: 'Royal Purple', hex: '#7b5cd6' }, { name: 'Deep Teal', hex: '#1f8a8a' },
  { name: 'Burnished Gold', hex: '#d4a93f' }, { name: 'Midnight Blue', hex: '#27408b' },
  { name: 'Ember Red', hex: '#c0392b' }, { name: 'Forest Green', hex: '#2d6a4f' },
  { name: 'Silver Mist', hex: '#aab4c4' }, { name: 'Rose Quartz', hex: '#e3a6b3' },
  { name: 'Saffron', hex: '#e98b2a' }, { name: 'Lapis', hex: '#3457d5' },
  { name: 'Moss', hex: '#7a915c' }, { name: 'Plum Wine', hex: '#8e4a6e' },
];

const INTENTIONS = [
  'Tonight, write down one thing today taught you that you didn’t expect.',
  'Before sleep, name three things that went right — however small.',
  'Choose one conversation you’ve been avoiding and imagine its best version.',
  'Notice where your energy leaked today. Plug one leak tomorrow.',
  'Send one message of genuine appreciation before the day ends.',
  'Spend ten minutes outside after dark. Look up. That sky is doing all of this.',
  'Forgive yourself one small thing tonight. Carry less into tomorrow.',
  'Write tomorrow’s single most important task on paper. Just one.',
];

/* ============================================================
   Daily computation (cached per local date)
   ============================================================ */
const PHASE_NAMES = ['New Moon','Waxing Crescent','First Quarter','Waxing Gibbous','Full Moon','Waning Gibbous','Last Quarter','Waning Crescent'];
function phaseName(angle) { return PHASE_NAMES[Math.floor(norm(angle + 22.5) / 45)]; }

let _day = null;
function dayData() {
  const now = new Date();
  const key = now.toLocaleDateString('en-CA'); // YYYY-MM-DD local
  if (_day && _day.key === key) return _day;

  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const noon = new Date(midnight.getTime() + 12 * 3600000);
  const nextMidnight = new Date(midnight.getTime() + 24 * 3600000);

  const pos = positions(noon);
  const retroNow = {};
  for (const p of PLANETS.slice(2)) retroNow[p] = motion(p, noon) < 0;

  /* --- aspects: transiting planets -> natal planets + angles --- */
  const natalPoints = Object.assign({}, natal.pos, { Asc: natal.asc, MC: natal.mc });
  const aspects = [];
  for (const tP of PLANETS) {
    for (const nP of Object.keys(natalPoints)) {
      const s = sep(pos[tP], natalPoints[nP]);
      for (const def of ASPECT_DEFS) {
        const orbMax = tP === 'Moon' ? Math.min(def.orb, 3) : def.orb;
        const orb = Math.abs(s - def.angle);
        if (orb <= orbMax) {
          const sTom = sep(geoLon(tP, new Date(noon.getTime() + 86400000)), natalPoints[nP]);
          aspects.push({
            tP, nP, def, orb,
            applying: Math.abs(sTom - def.angle) < orb,
            fast: tP === 'Moon',
          });
        }
      }
    }
  }
  aspects.sort((a, b) => (a.fast - b.fast) || (a.orb - b.orb));

  /* --- today's sky events --- */
  const events = [];
  const mq = A.SearchMoonQuarter(midnight);
  if (mq && mq.time.date < nextMidnight) {
    const qn = ['New Moon','First Quarter','Full Moon','Last Quarter'][mq.quarter];
    const mlon = geoLon('Moon', mq.time.date);
    events.push({
      glyph: '☽' + VS, title: `${qn} in ${signOf(mlon).name}`,
      sub: mq.quarter === 0 ? 'A seeding moment — set one clear intention; what begins now grows with the light.'
         : mq.quarter === 2 ? 'Full illumination — feelings peak, truths surface, and what was hidden asks to be seen.'
         : mq.quarter === 1 ? 'A action checkpoint — push through the first resistance to your new-moon intention.'
         : 'A release point — prune what the cycle has shown you is finished.',
      when: mq.time.date,
    });
  }
  for (const p of PLANETS) {
    const s0 = signIdx(geoLon(p, midnight)), s1 = signIdx(geoLon(p, nextMidnight));
    if (s0 !== s1) {
      const toSign = SIGNS[s1];
      events.push({
        glyph: g(p), title: `${p} enters ${toSign.name} today`,
        sub: `${cap(TRANSIT_THEME[p])} changes key — it now plays in ${toSign.el} mode for ${p === 'Moon' ? 'a couple of days' : 'a while'}. For you, that lights up your ${ORDINAL[wholeSignHouse(s1 * 30 + 15) - 1]} house of ${HOUSE_DOMAIN[wholeSignHouse(s1 * 30 + 15) - 1]}.`,
      });
    }
  }
  for (const p of PLANETS.slice(2)) {
    const m0 = motion(p, midnight) < 0, m1 = motion(p, nextMidnight) < 0;
    if (m0 !== m1) {
      events.push({
        glyph: g(p), title: `${p} stations ${m1 ? 'retrograde' : 'direct'} today`,
        sub: m1 ? `${cap(TRANSIT_THEME[p])} turns inward for review. Re-words starting with “re-” are favoured: revise, reconnect, repair.`
                : `${cap(TRANSIT_THEME[p])} resumes forward motion — stalled matters in its domain begin to move again.`,
      });
    }
  }
  const slow = PLANETS.filter((p) => p !== 'Moon');
  for (let i = 0; i < slow.length; i++) {
    for (let j = i + 1; j < slow.length; j++) {
      const s = sep(pos[slow[i]], pos[slow[j]]);
      for (const def of ASPECT_DEFS) {
        if (Math.abs(s - def.angle) <= 1.0) {
          events.push({
            glyph: def.sym + VS,
            title: `${slow[i]} ${def.type} ${slow[j]} (${Math.abs(s - def.angle) < 0.4 ? 'exact' : 'tight'} today)`,
            sub: `${cap(TRANSIT_THEME[slow[i]])} meets ${TRANSIT_THEME[slow[j]]} — a defining note in everyone’s sky today, ${def.quality === 'tension' ? 'best handled with patience' : def.quality === 'flow' ? 'and it flows in your favour' : 'asking for conscious balance'}.`,
          });
        }
      }
    }
  }

  /* --- meters --- */
  const score = (set) => {
    let v = 0;
    for (const a of aspects) {
      if (!set.has(a.tP) && !set.has(a.nP)) continue;
      const w = a.fast ? 0.5 : 1;
      if (a.def.quality === 'flow') v += 1.1 * w;
      else if (a.def.quality === 'fusion') v += 0.5 * w;
      else v -= 0.9 * w;
    }
    return v;
  };
  const rng = dayRng(key, 'meters');
  const toStars = (v) => Math.max(1, Math.min(5, Math.round(3 + v * 0.8 + (rng() - 0.5) * 0.8)));
  const meters = {
    Love: toStars(score(new Set(['Venus', 'Moon']))),
    Career: toStars(score(new Set(['Saturn', 'Sun', 'MC', 'Jupiter']))),
    Energy: toStars(score(new Set(['Mars', 'Sun']))),
  };

  /* --- moon info --- */
  const phaseAngle = A.MoonPhase(noon);
  const moon = {
    phaseAngle,
    name: phaseName(phaseAngle),
    frac: A.Illumination(A.Body.Moon, noon).phase_fraction,
    sign: signOf(pos.Moon).name,
  };

  /* --- summary paragraph --- */
  const balance = aspects.reduce((v, a) => v + (a.def.quality === 'flow' ? 1 : a.def.quality === 'fusion' ? 0 : -1) * (a.fast ? 0.5 : 1), 0);
  const moonSign = signOf(pos.Moon);
  const natalSun = signOf(natal.pos.Sun), natalMoon = signOf(natal.pos.Moon).name, natalAsc = SIGNS[natal.ascSign].name;
  let s1;
  if (moonSign.name === natalMoon) {
    s1 = `The Moon is in ${moonSign.name} today — your own Moon sign — so the day’s emotional weather speaks your native language: ${MOON_FLAVOR[moonSign.name]}.`;
  } else if (moonSign.name === natalSun.name) {
    s1 = `The Moon rides through ${moonSign.name} today, your Sun’s home turf — ${MOON_FLAVOR[moonSign.name]}, and it suits you.`;
  } else if (moonSign.name === natalAsc) {
    s1 = `The Moon moves through ${moonSign.name}, your rising sign — ${MOON_FLAVOR[moonSign.name]}, which fits the face you show the world.`;
  } else {
    const rel = elementHarmony(moonSign.el, natalSun.el)
      ? `easy fuel for your ${natalSun.el} Sun`
      : `a different frequency than your ${natalSun.el} Sun usually runs on`;
    s1 = `The Moon drifts through ${moonSign.name} today — ${MOON_FLAVOR[moonSign.name]} — ${rel}.`;
  }
  const top = aspects.find((a) => !a.fast) || aspects[0];
  let s2 = '';
  if (top) {
    s2 = ` The headline transit: ${top.tP} ${top.def.type} your natal ${top.nP === 'Asc' ? 'Ascendant' : top.nP === 'MC' ? 'Midheaven' : top.nP} — ${ASPECT_BODY[top.def.type](TRANSIT_THEME[top.tP] || 'today’s energy', NATAL_DOMAIN[top.nP]).split('. ')[0].toLowerCase()}.`;
  }
  let s3 = '';
  if (events.length) s3 = ` Also marked on the cosmic calendar: ${events[0].title.toLowerCase()}.`;
  const closing = pick(dayRng(key, 'close'), balance > 1.5 ? CLOSING.smooth : balance < -1.5 ? CLOSING.tense : CLOSING.mixed);
  const summary = `${s1}${s2}${s3} ${closing}`;

  _day = { key, noon, midnight, pos, retroNow, aspects, events, meters, moon, summary };
  return _day;
}

/* ---------------- slower sky data (lazy) ---------------- */
let _sky = null;
function skyData() {
  const d = dayData();
  if (_sky && _sky.key === d.key) return _sky;
  const noon = d.noon;

  const quarters = [];
  let mq = A.SearchMoonQuarter(noon);
  for (let i = 0; i < 4 && mq; i++) {
    quarters.push({ q: mq.quarter, date: mq.time.date, sign: signOf(geoLon('Moon', mq.time.date)).name });
    mq = A.NextMoonQuarter(mq);
  }

  function nextStation(p, horizonDays, stepDays) {
    const start = motion(p, noon) < 0;
    let t0 = noon.getTime();
    for (let t = t0 + stepDays * 86400000; t < t0 + horizonDays * 86400000; t += stepDays * 86400000) {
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
  const STATION_SCAN = { Mercury: [150, 2], Venus: [620, 3], Mars: [800, 3], Jupiter: [420, 3], Saturn: [420, 3], Uranus: [420, 3], Neptune: [420, 3], Pluto: [420, 3] };
  const retro = PLANETS.slice(2).map((p) => ({
    p, retro: d.retroNow[p], until: nextStation(p, STATION_SCAN[p][0], STATION_SCAN[p][1]),
  }));

  function nextIngress(p, horizonDays, stepDays) {
    const s0 = signIdx(geoLon(p, noon));
    let t0 = noon.getTime();
    for (let t = t0 + stepDays * 86400000; t < t0 + horizonDays * 86400000; t += stepDays * 86400000) {
      if (signIdx(geoLon(p, new Date(t))) !== s0) {
        let lo = t - stepDays * 86400000, hi = t;
        while (hi - lo > 21600000) {
          const mid = (lo + hi) / 2;
          if (signIdx(geoLon(p, new Date(mid))) !== s0) hi = mid; else lo = mid;
        }
        return { date: new Date(hi), to: SIGNS[signIdx(geoLon(p, new Date(hi + 3600000)))].name };
      }
    }
    return null;
  }
  const INGRESS_SCAN = { Sun: [40, 1], Mercury: [120, 1], Venus: [200, 1], Mars: [400, 2], Jupiter: [500, 3], Saturn: [900, 4] };
  const ingresses = Object.keys(INGRESS_SCAN)
    .map((p) => ({ p, ing: nextIngress(p, INGRESS_SCAN[p][0], INGRESS_SCAN[p][1]) }))
    .filter((x) => x.ing);

  let solar = null, lunar = null;
  try { solar = A.SearchGlobalSolarEclipse(noon); } catch (e) {}
  try { lunar = A.SearchLunarEclipse(noon); } catch (e) {}

  _sky = { key: d.key, quarters, retro, ingresses, solar, lunar };
  return _sky;
}

/* ============================================================
   Rendering
   ============================================================ */
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmtDate = (dt) => dt.toLocaleDateString(undefined, dt.getFullYear() === new Date().getFullYear()
  ? { day: 'numeric', month: 'short' }
  : { day: 'numeric', month: 'short', year: 'numeric' });
const fmtDateY = (dt) => dt.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

function moonSVG(phaseAngle, size) {
  const r = 44, c = 50;
  const p = norm(phaseAngle);
  const rx = Math.abs(Math.cos(p * Math.PI / 180)) * r;
  let lit = '';
  if (p < 1 || p > 359) lit = '';
  else if (Math.abs(p - 180) < 1) lit = `<circle cx="${c}" cy="${c}" r="${r}" fill="#e8d9a8"/>`;
  else {
    const waxing = p < 180;
    const outerSweep = waxing ? 1 : 0;
    const bulgeRight = (waxing && p < 90) || (!waxing && p < 270);
    const innerSweep = bulgeRight ? 0 : 1;
    lit = `<path d="M ${c} ${c - r} A ${r} ${r} 0 0 ${outerSweep} ${c} ${c + r} A ${rx.toFixed(2)} ${r} 0 0 ${innerSweep} ${c} ${c - r} Z" fill="#e8d9a8"/>`;
  }
  return `<svg viewBox="0 0 100 100" width="${size}" height="${size}" aria-hidden="true">
    <circle cx="${c}" cy="${c}" r="${r}" fill="#1a1f3d" stroke="rgba(232,201,122,0.35)" stroke-width="1.5"/>
    ${lit}
    <circle cx="38" cy="40" r="4" fill="rgba(7,10,23,0.12)"/>
    <circle cx="58" cy="62" r="6" fill="rgba(7,10,23,0.10)"/>
    <circle cx="62" cy="34" r="3" fill="rgba(7,10,23,0.12)"/>
  </svg>`;
}

function wheelSVG() {
  const W = 360, c = W / 2;
  const rOuter = 174, rZodIn = 146, rTick = 140, rHouseNum = 132, rPlanet = 112, rAspect = 96;
  const pt = (lonDeg, R) => {
    const th = (lonDeg - natal.asc) * Math.PI / 180;
    return [c - R * Math.cos(th), c + R * Math.sin(th)];
  };
  let s = `<svg viewBox="0 0 ${W} ${W}" xmlns="http://www.w3.org/2000/svg">`;
  s += `<circle cx="${c}" cy="${c}" r="${rOuter}" fill="rgba(255,255,255,0.02)" stroke="rgba(232,201,122,0.35)" stroke-width="1"/>`;
  s += `<circle cx="${c}" cy="${c}" r="${rZodIn}" fill="none" stroke="rgba(232,201,122,0.25)" stroke-width="1"/>`;
  s += `<circle cx="${c}" cy="${c}" r="${rAspect}" fill="rgba(7,10,23,0.35)" stroke="rgba(255,255,255,0.08)" stroke-width="1"/>`;

  // sign boundaries + glyphs + whole-sign house numbers
  for (let i = 0; i < 12; i++) {
    const [x1, y1] = pt(i * 30, rZodIn), [x2, y2] = pt(i * 30, rOuter);
    s += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="rgba(255,255,255,0.14)" stroke-width="1"/>`;
    const [gx, gy] = pt(i * 30 + 15, (rOuter + rZodIn) / 2);
    s += `<text x="${gx}" y="${gy}" font-size="15" fill="${EL_COLOR[SIGNS[i].el]}" text-anchor="middle" dominant-baseline="central">${SIGNS[i].glyph}${VS}</text>`;
    const houseNo = ((i - natal.ascSign + 12) % 12) + 1;
    const [hx, hy] = pt(i * 30 + 15, rHouseNum);
    s += `<text x="${hx}" y="${hy}" font-size="9" fill="rgba(169,164,192,0.6)" text-anchor="middle" dominant-baseline="central">${houseNo}</text>`;
    for (let dgr = 5; dgr < 30; dgr += 5) {
      const [tx1, ty1] = pt(i * 30 + dgr, rZodIn), [tx2, ty2] = pt(i * 30 + dgr, rZodIn + (dgr % 10 === 0 ? 6 : 3.5));
      s += `<line x1="${tx1}" y1="${ty1}" x2="${tx2}" y2="${ty2}" stroke="rgba(255,255,255,0.13)" stroke-width="0.7"/>`;
    }
  }

  // Asc/Desc & MC/IC axes
  const axes = [
    { lon: natal.asc, label: 'ASC' }, { lon: norm(natal.asc + 180), label: 'DSC' },
    { lon: natal.mc, label: 'MC' }, { lon: norm(natal.mc + 180), label: 'IC' },
  ];
  for (const ax of axes) {
    const [x1, y1] = pt(ax.lon, rAspect), [x2, y2] = pt(ax.lon, rZodIn);
    s += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="rgba(232,201,122,0.55)" stroke-width="1.3"/>`;
    const [lx, ly] = pt(ax.lon, rZodIn - 10);
    s += `<text x="${lx}" y="${ly}" font-size="8.5" fill="var(--gold)" text-anchor="middle" dominant-baseline="central" letter-spacing="1">${ax.label}</text>`;
  }

  // natal aspect lines
  const ps = PLANETS.map((p) => ({ p, lon: natal.pos[p] }));
  for (let i = 0; i < ps.length; i++) {
    for (let j = i + 1; j < ps.length; j++) {
      const d = sep(ps[i].lon, ps[j].lon);
      for (const def of ASPECT_DEFS) {
        if (def.type === 'conjunction') continue;
        if (Math.abs(d - def.angle) <= (def.type === 'sextile' ? 3 : 5)) {
          const [x1, y1] = pt(ps[i].lon, rAspect), [x2, y2] = pt(ps[j].lon, rAspect);
          const col = def.quality === 'flow' ? 'rgba(125,211,200,0.5)' : def.quality === 'tension' ? 'rgba(232,138,160,0.5)' : 'rgba(184,166,232,0.5)';
          s += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${col}" stroke-width="0.9"/>`;
        }
      }
    }
  }

  // planets (with collision spreading for the glyph ring)
  const sorted = ps.slice().sort((a, b) => norm(a.lon - natal.asc) - norm(b.lon - natal.asc));
  const adj = sorted.map((x) => ({ ...x, draw: norm(x.lon - natal.asc) }));
  for (let pass = 0; pass < 4; pass++) {
    for (let i = 1; i < adj.length; i++) {
      if (adj[i].draw - adj[i - 1].draw < 9) adj[i].draw = adj[i - 1].draw + 9;
    }
    if (adj.length > 1 && 360 + adj[0].draw - adj[adj.length - 1].draw < 9) adj[0].draw += 4;
  }
  for (const a of adj) {
    const lonDraw = norm(a.draw + natal.asc);
    const [mx, my] = pt(a.lon, rAspect + 3), [tx, ty] = pt(lonDraw, rPlanet + 14);
    s += `<line x1="${mx}" y1="${my}" x2="${tx}" y2="${ty}" stroke="rgba(232,201,122,0.25)" stroke-width="0.7"/>`;
    s += `<circle cx="${mx}" cy="${my}" r="1.6" fill="var(--gold)"/>`;
    const [gx, gy] = pt(lonDraw, rPlanet + 22);
    s += `<text x="${gx}" y="${gy}" font-size="14" fill="#e9e6f2" text-anchor="middle" dominant-baseline="central">${g(a.p)}</text>`;
    const dInSign = Math.floor(norm(a.lon) % 30);
    const [dx2, dy2] = pt(lonDraw, rPlanet + 36);
    s += `<text x="${dx2}" y="${dy2}" font-size="7.5" fill="rgba(169,164,192,0.85)" text-anchor="middle" dominant-baseline="central">${dInSign}°${natal.retro[a.p] ? ' ℞' : ''}</text>`;
  }
  s += '</svg>';
  return s;
}

/* ---------------- tab renderers ---------------- */
function starsHTML(n) {
  let h = '';
  for (let i = 1; i <= 5; i++) h += `<span class="${i <= n ? '' : 'off'}">★</span>`;
  return h;
}

function renderToday() {
  const d = dayData();
  const ev = d.events;
  let evHtml;
  if (ev.length) {
    evHtml = ev.map((e) => `
      <div class="event-row">
        <div class="event-glyph">${e.glyph}</div>
        <div><div class="ev-title">${e.title}</div><div class="ev-sub">${e.sub}</div></div>
      </div>`).join('');
  } else {
    evHtml = `<p class="muted">No exact events today — a rare quiet page in the cosmic calendar. The background weather still moves: see the Sky tab for what’s coming next.</p>`;
  }
  return `
    <div class="card hero">
      <div class="moonwrap">${moonSVG(d.moon.phaseAngle, 92)}</div>
      <p class="phase-name">${d.moon.name}</p>
      <p class="phase-sub">Moon in ${d.moon.sign} · ${(d.moon.frac * 100).toFixed(0)}% illuminated</p>
    </div>
    <div class="card">
      <h2 class="card-title">Your day, written in the sky</h2>
      <p class="lead">${d.summary}</p>
    </div>
    <div class="card">
      <div class="meters">
        ${Object.entries(d.meters).map(([k, v]) => `
          <div class="meter"><div class="label">${k}</div><div class="stars">${starsHTML(v)}</div></div>`).join('')}
      </div>
    </div>
    <div class="card">
      <h2 class="card-title">Why today matters</h2>
      ${evHtml}
    </div>
    ${renderTransitCards(d, 4)}
  `;
}

function renderTransitCards(d, limit) {
  const list = limit ? d.aspects.slice(0, limit) : d.aspects;
  if (!list.length) {
    return `<div class="card"><h2 class="card-title">Personal transits</h2><p class="muted">No transits within orb today — the sky is leaving your chart alone. Enjoy the breather.</p></div>`;
  }
  const cards = list.map((a) => {
    const nLabel = a.nP === 'Asc' ? 'Ascendant' : a.nP === 'MC' ? 'Midheaven' : a.nP;
    const house = wholeSignHouse(d.pos[a.tP]);
    return `
    <div class="card transit-card">
      <div class="transit-head">
        <span class="transit-glyphs">${g(a.tP)} ${a.def.sym}${VS} ${a.nP === 'Asc' || a.nP === 'MC' ? a.nP : g(a.nP)}</span>
        <div>
          <div class="transit-title">${a.tP} ${a.def.type} your natal ${nLabel}</div>
          <div class="orbline">orb ${a.orb.toFixed(1)}° · ${a.applying ? 'applying — strengthening' : 'separating — fading'}${a.fast ? ' · today only' : ''}</div>
        </div>
        <span class="badge ${a.def.quality}">${a.def.quality}</span>
      </div>
      <div class="transit-body">${ASPECT_BODY[a.def.type](TRANSIT_THEME[a.tP], NATAL_DOMAIN[a.nP])}</div>
      <div class="transit-house">${a.tP} is travelling through your ${ORDINAL[house - 1]} house — ${HOUSE_DOMAIN[house - 1]}.</div>
    </div>`;
  }).join('');
  const title = limit ? `<h2 class="card-title" style="margin:6px 4px 10px">Your strongest transits today</h2>` : '';
  return title + cards;
}

function renderSky() {
  const d = dayData();
  const sky = skyData();
  const QN = ['New Moon','First Quarter','Full Moon','Last Quarter'];
  return `
    <div class="card hero">
      <div class="moonwrap">${moonSVG(d.moon.phaseAngle, 92)}</div>
      <p class="phase-name">${d.moon.name}</p>
      <p class="phase-sub">Moon in ${d.moon.sign} — ${MOON_FLAVOR[d.moon.sign]}</p>
    </div>
    <div class="card">
      <h2 class="card-title">Lunar calendar</h2>
      ${sky.quarters.map((q) => `
        <div class="event-row">
          <div class="event-glyph">${moonSVG(q.q * 90, 26)}</div>
          <div><div class="ev-title">${QN[q.q]} in ${q.sign}</div></div>
          <div class="ev-date">${fmtDate(q.date)}</div>
        </div>`).join('')}
    </div>
    <div class="card">
      <h2 class="card-title">Retrograde tracker</h2>
      ${sky.retro.map((r) => `
        <div class="status-row">
          <span class="status-glyph">${g(r.p)}</span>
          <span class="status-name">${r.p}</span>
          <span class="pill ${r.retro ? 'retro' : 'direct'}">${r.retro ? 'Retrograde' : 'Direct'}</span>
          <span class="status-until">${r.until ? (r.retro ? 'direct ' : 'retro ') + fmtDate(r.until) : ''}</span>
        </div>`).join('')}
      <p class="muted" style="margin-top:10px">Retrograde = the planet appears to move backward from Earth. Tradition reads it as that planet’s themes turning inward for review.</p>
    </div>
    <div class="card">
      <h2 class="card-title">Upcoming ingresses</h2>
      ${sky.ingresses.map((x) => `
        <div class="status-row">
          <span class="status-glyph">${g(x.p)}</span>
          <span class="status-name">${x.p}</span>
          <span style="color:var(--ink-dim);font-size:13px">enters ${x.ing.to}</span>
          <span class="status-until">${fmtDate(x.ing.date)}</span>
        </div>`).join('')}
      <p class="muted" style="margin-top:10px">An ingress is a planet changing zodiac signs — the cosmic weather changing key.</p>
    </div>
    <div class="card">
      <h2 class="card-title">Next eclipses</h2>
      ${sky.solar ? `<div class="event-row"><div class="event-glyph">☉${VS}</div><div><div class="ev-title">${cap(String(sky.solar.kind))} solar eclipse</div><div class="ev-sub">New-moon eclipse — a turbo-charged beginning. Eclipse seasons mark chapters opening and closing.</div></div><div class="ev-date">${fmtDateY(sky.solar.peak.date)}</div></div>` : ''}
      ${sky.lunar ? `<div class="event-row"><div class="event-glyph">☽${VS}</div><div><div class="ev-title">${cap(String(sky.lunar.kind))} lunar eclipse</div><div class="ev-sub">Full-moon eclipse — culminations and reveals, felt strongest in the houses it touches.</div></div><div class="ev-date">${fmtDateY(sky.lunar.peak.date)}</div></div>` : ''}
    </div>
  `;
}

function renderChart() {
  const sunSign = signOf(natal.pos.Sun).name;
  const moonSign = signOf(natal.pos.Moon).name;
  const ascSign = SIGNS[natal.ascSign].name;
  const timeKnown = activeProfile.birth.timeKnown;

  const rows = PLANETS.map((p) => {
    const lon = natal.pos[p];
    const sign = signOf(lon).name;
    const meta = NATAL_TEXT[p];
    let text;
    if (meta && sign === meta.sign) text = meta.text;
    else if (p === 'Sun') text = `Sun in ${sign} — ${SIGN_TRAIT[sign].sun}.`;
    else if (p === 'Moon') text = `Moon in ${sign} — ${SIGN_TRAIT[sign].moon}.`;
    else text = `${p} in ${sign} — a ${signOf(lon).el} placement in this chart.`;
    return `
      <div class="placement-row">
        <span class="pl-glyph">${g(p)}</span>
        <span class="pl-name">${p}</span>
        <span class="pl-pos">${fmtPos(lon)}</span>
        ${natal.retro[p] ? '<span class="pl-retro">℞</span>' : ''}
      </div>
      <div class="pl-text">${text}</div>`;
  }).join('');

  // Ascendant & Midheaven depend on an exact birth time — omit them when unknown.
  const angleRows = !timeKnown ? '' : ['Asc', 'MC'].map((k) => {
    const lon = k === 'Asc' ? natal.asc : natal.mc;
    const sign = signOf(lon).name;
    const meta = ANGLE_TEXT[k];
    const text = meta && sign === meta.sign ? meta.text
      : k === 'Asc' ? `You meet the world ${SIGN_TRAIT[sign].rise}.`
      : `Your public path takes on ${SIGN_TRAIT[sign].path}.`;
    return `
      <div class="placement-row">
        <span class="pl-glyph" style="font-size:11px">${k.toUpperCase()}</span>
        <span class="pl-name">${k === 'Asc' ? 'Ascendant' : 'Midheaven'}</span>
        <span class="pl-pos">${fmtPos(lon)}</span>
      </div>
      <div class="pl-text">${text}</div>`;
  }).join('');

  const bigThreeLines = [
    `<p><b style="color:var(--gold)">${g('Sun')} ${sunSign} Sun</b> — ${SIGN_TRAIT[sunSign].sun}.</p>`,
    `<p><b style="color:var(--gold)">${g('Moon')} ${moonSign} Moon</b> — ${SIGN_TRAIT[moonSign].moon}.</p>`,
  ];
  if (timeKnown) bigThreeLines.push(`<p><b style="color:var(--gold)">↑ ${ascSign} Rising</b> — ${SIGN_TRAIT[ascSign].rise}.</p>`);
  const bigThree = bigThreeLines.join('');

  const timeNote = timeKnown ? '' : `
    <div class="card">
      <p class="muted">No birth time on file for this profile, so the chart is cast for <b>noon</b>. The planet signs are reliable, but the <b>rising sign, houses and Midheaven are approximate</b> — add a birth time to sharpen them.</p>
    </div>`;

  return `
    <div class="card">
      <h2 class="card-title">${esc(activeProfile.name)}’s natal sky</h2>
      <div class="wheelwrap">${wheelSVG()}</div>
      <p class="section-note">${esc(fmtBirthLabel(activeProfile))} · whole-sign houses · tropical zodiac</p>
    </div>
    ${timeNote}
    <div class="card">
      <h2 class="card-title">The big three</h2>
      ${bigThree}
    </div>
    <div class="card">
      <h2 class="card-title">Placements</h2>
      ${rows}${angleRows}
    </div>
  `;
}

function renderRituals() {
  const d = dayData();
  const key = d.key;
  const card = pick(dayRng(key, 'tarot'), TAROT);
  const aff = pick(dayRng(key, 'affirm'), AFFIRMATIONS);
  const color = pick(dayRng(key, 'color'), LUCKY_COLORS);
  const num = 1 + Math.floor(dayRng(key, 'num')() * 98);
  const hour = 6 + Math.floor(dayRng(key, 'hour')() * 16);
  const hourLabel = `${((hour - 1) % 12) + 1}–${(hour % 12) + 1} ${hour < 11 ? 'am' : hour >= 12 && hour < 23 ? 'pm' : 'pm'}`;
  const intention = pick(dayRng(key, 'intent'), INTENTIONS);
  return `
    <div class="card" style="text-align:center">
      <h2 class="card-title">Card of the day</h2>
      <div class="tarot">
        <div class="numeral">${card.n}</div>
        <div class="tarot-glyph">${card.glyph}${VS}</div>
        <div class="tarot-name">${card.name}</div>
        <div class="tarot-kw">${card.kw}</div>
      </div>
      <p style="font-size:14.5px;line-height:1.6">${card.msg}</p>
    </div>
    <div class="card">
      <h2 class="card-title">Affirmation</h2>
      <p class="affirmation">${aff}</p>
    </div>
    <div class="card">
      <div class="lucky-grid">
        <div class="lucky"><div class="label">Lucky color</div><div class="value"><span class="swatch" style="background:${color.hex}"></span>${color.name}</div></div>
        <div class="lucky"><div class="label">Lucky number</div><div class="value">${num}</div></div>
        <div class="lucky"><div class="label">Power hour</div><div class="value">${hourLabel}</div></div>
      </div>
    </div>
    <div class="card">
      <h2 class="card-title">Tonight’s reflection</h2>
      <p>${intention}</p>
    </div>
  `;
}

/* ---------------- app shell ---------------- */
const TABS = {
  today: { title: 'Today’s Sky', render: renderToday },
  sky: { title: 'Cosmic Calendar', render: renderSky },
  chart: { title: 'Your Chart', render: renderChart },
  rituals: { title: 'Daily Rituals', render: renderRituals },
};
let currentTab = 'today';

function show(tab) {
  currentTab = tab;
  $('#headerTitle').textContent = TABS[tab].title;
  const view = $('#view');
  view.innerHTML = TABS[tab].render();
  view.scrollTop = 0;
  window.scrollTo(0, 0);
  document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
}

/* ---------------- profiles: identity + switching ---------------- */
function setActiveProfile(id) {
  const s = loadStore();
  if (!s.profiles.some((p) => p.id === id)) return;
  s.activeId = id;
  saveStore();
  refreshActive();
}
function refreshActive() {
  activeProfile = getActiveProfile();
  natal = computeNatal(activeProfile);
  _day = null; _sky = null; // recompute the day & sky for the new chart
  renderIdentity();
  show(currentTab);
}
function renderIdentity() {
  const sun = signOf(natal.pos.Sun).name;
  const moon = signOf(natal.pos.Moon).name;
  const asc = SIGNS[natal.ascSign].name;
  const timeKnown = activeProfile.birth.timeKnown;
  $('#bigThree').innerHTML = `
    <span class="chip">${g('Sun')} <b>${sun}</b></span>
    <span class="chip">${g('Moon')} <b>${moon}</b></span>
    ${timeKnown ? `<span class="chip">↑ <b>${asc}</b> rising</span>` : ''}`;
  $('#profileName').textContent = activeProfile.name;
  $('#profileAvatar').textContent = initial(activeProfile.name);
  $('#aboutNatal').textContent = fmtBirthLabel(activeProfile);
  $('#aboutValidated').hidden = activeProfile.id !== 'default';
}

/* ---------------- profiles: modal UI ---------------- */
const initial = (name) => (String(name).trim()[0] || '?').toUpperCase();

function openProfiles() { renderProfileList(); $('#profilesModal').hidden = false; }
function closeProfiles() { $('#profilesModal').hidden = true; }
function renderProfileList() {
  const s = loadStore();
  const multi = s.profiles.length > 1;
  $('#profileList').innerHTML = s.profiles.map((p) => `
    <div class="profile-row ${p.id === s.activeId ? 'active' : ''}" data-id="${p.id}" role="button" tabindex="0">
      <span class="profile-avatar">${esc(initial(p.name))}</span>
      <span class="profile-meta"><b>${esc(p.name)}</b><small>${esc(fmtBirthLabel(p))}</small></span>
      ${p.id === s.activeId ? '<span class="profile-current">current</span>' : ''}
      ${multi ? `<button class="profile-del" data-del="${p.id}" aria-label="Delete ${esc(p.name)}">✕</button>` : ''}
    </div>`).join('');
}

let chosenPlace = null; // result picked from city search
function openCreate() { resetCreateForm(); $('#createModal').hidden = false; setTimeout(() => $('#pfName').focus(), 50); }
function closeCreate() { $('#createModal').hidden = true; }
function resetCreateForm() {
  chosenPlace = null;
  $('#createForm').reset();
  $('#pfResults').hidden = true; $('#pfResults').innerHTML = '';
  $('#pfChosen').hidden = true; $('#pfChosen').textContent = '';
  $('#pfManual').hidden = true;
  $('#pfError').hidden = true; $('#pfError').textContent = '';
  $('#pfTime').disabled = false;
}
function populateTimezones() {
  const sel = $('#pfTz');
  if (sel.options.length) return;
  let zones;
  try { zones = Intl.supportedValuesOf('timeZone'); } catch (e) { zones = null; }
  if (!zones) zones = ['UTC', 'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'Europe/London', 'Europe/Paris', 'Europe/Berlin', 'Asia/Kolkata', 'Asia/Shanghai', 'Asia/Tokyo', 'Australia/Sydney', 'Australia/Melbourne', 'Pacific/Auckland'];
  sel.innerHTML = zones.map((z) => `<option value="${esc(z)}">${esc(z)}</option>`).join('');
}

let _searchTimer = null;
function onPlaceInput() {
  chosenPlace = null;
  $('#pfChosen').hidden = true;
  const q = $('#pfPlace').value.trim();
  clearTimeout(_searchTimer);
  if (q.length < 2) { $('#pfResults').hidden = true; return; }
  _searchTimer = setTimeout(async () => {
    $('#pfResults').hidden = false;
    $('#pfResults').innerHTML = '<div class="result-item muted">Searching…</div>';
    try {
      const results = await geocodeCity(q);
      if (!results.length) { $('#pfResults').innerHTML = '<div class="result-item muted">No matches — try the manual option below.</div>'; return; }
      $('#pfResults')._results = results;
      $('#pfResults').innerHTML = results.map((r, i) => `<div class="result-item" data-i="${i}">${esc(r.label)}</div>`).join('');
    } catch (e) {
      $('#pfResults').innerHTML = '<div class="result-item muted">Search unavailable (offline?) — use the manual option below.</div>';
    }
  }, 350);
}
function pickPlace(r) {
  chosenPlace = r;
  $('#pfPlace').value = r.label;
  $('#pfResults').hidden = true;
  $('#pfChosen').hidden = false;
  $('#pfChosen').textContent = `✓ ${r.label}  ·  ${r.lat.toFixed(2)}, ${r.lon.toFixed(2)}  ·  ${r.tz}`;
}
function readPlaceFromForm() {
  if (!$('#pfManual').hidden) { // manual panel open -> use typed coordinates
    const lat = parseFloat($('#pfLat').value), lon = parseFloat($('#pfLon').value), tz = $('#pfTz').value;
    if (!isFinite(lat) || !isFinite(lon) || !tz) return null;
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
    return { label: $('#pfPlace').value.trim() || `${lat.toFixed(2)}, ${lon.toFixed(2)}`, lat, lon, tz };
  }
  return chosenPlace;
}
function saveProfile(e) {
  e.preventDefault();
  const err = (m) => { $('#pfError').textContent = m; $('#pfError').hidden = false; };
  const name = $('#pfName').value.trim();
  const dateVal = $('#pfDate').value;       // YYYY-MM-DD
  const noTime = $('#pfNoTime').checked;
  const timeVal = $('#pfTime').value;        // HH:MM
  if (!name) return err('Please enter a name.');
  if (!dateVal) return err('Please enter a birth date.');
  if (!noTime && !timeVal) return err('Enter a birth time, or tick “I don’t know my birth time”.');
  const place = readPlaceFromForm();
  if (!place) return err('Choose a birth place from the search, or fill in the manual coordinates.');

  const [y, mo, d] = dateVal.split('-').map(Number);
  let h = 12, mi = 0;
  if (!noTime) { const t = timeVal.split(':').map(Number); h = t[0]; mi = t[1]; }
  addProfile({ id: newId(), name, birth: { y, mo: mo - 1, d, h, mi, timeKnown: !noTime }, place });
  closeCreate();
  closeProfiles();
  refreshActive();
}

function wireProfileUI() {
  $('#profileBtn').addEventListener('click', openProfiles);
  $('#profilesClose').addEventListener('click', closeProfiles);
  $('#profilesModal').addEventListener('click', (e) => { if (e.target === e.currentTarget) closeProfiles(); });
  $('#newProfileBtn').addEventListener('click', () => { closeProfiles(); openCreate(); });
  $('#profileList').addEventListener('click', (e) => {
    const del = e.target.closest('.profile-del');
    if (del) {
      e.stopPropagation();
      const id = del.dataset.del;
      const p = getProfiles().find((x) => x.id === id);
      if (p && confirm(`Delete profile “${p.name}”? This can’t be undone.`)) {
        const wasActive = loadStore().activeId === id;
        deleteProfile(id);
        renderProfileList();
        if (wasActive) refreshActive();
      }
      return;
    }
    const row = e.target.closest('.profile-row');
    if (row) { setActiveProfile(row.dataset.id); closeProfiles(); }
  });
  $('#createForm').addEventListener('submit', saveProfile);
  $('#pfCancel').addEventListener('click', () => { closeCreate(); openProfiles(); });
  $('#createModal').addEventListener('click', (e) => { if (e.target === e.currentTarget) closeCreate(); });
  $('#pfPlace').addEventListener('input', onPlaceInput);
  $('#pfResults').addEventListener('click', (e) => {
    const item = e.target.closest('.result-item');
    if (!item || item.dataset.i === undefined) return;
    const r = ($('#pfResults')._results || [])[Number(item.dataset.i)];
    if (r) pickPlace(r);
  });
  $('#pfManualToggle').addEventListener('click', () => {
    const m = $('#pfManual');
    m.hidden = !m.hidden;
    if (!m.hidden) { populateTimezones(); $('#pfResults').hidden = true; }
  });
  $('#pfNoTime').addEventListener('change', (e) => {
    $('#pfTime').disabled = e.target.checked;
    if (e.target.checked) $('#pfTime').value = '';
  });
}

function init() {
  const now = new Date();
  $('#headerDate').textContent = now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => show(b.dataset.tab)));
  $('#aboutBtn').addEventListener('click', () => { $('#aboutModal').hidden = false; });
  $('#aboutClose').addEventListener('click', () => { $('#aboutModal').hidden = true; });
  $('#aboutModal').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.hidden = true; });
  wireProfileUI();
  renderIdentity();

  // starfield
  const cv = $('#starfield');
  const draw = () => {
    cv.width = innerWidth * devicePixelRatio;
    cv.height = innerHeight * devicePixelRatio;
    const ctx = cv.getContext('2d');
    const rng = dayRng('stars', 'field');
    for (let i = 0; i < 160; i++) {
      const x = rng() * cv.width, y = rng() * cv.height;
      const r = rng() * 1.3 * devicePixelRatio + 0.3;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, 7);
      ctx.fillStyle = `rgba(${220 + rng() * 35},${215 + rng() * 30},${235 + rng() * 20},${0.25 + rng() * 0.55})`;
      ctx.fill();
    }
  };
  draw();
  addEventListener('resize', draw);

  // refresh when the date rolls over or app refocuses
  setInterval(() => { const old = _day && _day.key; if (dayData().key !== old) show(currentTab); }, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { dayData(); show(currentTab); } });

  show('today');
}

init();
