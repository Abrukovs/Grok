// Daily conservative line. Runs in GitHub Actions. No secrets.
// Writes docs/daily/YYYY-MM-DD.md (Moscow date).
// Note, 2026-12-16: overnight NHL and NBA that finish by the next
// morning count as today's list. A total is included only when the
// teams' own scoring sits clearly to one side of the line and the
// price is at least 1.45. Weak against weak lowers that bar slightly.
// It never creates a total by itself.

const NOW = Date.now();
const HORIZON = 22 * 3600 * 1000;
const MIN_ODDS = 1.45;
const FS = { "User-Agent": "Mozilla/5.0", "x-fsign": "SW9D1eZo", Referer: "https://www.flashscore.com/" };

function field(rec, k) {
  const m = rec.match(new RegExp(k + "÷([^¬]*)"));
  return m ? m[1] : "";
}
function mskParts(ms) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Moscow",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(ms));
  const g = (t) => parts.find((p) => p.type === t).value;
  return { y: g("year"), m: g("month"), d: g("day"), hm: `${g("hour")}:${g("minute")}` };
}
function moscowDate(ms = NOW) {
  const p = mskParts(ms);
  return `${p.y}-${p.m}-${p.d}`;
}
function norm(s) {
  return String(s || "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\b(fc|sc|cf|ac|afc|sv|vfl|vfb|rc|cd|ud|fk|bk|sk|club|the)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
async function getJson(url, headers) {
  const res = await fetch(url, { headers: headers || { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
}
async function getText(url, headers) {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.text();
}

const ALIAS = [
  ["koln", "cologne"],
  ["cologne", "koln"],
  ["bayern munich", "bayern"],
  ["internazionale", "inter"],
  ["athletic club", "athletic bilbao"],
  ["ath bilbao", "athletic"],
  ["atletico madrid", "atletico"],
  ["real sociedad", "sociedad"],
  ["psg", "paris saint germain"],
  ["paris saint germain", "psg"],
  ["red bull bragantino", "bragantino"],
  ["dynamo moscow", "dinamo moscow"],
  ["dinamo moscow", "dynamo moscow"],
  ["cska moscow", "cska"],
  ["spartak moscow", "spartak"],
  ["zenit st petersburg", "zenit"],
  ["krylia sovetov", "krylya sovetov"],
  ["krylya sovetov", "sovetov"],
  ["le havre ac", "le havre"],
  ["as nancy lorraine", "nancy"],
  ["stade lavallois", "laval"],
  ["olympiakos", "olympiacos"],
  ["crimson zvezda", "crvena zvezda"],
];

function keysOf(name) {
  const n = norm(name);
  const keys = new Set([n]);
  for (const [a, b] of ALIAS) {
    if (n.includes(a)) keys.add(n.replace(a, b).replace(/\s+/g, " ").trim());
  }
  return [...keys].filter((k) => k.length > 2);
}

function findTeam(index, name) {
  const keys = keysOf(name);
  for (const k of keys) {
    if (index.has(k)) return index.get(k);
  }
  let best = null;
  for (const [k, row] of index) {
    for (const q of keys) {
      if (q.length < 5 || k.length < 5) continue;
      if (k.includes(q) || q.includes(k)) {
        const score = Math.min(k.length, q.length);
        if (!best || score > best.score) best = { score, row };
      }
    }
  }
  return best ? best.row : null;
}

async function espnTable(path) {
  const body = await getJson(`https://site.web.api.espn.com/apis/v2/sports/${path}/standings`);
  const groups = body.children?.length ? body.children : [{ standings: body.standings }];
  const rows = [];
  for (const g of groups) {
    for (const [i, e] of (g.standings?.entries || []).entries()) {
      const stats = Object.fromEntries((e.stats || []).map((x) => [x.name, x]));
      const num = (k) => Number(stats[k]?.value ?? stats[k]?.displayValue);
      rows.push({
        name: e.team?.displayName || "",
        rank: Number(stats.rank?.displayValue || i + 1),
        pts: num("points"),
        wins: num("wins"),
        losses: num("losses"),
        ties: num("ties"),
        gp: num("gamesPlayed"),
        gd: Number(String(stats.pointDifferential?.displayValue || "0").replace("+", "")) || 0,
      });
    }
  }
  return rows.filter((r) => r.name && Number.isFinite(r.pts));
}

const FOOT_LEAGUES = [
  ["soccer/eng.1", "АПЛ"],
  ["soccer/eng.2", "Чемпионшип"],
  ["soccer/esp.1", "Ла Лига"],
  ["soccer/esp.2", "Сегунда"],
  ["soccer/ita.1", "Серия А"],
  ["soccer/ita.2", "Серия B"],
  ["soccer/ger.1", "Бундеслига"],
  ["soccer/ger.2", "Вторая Бундеслига"],
  ["soccer/fra.1", "Лига 1"],
  ["soccer/fra.2", "Лига 2"],
  ["soccer/ned.1", "Эредивизи"],
  ["soccer/por.1", "Примейра"],
  ["soccer/rus.1", "РПЛ"],
  ["soccer/bel.1", "Бельгия"],
  ["soccer/sco.1", "Шотландия"],
  ["soccer/tur.1", "Суперлига"],
  ["soccer/bra.1", "Бразилия"],
  ["soccer/bra.2", "Бразилия B"],
];
const TOUR_OK = /ENGLAND: Premier League$|ENGLAND: Championship$|SPAIN: LaLiga$|SPAIN: LaLiga2$|ITALY: Serie A$|ITALY: Serie B$|GERMANY: Bundesliga$|GERMANY: 2\. Bundesliga$|FRANCE: Ligue 1$|FRANCE: Ligue 2$|NETHERLANDS: Eredivisie$|PORTUGAL: Liga Portugal$|RUSSIA: Premier League$|TURKEY: Super Lig$|BELGIUM: Jupiler Pro League$|SCOTLAND: Premiership$|BRAZIL: Serie A$|BRAZIL: Serie B$/;

async function footballIdeas() {
  const index = new Map();
  const leagueOf = new Map();
  for (const [path, title] of FOOT_LEAGUES) {
    try {
      const rows = await espnTable(path);
      for (const row of rows) {
        row.league = title;
        for (const k of keysOf(row.name)) {
          if (!index.has(k)) index.set(k, row);
        }
        leagueOf.set(row, title);
      }
    } catch (err) {
      console.error("table", path, err.message);
    }
  }
  const ideas = [];
  const seen = new Set();
  for (const off of [0, 1]) {
    let text = "";
    try {
      text = await getText(`https://global.flashscore.ninja/2/x/feed/f_1_${off}_2_en_1`, FS);
    } catch (err) {
      console.error("foot", err.message);
      continue;
    }
    let tour = "";
    for (const rec of text.split("~")) {
      const z = field(rec, "ZA");
      if (z) tour = z;
      if (!TOUR_OK.test(tour)) continue;
      const home = field(rec, "AE");
      const away = field(rec, "AF");
      if (!home || !away) continue;
      const unix = Number(field(rec, "AD")) * 1000;
      if (!unix || unix < NOW - 3 * 60 * 1000 || unix > NOW + HORIZON) continue;
      const ab = field(rec, "AB");
      if (ab === "2" || ab === "3") continue;
      const H = findTeam(index, home);
      const A = findTeam(index, away);
      if (!H || !A || H.league !== A.league) continue;
      const key = `${norm(home)}|${norm(away)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const homeFav = H.pts >= A.pts;
      const fav = homeFav ? H : A;
      const dog = homeFav ? A : H;
      const gap = fav.pts - dog.pts;
      const games = Math.max(fav.gp || 1, dog.gp || 1);
      const gapPer = gap / games;
      if (gap < 4 || gapPer < 0.3) continue;
      if (fav.rank > 14 && gap < 8) continue;
      const homeBonus = homeFav ? 6 : -4;
      const wreck = dog.wins <= 2 ? 4 : 0;
      const gdGap = (fav.gd || 0) - (dog.gd || 0);
      const gdBonus = gdGap >= 15 ? 2 : gdGap < 0 ? -4 : 0;
      const score = gapPer * 10 + homeBonus + wreck + gdBonus + (fav.rank <= 3 ? 3 : 0);
      if (score < 6) continue;
      const why = homeFav
        ? `${fav.pts} очков против ${dog.pts}, дома`
        : `${fav.pts} очков против ${dog.pts}. Выезд`;
      ideas.push({
        t: unix,
        hm: mskParts(unix).hm,
        sport: "football",
        score,
        home,
        away,
        side: homeFav ? "home" : "away",
        line: `${mskParts(unix).hm} ${home} — ${away}, ${homeFav ? "П1" : "П2"}. ${why}. ${H.league}`,
      });
    }
  }
  return ideas;
}

async function hockeyIdeas() {
  const stand = await getJson("https://api-web.nhle.com/v1/standings/now");
  const pts = {};
  for (const r of stand.standings || []) {
    const ab = r.teamAbbrev?.default;
    pts[ab] = {
      p: r.points,
      w: r.wins,
      l: r.losses,
      ot: r.otLosses,
      name: r.teamCommonName?.default || ab,
      homeP: r.homePoints || 0,
      roadP: r.roadPoints || 0,
      gd: r.goalDifferential || 0,
    };
  }
  const ideas = [];
  const days = [0, 1].map((n) => {
    const d = new Date(NOW + n * 86400000);
    return d.toISOString().slice(0, 10);
  });
  for (const day of days) {
    const nhl = await getJson(`https://api-web.nhle.com/v1/schedule/${day}`);
    for (const d of nhl.gameWeek || []) {
      for (const g of d.games || []) {
        const t = Date.parse(g.startTimeUTC);
        if (!t || t < NOW - 8 * 60 * 1000 || t > NOW + HORIZON) continue;
        if (["FINAL", "OFF", "LIVE", "CRIT"].includes(g.gameState)) continue;
        const ha = g.homeTeam?.abbrev;
        const aa = g.awayTeam?.abbrev;
        const H = pts[ha];
        const A = pts[aa];
        if (!H || !A) continue;
        const homeFav = H.p >= A.p;
        const fav = homeFav ? H : A;
        const dog = homeFav ? A : H;
        const gap = fav.p - dog.p;
        if (gap < 4) continue;
        if (!homeFav && A.roadP + 8 < H.homeP) continue;
        const gdBonus = fav.gd - dog.gd >= 15 ? 2 : 0;
        const score = gap + (homeFav ? 4 : -3) + gdBonus - 6;
        if (score < 2) continue;
        const home = g.homeTeam?.commonName?.default || H.name;
        const away = g.awayTeam?.commonName?.default || A.name;
        const why = homeFav
          ? `${H.p} очков против ${A.p}, дома`
          : `${A.p} очков против ${H.p}. Выезд`;
        ideas.push({
          t,
          hm: mskParts(t).hm,
          sport: "hockey",
          score,
          home,
          away,
          side: homeFav ? "home" : "away",
          line: `${mskParts(t).hm} ${home} — ${away}, ${homeFav ? "П1" : "П2"}. ${why}`,
        });
      }
    }
  }
  return ideas;
}

function wl(summary) {
  const m = String(summary || "").match(/(\d+)-(\d+)/);
  if (!m) return null;
  return { w: Number(m[1]), l: Number(m[2]) };
}

async function nbaIdeas() {
  const ideas = [];
  const days = [0, 1].map((n) => {
    const d = new Date(NOW + n * 86400000);
    return d.toISOString().slice(0, 10).replace(/-/g, "");
  });
  for (const dates of days) {
    const body = await getJson(`https://site.web.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=${dates}`);
    for (const ev of body.events || []) {
      const c = ev.competitions?.[0];
      const t = Date.parse(ev.date);
      if (!t || t < NOW - 15 * 60 * 1000 || t > NOW + HORIZON) continue;
      if (c?.status?.type?.state === "post" || c?.status?.type?.state === "in") continue;
      const h = c.competitors.find((x) => x.homeAway === "home");
      const a = c.competitors.find((x) => x.homeAway === "away");
      const rs = (s) => (s.records || []).find((r) => r.type === "total")?.summary || "";
      const H = wl(rs(h));
      const A = wl(rs(a));
      if (!H || !A) continue;
      const homeFav = H.w - H.l >= A.w - A.l;
      const fav = homeFav ? H : A;
      const dog = homeFav ? A : H;
      const winDiff = fav.w - dog.w;
      if (winDiff < 2 && !(dog.w <= 3 && fav.w >= 6)) continue;
      const score = winDiff * 2 + (homeFav ? 4 : -3) - 3;
      if (score < 3) continue;
      const home = h.team.shortDisplayName;
      const away = a.team.shortDisplayName;
      const why = homeFav
        ? `${H.w}–${H.l} против ${A.w}–${A.l}, дома`
        : `${A.w}–${A.l} против ${H.w}–${H.l}. Выезд`;
      ideas.push({
        t,
        hm: mskParts(t).hm,
        sport: "basketball",
        score,
        home,
        away,
        side: homeFav ? "home" : "away",
        line: `${mskParts(t).hm} ${home} — ${away}, ${homeFav ? "П1" : "П2"}. ${why}`,
      });
    }
  }
  return ideas;
}

async function loadRankings(kind) {
  const body = await getJson(`https://site.api.espn.com/apis/site/v2/sports/tennis/${kind}/rankings`);
  const ranks = body.rankings?.[0]?.ranks || [];
  return ranks
    .map((r) => ({
      name: r.athlete?.displayName || "",
      rank: r.current,
      points: r.points,
    }))
    .filter((p) => p.name && p.rank);
}

function splitFsName(fsName) {
  const bits = norm(fsName).split(" ").filter(Boolean);
  if (bits.length < 2) return null;
  const initial = bits.at(-1).length === 1 ? bits.pop() : "";
  return { initial, last: bits.join(" ") };
}
function sameLast(plast, last) {
  return plast === last || last.endsWith(plast) || plast.endsWith(last);
}
function matchPlayer(pool, fsName) {
  const parts = splitFsName(fsName);
  if (!parts) return null;
  const cands = [];
  for (const p of pool) {
    const pbits = norm(p.name).split(" ").filter(Boolean);
    const plast = pbits.at(-1);
    const pfirst = pbits[0] || "";
    if (!sameLast(plast, parts.last)) continue;
    if (parts.initial && !pfirst.startsWith(parts.initial)) continue;
    cands.push(p);
  }
  return cands.length === 1 ? cands[0] : null;
}
function lastNameInPool(pool, fsName) {
  const parts = splitFsName(fsName);
  if (!parts) return false;
  return pool.some((p) => sameLast(norm(p.name).split(" ").at(-1), parts.last));
}

async function tennisIdeas() {
  const atp = await loadRankings("atp");
  const wta = await loadRankings("wta");
  const ideas = [];
  const seen = new Set();
  let tour = "";
  for (const off of [0, 1]) {
    let text = "";
    try {
      text = await getText(`https://global.flashscore.ninja/2/x/feed/f_2_${off}_2_en_1`, FS);
    } catch (err) {
      console.error("tennis", err.message);
      continue;
    }
    for (const rec of text.split("~")) {
      const z = field(rec, "ZA");
      if (z && /SINGLES/.test(z)) tour = z;
      const home = field(rec, "AE");
      const away = field(rec, "AF");
      if (!home || !away || home.includes("/") || away.includes("/")) continue;
      if (!/ATP - SINGLES|WTA - SINGLES/.test(tour)) continue;
      if (/Qualification|Doubles/i.test(tour)) continue;
      const unix = Number(field(rec, "AD")) * 1000;
      if (!unix || unix < NOW - 8 * 60 * 1000 || unix > NOW + HORIZON) continue;
      const ab = field(rec, "AB");
      if (ab === "2" || ab === "3") continue;
      const pool = /WTA/.test(tour) ? wta : atp;
      const H = matchPlayer(pool, home);
      const A = matchPlayer(pool, away);
      const homeOut = !H && !lastNameInPool(pool, home);
      const awayOut = !A && !lastNameInPool(pool, away);
      if ((!H && !homeOut) || (!A && !awayOut)) continue;
      if (!H && !A) continue;
      const hr = H?.rank ?? 200;
      const ar = A?.rank ?? 200;
      const hp = H?.points ?? 0;
      const ap = A?.points ?? 0;
      if (hr <= 30 && ar <= 30) continue;
      const firstFav = hr < ar || (hr === ar && hp >= ap);
      const fav = firstFav ? H : A;
      const dogRank = firstFav ? ar : hr;
      const favRank = firstFav ? hr : ar;
      const favPoints = firstFav ? hp : ap;
      const dogPoints = firstFav ? ap : hp;
      if (!fav || favRank > 40) continue;
      const gap = dogRank - favRank;
      const pointsOk = dogPoints === 0 ? favPoints >= 800 : favPoints >= dogPoints * 2;
      const rankOk = gap >= 50 || (favRank <= 20 && dogRank >= 80);
      if (!pointsOk || !rankOk) continue;
      const key = `${norm(home)}|${norm(away)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const favName = firstFav ? home : away;
      const shortTour = tour
        .replace("ATP - SINGLES: ", "ATP ")
        .replace("WTA - SINGLES: ", "WTA ")
        .replace(/ - Play Offs.*/, "")
        .slice(0, 72);
      const dogText = dogRank >= 200 ? "нет места в топ-150" : `рейтинг ${dogRank}`;
      const score = Math.min(gap, 80) / 8 + (favPoints >= 3000 ? 3 : 0) + (dogRank >= 100 ? 2 : 0) - 4;
      ideas.push({
        t: unix,
        hm: mskParts(unix).hm,
        sport: "tennis",
        score,
        home,
        away,
        side: firstFav ? "home" : "away",
        line: `${mskParts(unix).hm} ${home} — ${away}, победа ${favName.replace(/\.$/, "")}. Рейтинг ${favRank} (${favPoints} очков), у соперника ${dogText}. ${shortTour}.`,
      });
    }
  }
  return ideas;
}

async function euroIdeas() {
  const el = await getJson("https://api-live.euroleague.net/v2/competitions/E/seasons/E2026/games");
  const list = Array.isArray(el) ? el : el.data || [];
  const rec = {};
  const add = (n, w) => {
    if (!n) return;
    rec[n] ??= { w: 0, l: 0 };
    rec[n][w ? "w" : "l"]++;
  };
  for (const g of list) {
    if (!g.played) continue;
    const hs = Number(g.local?.score);
    const as = Number(g.road?.score);
    if (!Number.isFinite(hs) || hs === as) continue;
    add(g.local?.club?.name, hs > as);
    add(g.road?.club?.name, as > hs);
  }
  const ideas = [];
  for (const g of list) {
    const t = Date.parse(g.utcDate || "");
    if (!t || t < NOW - 20 * 60 * 1000 || t > NOW + HORIZON || g.played) continue;
    const hn = g.local?.club?.name;
    const an = g.road?.club?.name;
    const H = rec[hn] || { w: 0, l: 0 };
    const A = rec[an] || { w: 0, l: 0 };
    const homeFav = H.w - H.l >= A.w - A.l;
    const fav = homeFav ? H : A;
    const dog = homeFav ? A : H;
    const winDiff = fav.w - dog.w;
    if (winDiff < 4) continue;
    const score = winDiff * 2 + (homeFav ? 4 : -3) - 2;
    if (score < 6) continue;
    const short = (n) => String(n || "").replace(/ (Basket|Basketball|Istanbul|Munich|Belgrade|Athens|Kaunas).*/i, "").split(" ").slice(0, 2).join(" ");
    const why = homeFav
      ? `${H.w}–${H.l} против ${A.w}–${A.l}, дома`
      : `${A.w}–${A.l} против ${H.w}–${H.l}. Выезд`;
    ideas.push({
      t,
      hm: mskParts(t).hm,
      sport: "basketball",
      score,
      home: hn,
      away: an,
      side: homeFav ? "home" : "away",
      line: `${mskParts(t).hm} ${short(hn)} — ${short(an)}, ${homeFav ? "П1" : "П2"}. Евролига. ${why}`,
    });
  }
  return ideas;
}

const GENERIC = new Set(["city", "united", "town", "athletic", "wanderers", "rovers", "hotspur", "palace", "county", "real", "club"]);
const quotes = [];

function americanToDecimal(raw) {
  if (raw == null || raw === "") return null;
  const n = Number(String(raw).replace("+", "").trim());
  if (!Number.isFinite(n) || n === 0) return null;
  const d = n > 0 ? n / 100 + 1 : 100 / Math.abs(n) + 1;
  return Math.round(d * 100) / 100;
}
function words(name) {
  return norm(name).split(" ").filter((w) => w.length > 3 && !GENERIC.has(w));
}
function namesHit(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.length >= 5 && b.length >= 5 && (a.includes(b) || b.includes(a))) return true;
  const aw = words(a);
  const bw = words(b);
  return aw.some((w) => bw.includes(w));
}
function quoteFor(home, away) {
  const hn = norm(home);
  const an = norm(away);
  for (const q of quotes) {
    if (namesHit(q.home, hn) && namesHit(q.away, an)) return { home: q.homeDec, away: q.awayDec };
    if (namesHit(q.home, an) && namesHit(q.away, hn)) return { home: q.awayDec, away: q.homeDec };
  }
  return null;
}
async function loadQuotes() {
  const paths = [...FOOT_LEAGUES.map(([p]) => p), "basketball/nba", "hockey/nhl", "tennis/atp", "tennis/wta"];
  const days = [0, 1].map((n) => new Date(NOW + n * 86400000).toISOString().slice(0, 10).replace(/-/g, ""));
  const jobs = [];
  for (const path of paths) for (const dates of days) jobs.push({ path, dates });
  for (let i = 0; i < jobs.length; i += 6) {
    await Promise.all(
      jobs.slice(i, i + 6).map(async ({ path, dates }) => {
        try {
          const body = await getJson(`https://site.web.api.espn.com/apis/site/v2/sports/${path}/scoreboard?dates=${dates}`);
          for (const ev of body.events || []) {
            const c = ev.competitions?.[0];
            const odds = c?.odds?.[0];
            const ml = odds?.moneyline;
            if (!c?.competitors) continue;
            const home = c.competitors.find((x) => x.homeAway === "home");
            const away = c.competitors.find((x) => x.homeAway === "away");
            const label = (side) => side?.team?.displayName || side?.athlete?.displayName || "";
            const homeDec = ml ? americanToDecimal(ml.home?.close?.odds ?? ml.home?.open?.odds) : null;
            const awayDec = ml ? americanToDecimal(ml.away?.close?.odds ?? ml.away?.open?.odds) : null;
            const overDec = americanToDecimal(odds?.total?.over?.close?.odds ?? odds?.total?.over?.open?.odds);
            const underDec = americanToDecimal(odds?.total?.under?.close?.odds ?? odds?.total?.under?.open?.odds);
            const totalLine = Number(odds?.overUnder);
            if (!label(home) || !label(away)) continue;
            if ((!homeDec || !awayDec) && !Number.isFinite(totalLine)) continue;
            quotes.push({
              home: norm(label(home)),
              away: norm(label(away)),
              homeRaw: label(home),
              awayRaw: label(away),
              homeDec,
              awayDec,
              totalLine: Number.isFinite(totalLine) ? totalLine : null,
              overDec,
              underDec,
              t: Date.parse(ev.date) || 0,
            });
          }
        } catch (err) {
          console.error("odds", path, dates, err.message);
        }
      }),
    );
  }
  console.error("quotes", quotes.length);
}

const profiles = [];
function addProfile(name, sport, off, def, weak) {
  if (!name || !Number.isFinite(off) || !Number.isFinite(def)) return;
  profiles.push({ name: norm(name), sport, off, def, weak: Boolean(weak) });
}
function profileFor(label, sport) {
  const n = norm(label);
  let exact = null;
  const hits = [];
  for (const p of profiles) {
    if (p.sport !== sport) continue;
    if (p.name === n) exact = p;
    else if (namesHit(p.name, n)) hits.push(p);
  }
  return exact || (hits.length === 1 ? hits[0] : null);
}
async function loadProfiles() {
  const nba = await getJson("https://site.web.api.espn.com/apis/v2/sports/basketball/nba/standings");
  const nbaEntries = (nba.children || []).flatMap((g) => g.standings?.entries || []);
  for (const e of nbaEntries) {
    const s = Object.fromEntries((e.stats || []).map((x) => [x.name, x]));
    const num = (k) => Number(s[k]?.value ?? s[k]?.displayValue);
    addProfile(e.team?.displayName, "basketball", num("avgPointsFor"), num("avgPointsAgainst"), num("winPercent") < 0.42);
  }
  const nhl = await getJson("https://site.web.api.espn.com/apis/v2/sports/hockey/nhl/standings");
  const nhlEntries = (nhl.children || []).flatMap((g) => g.standings?.entries || []);
  for (const e of nhlEntries) {
    const s = Object.fromEntries((e.stats || []).map((x) => [x.name, x]));
    const num = (k) => Number(s[k]?.value ?? s[k]?.displayValue);
    const gp = num("gamesPlayed");
    if (!gp) continue;
    addProfile(e.team?.displayName, "hockey", num("pointsFor") / gp, num("pointsAgainst") / gp, num("points") / gp < 1);
  }
  for (const [path] of FOOT_LEAGUES) {
    try {
      const body = await getJson(`https://site.web.api.espn.com/apis/v2/sports/${path}/standings`);
      const groups = body.children?.length ? body.children : [{ standings: body.standings }];
      for (const g of groups) {
        for (const e of g.standings?.entries || []) {
          const s = Object.fromEntries((e.stats || []).map((x) => [x.name, x]));
          const num = (k) => Number(s[k]?.value ?? s[k]?.displayValue);
          const gp = num("gamesPlayed");
          if (!gp) continue;
          const rank = Number(s.rank?.displayValue || 0);
          addProfile(e.team?.displayName, "football", num("pointsFor") / gp, num("pointsAgainst") / gp, rank >= 15);
        }
      }
    } catch (err) {
      console.error("profile", path, err.message);
    }
  }
}
function sportOfQuote(q) {
  if (q.totalLine >= 80) return "basketball";
  if (q.totalLine >= 4 && q.totalLine <= 9) return "hockey";
  if (q.totalLine > 0 && q.totalLine < 6) return "football";
  return "";
}
function totalIdeas() {
  const ideas = [];
  for (const q of quotes) {
    if (!q.totalLine || !q.overDec || !q.underDec) continue;
    if (!q.t || q.t < NOW - 15 * 60 * 1000 || q.t > NOW + HORIZON) continue;
    const sport = sportOfQuote(q);
    if (!sport) continue;
    const A = profileFor(q.homeRaw, sport);
    const B = profileFor(q.awayRaw, sport);
    if (!A || !B) continue;
    const exp = (A.off + B.def) / 2 + (B.off + A.def) / 2;
    const diff = exp - q.totalLine;
    const unit = sport === "basketball" ? 8 : sport === "hockey" ? 0.7 : 0.45;
    const bothWeak = A.weak && B.weak;
    if (Math.abs(diff) < (bothWeak ? unit * 0.7 : unit)) continue;
    const over = diff > 0;
    const dec = over ? q.overDec : q.underDec;
    if (dec < MIN_ODDS) continue;
    const score = 3 + (Math.abs(diff) / unit) * 2.2 + (bothWeak ? 1.5 : 0);
    const why = bothWeak ? " Оба внизу." : "";
    ideas.push({
      t: q.t,
      score,
      odds: dec,
      side: "total",
      line: `${mskParts(q.t).hm} ${q.homeRaw} — ${q.awayRaw}, тотал ${over ? "больше" : "меньше"} ${q.totalLine}. Ожидание по их матчам ${exp.toFixed(1)}.${why} Кэф ${dec.toFixed(2)}.`,
    });
  }
  return ideas;
}

const ideas = [];
const errors = [];
try {
  await loadQuotes();
  await loadProfiles();
} catch (err) {
  errors.push(`odds: ${err.message}`);
  console.error("odds", err);
}
for (const [name, fn] of [
  ["football", footballIdeas],
  ["hockey", hockeyIdeas],
  ["nba", nbaIdeas],
  ["euro", euroIdeas],
  ["tennis", tennisIdeas],
]) {
  try {
    ideas.push(...(await fn()));
  } catch (err) {
    errors.push(`${name}: ${err.message}`);
    console.error(name, err);
  }
}
ideas.sort((a, b) => b.score - a.score || a.t - b.t);
const priced = [];
for (const idea of ideas) {
  const q = quoteFor(idea.home, idea.away);
  const dec = q ? (idea.side === "home" ? q.home : q.away) : null;
  if (!dec || dec < MIN_ODDS) continue;
  idea.odds = dec;
  if (!/[.!?]$/.test(idea.line.trim())) idea.line += ".";
  idea.line += ` Кэф ${dec.toFixed(2)}.`;
  priced.push(idea);
}
priced.push(...totalIdeas());
priced.sort((a, b) => b.score - a.score || a.t - b.t);
const top = priced.slice(0, 5);
const date = moscowDate();
const hm = mskParts(NOW).hm;
const lines = [
  `# Лайнер v2.0, ${date}`,
  "",
  `${hm} по Москве. В Риге на час меньше.`,
  "Топ-5 на оставшийся день, включая ночные НХЛ и НБА. Победа в матче. Тотал только если свои голы или очки заметно по одну сторону линии и коэффициент от 1.45. Слабый против слабого сам по себе тотал не создаёт. Короткие цены не берём. Порядок — по шансу зайти.",
  "",
];
if (!top.length) lines.push("Нет идей с коэффициентом от 1.45 на ближайшие сутки.");
top.forEach((idea, i) => lines.push(`${i + 1}. ${idea.line}`));
if (errors.length) {
  lines.push("", "Не удалось прочитать: " + errors.join("; "));
}
lines.push("");
const body = lines.join("\n");
const { mkdir, writeFile } = await import("node:fs/promises");
await mkdir("docs/daily", { recursive: true });
const path = `docs/daily/${date}.md`;
await writeFile(path, body);
console.log(path);
console.log(body);
