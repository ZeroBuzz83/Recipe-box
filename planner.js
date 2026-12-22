// Works out how long steps take and the best order to cook them in. No page code here.
// A step has w (hands-on minutes), then p (hands-off minutes), and need (earlier steps to finish first).
window.Planner = (() => {
  const PASSIVE = /\b(bak(e|ing)|roast(ing)?|simmer\w*|rest(ing)?|stand|sit|chill\w*|refrigerat\w*|fridge|freez\w*|cool(ing)?|rise|prove|proof\w*|marinat\w*|soak\w*|pre-?heat\w*|(to|a) (the |rolling )?boil|boil(ing)?|steam|brais\w*|slow[- ]cook\w*|infuse|stew|inforn\w*|forno|ripos\w*|lievit\w*|frigo\w*|raffredd\w*|preriscald\w*|marin\w*|ammollo|boll\w*|sobboll\w*|congel\w*)\b/i;
  const OUT = /\b(remove|take|out|from|togli\w*|sforn\w*|estra\w*)\b.{0,18}\b(fridge|refrigerator|oven|freezer|frigo\w*|forno)\b/gi;
  const PRE = /\b(pre-?heat\w*|preriscald\w*|(turn|heat|accend\w*|scald\w*)\b.{0,12}\b(oven|forno))\b/i;
  const WATER = /\bwater\b.{0,30}\bboil|\bboil\b.{0,25}\bwater|\bacqua\b.{0,30}\bboll|\bboll\w*.{0,25}\bacqua/i;
  const USES_WATER = /\b(pasta|spaghetti|penne|noodles?|macaroni|linguine|gnocchi|ravioli|blanch\w*|scol\w*|drain|cooking water|boiling water)\b/i;
  const OVEN = /\b(bak(e|ing)|roast(ing)?|oven|broil\w*|inforn\w*|forno|gratin\w*)\b/i;
  const MEANWHILE = /^\W*(meanwhile|while|in the meantime|at the same time|nel frattempo|intanto|mentre)\b/i;
  // When a hands-off step gives no time, assume this many minutes.
  const USUAL = [[PRE, 12], [WATER, 10], [/\b(rise|prove|proof|lievit)/i, 60], [/marin/i, 60], [/freez|congel/i, 30], [/chill|refrigerat|fridge|frigo/i, 60], [/\bcool|raffredd|room temp|temperatura ambiente/i, 30], [/soak|ammollo/i, 30], [/bak|roast|inforn|forno/i, 30], [/simmer|sobboll|brais|stew/i, 20], [/boil|boll|steam/i, 10], [/rest|stand|ripos|sit/i, 10]];
  const TIME = /(?:(\d+(?:\.\d+)?)\s*(?:-|–|to|or|a|o)\s*)?(\d+(?:\.\d+)?)\s*-?\s*(hours?|hrs?|h|ore|ora|minutes?|mins?|minut[oi]|min|seconds?|secs?|second[oi])\b/gi;

  const tidy = t => String(t).replace(/\bthe rest\b/gi, "others").replace(/\bbaking[- ](powder|soda|sheets?|trays?|dish|paper|pan|tin)/gi, "tool").replace(/\b(boiled|chilled|frozen|roasted|baked|boiling) (?=\w)/gi, " ").replace(/(\d+)?\s*(1\/2|½)/g, (_, a) => " " + (+(a || 0) + .5)).replace(/(\d),(\d)/g, "$1.$2")
    .replace(/half an hour|mezz['’]?\s?ora/gi, "30 min").replace(/\b(an|one|un['’]?|una)\s*(?=hour|ora\b)/gi, "1 ")
    .replace(/\b(a few|a couple of|couple of|qualche|pochi)\s+(?=min)/gi, "3 ").replace(/overnight|tutta la notte/gi, "for 480 min resting");
  const minutes = t => { let s = 0; for (const m of t.matchAll(TIME)) s += m[2] * (/^(h|or)/i.test(m[3]) ? 60 : /^s/i.test(m[3]) ? 1 / 60 : 1); return s; };
  const handling = c => {
    if (c.trim().split(/\s+/).length < 3 || /^\s*(until|about|or|turning|stirring|do not|don't|if|a few|for|finch|circa|non)\b/i.test(c)) return 0;
    if (/\b(knead|impast)/i.test(c)) return 8;
    if (/\b(brown|saut|fry|sear|soften|caramel|soffrigg|rosol|frigg)/i.test(c)) return 5;
    if (/\b(shape|roll|fill|layer|stuff|form|stend|farc)/i.test(c)) return 5;
    if (/\b(chop|dic(e|ing)|slic|minc|peel|grat|cut|trita|tagli|affett|pela|sbucci|grattug)/i.test(c)) return 4;
    return 1.5;
  };
  const guess = text => {
    const t = tidy(text).replace(OUT, " "); let w = 0, p = 0;
    for (const c of t.split(/[.;,](?!\d)|\bthen\b|\bpoi\b/)) {
      if (!c.trim()) continue;
      const m = minutes(c), hands = PASSIVE.test(c);
      if (m) hands ? p += m : w += m; else if (!hands) w += handling(c);
    }
    if (!p && PASSIVE.test(t) && !minutes(t)) p = USUAL.find(([r]) => r.test(t))?.[1] ?? 10;
    if (!p && !minutes(t) && /\b(cook|cuoc)/i.test(t) && USES_WATER.test(t)) p = 10;
    if (p && w < 2) w = 0;
    if (!w && !p) w = 2;
    return { w: Math.ceil(w), p: Math.ceil(p) };
  };
  const degrees = t => { const m = String(t).match(/(\d{2,3})\s*(?:°|º|degrees?|gradi|deg)?\s*(celsius|fahrenheit|c|f)?\b(?!\s*(?:min|g\b|ml|sec))/gi)?.map(x => x.match(/(\d+)\D*?(c|f)?[a-z]*$/i)).find(x => x && +x[1] >= 100 && +x[1] <= 550); if (!m) return null; const f = m[2]?.toLowerCase() === "f" || !m[2] && +m[1] > 260; return Math.round((f ? (m[1] - 32) / 1.8 : +m[1]) / 5) * 5; };

  // Fills in every step: the person's own numbers win, everything else is estimated.
  // parts: [{id, name}], such as crust and filling. Parts can be made side by side; a step that names an earlier part waits for it.
  const JOIN = /\b(assembl\w*|final\w*|finish\w*|to serve|serving|put(ting)? (it )?together|montagg\w*|compos\w*|finitura)\b/i, COMBINE = /\b(assembl\w*|pour|fill|spread|top|spoon|arrange|layer|cover|combine|vers\w*|farc\w*|spalm\w*|ricopr\w*|unisc\w*)\b/i;
  const timing = (steps, parts = []) => {
    let front = [], pre = null, water = null, temp = null, prev = [], at = null; const ends = new Map(), used = new Set();
    const says = (t, h) => { const n = (parts.find(p => p.id === h)?.name || "").toLowerCase().trim(), l = n.split(/\s+/).pop(); return n && [n, l.length > 3 ? l : n].some(w => (" " + t.toLowerCase().replace(/[^\p{L}\d]+/gu, " ") + " ").includes(" " + w + " ")); };
    const out = steps.map((s, i) => {
      if (parts.length && s.g !== at) { if (at != null) ends.set(at, front); at = s.g; front = []; prev = []; water = null; if (JOIN.test(parts.find(p => p.id === at)?.name || "")) for (const [h, f] of ends) { front.push(...f); used.add(h); } }
      const t = s.t || "", own = s.w != null, isPre = PRE.test(t) && !/\b(pan|skillet|grill|padella)\b/i.test(t), isWater = !isPre && WATER.test(t) && t.length < 130;
      const e = own ? { w: s.w, p: s.p || 0 } : guess(t);
      const uses = !isPre && OVEN.test(tidy(t).replace(OUT, " ")) && e.p > 0;
      if (isPre || uses) temp = degrees(t) ?? temp;
      let need;
      if (isPre || isWater) need = [];
      else if (MEANWHILE.test(t) && i) need = [...prev];
      else need = [...front];
      for (const [h, f] of ends) if (h !== s.g && says(t, h)) { need = [...need, ...f]; used.add(h); }
      if (uses && pre != null) need.push(pre);
      if (!isWater && water != null && USES_WATER.test(t)) need.push(water);
      if (own && Array.isArray(s.need)) { const k = s.need.map(id => steps.findIndex(x => x.id === id)).filter(n => n >= 0 && n < i); if (k.length || !s.need.length) need = k; }
      if (isPre) pre = i; else if (isWater) water = i;
      else { if (MEANWHILE.test(t)) front.push(i); else front = [i]; prev = need; }
      return { ...e, need: [...new Set(need)].sort((a, b) => a - b), oven: isPre || uses ? temp : null, pre: isPre, own,
        bat: s.b ?? (!isPre && e.p > 0 && (uses || /\b(sheets?|trays?|teglia|teglie|placca)\b/i.test(t))) };
    });
    // A part nobody mentions still has to be ready before the last part is put together.
    const last = steps.map((s, i) => i).filter(i => parts.length && steps[i].g === at), spare = [...ends].filter(([h]) => !used.has(h)).flatMap(([, f]) => f);
    if (last.length && spare.length) { const i = last.find(i => COMBINE.test(steps[i].t || "") && !out[i].pre) ?? last.at(-1); if (!out[i].own) out[i].need = [...new Set([...out[i].need, ...spare])].sort((a, b) => a - b); }
    return out;
  };

  const perms = a => a.length < 2 ? [a] : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map(r => [x, ...r]));

  /* recipes: [{id, steps}]. state: {key: {d:1} done | {e: minutes left}}. pin: key being worked on now.
     Returns {T, list:[{k, r, n, s, w, p, need, ...}], alone, clash}. Times are minutes from now. */
  const plan = (recipes, state = {}, pin = null) => {
    const all = new Map(), alias = {}; let alone = 0;
    recipes.forEach((r, ri) => timing(r.steps, r.parts).forEach((x, n) => { 
      // r.loads: how many oven loads the recipe takes. Steps done per batch become one task per load.
      const T = timing(r.steps, r.parts), L = m => T[m].bat ? r.loads || 1 : 1, key = (m, b) => r.id + "~" + r.steps[m].id + (L(m) > 1 ? "~" + b : ""), c = L(n);
      for (let b = 1; b <= c; b++) {
        const w = b > 1 && x.oven && !x.w ? 1 : x.w, k = key(n, b); alone += w + x.p; // a minute to swap trays
        all.set(k, { ...x, w, k, r: ri, n, b, of: c, need: [...x.need.map(m => key(m, c > 1 && L(m) > 1 ? b : L(m))), ...(b > 1 ? [key(n, b - 1)] : [])] });
      }
    }));
    // One oven: heat it once for dishes that share a temperature.
    const heat = {};
    for (const x of all.values()) if (x.pre && x.oven && !x.need.length) { const h = heat[x.oven]; if (!h) heat[x.oven] = x; else { alias[x.k] = h.k; h.p = Math.max(h.p, x.p); (h.also ??= []).push(x.r); all.delete(x.k); } }
    for (const x of all.values()) x.need = [...new Set(x.need.map(k => alias[k] || k))];
    const live = [...all.values()].filter(x => !state[x.k]?.d), run = live.filter(x => state[x.k]?.e != null), todo = live.filter(x => state[x.k]?.e == null);
    const byK = new Map(live.map(x => [x.k, x])), hot = live.filter(x => x.oven), temps = [...new Set(hot.map(x => x.oven))], on = run.find(x => x.oven)?.oven;
    let orders = temps.length > 4 ? [temps] : perms(temps);
    if (on) orders = orders.filter(o => o[0] === on);
    if (!orders.length) orders = [temps];
    let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    let best = null, clash = false;

    const attempt = (order, noise) => {
      const pred = new Map(), succ = new Map(live.map(x => [x.k, []]));
      for (const x of live) {
        const ps = new Set(x.need.filter(k => byK.has(k)));
        if (order && x.oven) for (const y of hot) if (order.indexOf(y.oven) < order.indexOf(x.oven)) ps.add(y.k);
        pred.set(x.k, [...ps]); ps.forEach(k => succ.get(k).push(x.k));
      }
      const tail = {}, open = new Set();
      const len = k => { if (tail[k] != null) return tail[k]; if (open.has(k)) return NaN; open.add(k); const x = byK.get(k); return tail[k] = x.w + x.p + Math.max(0, ...succ.get(k).map(len)); };
      for (const x of live) if (Number.isNaN(len(x.k))) return null; // circular
      const at = new Map(), busy = [], marks = [];
      run.forEach(x => at.set(x.k, { s: 0, end: Math.max(0, state[x.k].e) }));
      const free = (s, w, me) => w ? !busy.some(b => b.k !== me && s < b.b - 1e-6 && s + w > b.a + 1e-6) && !marks.some(m => m.k !== me && m.s > s + 1e-6 && m.s < s + w - 1e-6)
        : !busy.some(b => b.k !== me && s > b.a + 1e-6 && s < b.b - 1e-6);
      const put = (x, s) => { at.set(x.k, { s, end: s + x.w + x.p }); if (x.w) busy.push({ k: x.k, a: s, b: s + x.w }); else marks.push({ k: x.k, s }); };
      const rank = {}; todo.forEach(x => rank[x.k] = tail[x.k] * (1 + noise * (rnd() - .5)) + (x.w ? 0 : .5));
      const left = new Set(todo);
      if (pin && byK.has(pin) && todo.includes(byK.get(pin))) { put(byK.get(pin), 0); left.delete(byK.get(pin)); }
      while (left.size) {
        const ready = [...left].filter(x => pred.get(x.k).every(k => at.has(k)));
        if (!ready.length) return null;
        const x = ready.reduce((a, b) => rank[b.k] > rank[a.k] ? b : a), r = Math.max(0, ...pred.get(x.k).map(k => at.get(k).end));
        const s = [r, ...busy.map(b => b.b), ...marks.map(m => m.s)].filter(t => t >= r - 1e-6 && free(t, x.w, x.k)).sort((a, b) => a - b)[0];
        put(x, s); left.delete(x);
      }
      const T = Math.max(0, ...[...at.values()].map(v => v.end));
      // Then start everything as late as it can be, so dishes finish together and food stays hot.
      for (const x of [...todo].filter(x => x.k !== pin).sort((a, b) => at.get(b.k).end - at.get(a.k).end)) {
        const me = at.get(x.k), d = x.w + x.p, latest = Math.min(T, ...succ.get(x.k).map(k => at.get(k).s)) - d;
        const s = [latest, ...busy.flatMap(b => b.k === x.k ? [] : [b.a - x.w, b.b]), ...marks.flatMap(m => m.k === x.k ? [] : [m.s, m.s - x.w])].filter(t => t <= latest + 1e-6 && t > me.s + 1e-6 && free(t, x.w, x.k)).sort((a, b) => b - a)[0];
        if (s != null) { at.set(x.k, { s, end: s + d }); const b = busy.find(b => b.k === x.k); if (b) { b.a = s; b.b = s + x.w; } else marks.find(m => m.k === x.k).s = s; }
      }
      // Resting or cooling begins right after the step before it, not later.
      for (const x of [...todo].filter(x => !x.w && x.need.length && x.k !== pin).sort((a, b) => at.get(a.k).s - at.get(b.k).s)) {
        const me = at.get(x.k), r = Math.max(0, ...pred.get(x.k).map(k => at.get(k).end));
        const s = [r, ...busy.map(b => b.b)].filter(t => t >= r - 1e-6 && t < me.s - 1e-6 && free(t, 0, x.k)).sort((a, b) => a - b)[0];
        if (s != null) { at.set(x.k, { s, end: s + x.p }); marks.find(m => m.k === x.k).s = s; }
      }
      // Once a dish is under way, do its prep in the first free moment, such as while the oven heats.
      const began = {}; for (const x of live) began[x.r] = Math.min(began[x.r] ?? 1e9, at.get(x.k).s);
      for (const k in state) if (state[k]?.d) for (const x of live) if (x.k.split("~")[0] === k.split("~")[0]) began[x.r] = 0;
      for (const x of [...todo].filter(x => x.w && !x.p && x.k !== pin).sort((a, b) => at.get(a.k).s - at.get(b.k).s)) {
        const me = at.get(x.k), r = Math.max(began[x.r], ...pred.get(x.k).map(k => at.get(k).end));
        const s = [r, ...busy.filter(b => b.k !== x.k).map(b => b.b), ...marks.map(m => m.s)].filter(t => t >= r - 1e-6 && t < me.s - 1e-6 && free(t, x.w, x.k)).sort((a, b) => a - b)[0];
        if (s != null) { at.set(x.k, { s, end: s + x.w }); const b = busy.find(b => b.k === x.k); b.a = s; b.b = s + x.w; }
      }
      const fin = {}; for (const x of live) fin[x.r] = Math.max(fin[x.r] || 0, at.get(x.k).end);
      return { T, at, fin, score: T + .1 * Object.values(fin).reduce((a, f) => a + T - f, 0) };
    };
    const tries = Math.max(12, Math.floor(240 / orders.length));
    for (const o of orders) for (let i = 0; i < tries; i++) { const a = attempt(o, i ? .1 + i / tries : 0); if (!a) break; if (!best || a.score < best.score - 1e-6) best = a; }
    if (!best) { clash = true; best = attempt(null, 0); }
    if (!best) return { T: 0, fin: {}, list: [], alone, alias, clash: true };
    const list = todo.concat(run).map(x => ({ ...x, s: best.at.get(x.k).s, end: best.at.get(x.k).end, run: state[x.k]?.e != null })).sort((a, b) => a.s - b.s || a.w - b.w || b.end - a.end);
    return { T: best.T, fin: best.fin, list, alone, alias, clash, keys: [...all.keys()] };
  };
  return { timing, plan, guess, degrees, said: t => minutes(tidy(t)) };
})();
