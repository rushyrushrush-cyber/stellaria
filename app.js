'use strict';
/* ============================================================
   Stellaria — live astrology engine
   Positions computed with astronomy-engine (VSOP87 / NOVAS
   lineage — the models behind NASA JPL & USNO ephemerides).
   Interpretation: classical Western tropical astrology.
   ============================================================ */

const A = Astronomy;
const VS = '\u{FE0E}'; // force text (non-emoji) presentation of glyphs

/* ---------------- birth data ---------------- */
const BIRTH_UTC = new Date(Date.UTC(1990, 11, 2, 22, 0, 0)); // 3 Dec 1990 09:00 AEDT
const BIRTH_LABEL = '3 Dec 1990 · 9:00 AM · Melbourne, Australia';
const GEO = { lat: -37.8136, lon: 144.9631 };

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

/* ---------------- natal chart (computed once) ---------------- */
const natal = (() => {
  const pos = positions(BIRTH_UTC);
  const retro = {};
  for (const p of PLANETS.slice(2)) retro[p] = motion(p, BIRTH_UTC) < 0;
  const { asc, mc } = anglesFor(BIRTH_UTC, GEO.lat, GEO.lon);
  return { pos, retro, asc, mc, ascSign: signIdx(asc) };
})();
const wholeSignHouse = (lon) => ((signIdx(lon) - natal.ascSign + 12) % 12) + 1;

/* ============================================================
   Interpretation content — classical tropical tradition
   ============================================================ */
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
    'Today asks for your Sagittarius optimism and your Capricorn-rising patience in equal measure.',
    'Stay light on your feet: the sky is dealing both kinds of cards today.',
    'Trust your Gemini Moon — talk it through, then decide.',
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
  let s1;
  if (moonSign.name === 'Gemini') {
    s1 = `The Moon is in Gemini today — your own Moon sign — so the day’s emotional weather speaks your native language: ${MOON_FLAVOR.Gemini}.`;
  } else if (moonSign.name === 'Sagittarius') {
    s1 = `The Moon rides through Sagittarius today, your Sun’s home turf — ${MOON_FLAVOR.Sagittarius}, and it suits you.`;
  } else if (moonSign.name === 'Capricorn') {
    s1 = `The Moon moves through Capricorn, your rising sign — ${MOON_FLAVOR.Capricorn}, which fits the face you show the world.`;
  } else {
    const rel = moonSign.el === 'fire' || moonSign.el === 'air' ? 'easy fuel for your fire-and-air chart' : 'a slower, deeper frequency than your fire-and-air chart usually runs on';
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
  const rows = PLANETS.map((p) => {
    const lon = natal.pos[p];
    const meta = NATAL_TEXT[p];
    const match = meta && signOf(lon).name === meta.sign;
    return `
      <div class="placement-row">
        <span class="pl-glyph">${g(p)}</span>
        <span class="pl-name">${p}</span>
        <span class="pl-pos">${fmtPos(lon)}</span>
        ${natal.retro[p] ? '<span class="pl-retro">℞</span>' : ''}
      </div>
      <div class="pl-text">${match ? meta.text : `${p} in ${signOf(lon).name} — a ${signOf(lon).el} placement in your chart.`}</div>`;
  }).join('');
  const angleRows = ['Asc', 'MC'].map((k) => {
    const lon = k === 'Asc' ? natal.asc : natal.mc;
    return `
      <div class="placement-row">
        <span class="pl-glyph" style="font-size:11px">${k.toUpperCase()}</span>
        <span class="pl-name">${k === 'Asc' ? 'Ascendant' : 'Midheaven'}</span>
        <span class="pl-pos">${fmtPos(lon)}</span>
      </div>
      <div class="pl-text">${ANGLE_TEXT[k].text}</div>`;
  }).join('');
  return `
    <div class="card">
      <h2 class="card-title">Your natal sky</h2>
      <div class="wheelwrap">${wheelSVG()}</div>
      <p class="section-note">${BIRTH_LABEL} · whole-sign houses · tropical zodiac</p>
    </div>
    <div class="card">
      <h2 class="card-title">The big three</h2>
      <p><b style="color:var(--gold)">${g('Sun')} Sagittarius Sun</b> — who you are becoming. <b style="color:var(--gold)">${g('Moon')} Gemini Moon</b> — what you need. <b style="color:var(--gold)">↑ Capricorn Rising</b> — how you arrive. An optimist’s engine, a storyteller’s heart, and a CEO’s poker face.</p>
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

function init() {
  const now = new Date();
  $('#headerDate').textContent = now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  $('#bigThree').innerHTML = `
    <span class="chip">${g('Sun')} <b>Sagittarius</b></span>
    <span class="chip">${g('Moon')} <b>Gemini</b></span>
    <span class="chip">↑ <b>Capricorn</b> rising</span>`;
  document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => show(b.dataset.tab)));
  $('#aboutBtn').addEventListener('click', () => { $('#aboutModal').hidden = false; });
  $('#aboutClose').addEventListener('click', () => { $('#aboutModal').hidden = true; });
  $('#aboutModal').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.hidden = true; });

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
