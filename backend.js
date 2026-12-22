// Connects the app in index.html to Supabase: sign-in, recipes, private state and photos.
window.Backend = (() => {
  const cfg = window.RECIPE_BOX;
  const sb = window.supabase?.createClient(cfg.url, cfg.key, { auth: { flowType: "pkce", storageKey: "rb-auth" } });
  let uid = null, email = "", last = 0, loading = null;
  const recs = new Map(), books = new Map(), state = new Map(), subs = [];
  const now = () => new Date().toISOString();

  const fail = e => {
    const denied = e?.code === "42501" || e?.statusCode === "403" || e?.status === 403;
    return { code: denied ? "denied" : e?.code === "23514" ? "too_big" : "unavailable", detail: e?.message };
  };
  const ok = async q => { const r = await q; if (r.error) throw fail(r.error); return r.data; };

  // Reads every row, 1000 at a time.
  const every = async (table, cols, key) => {
    const out = [];
    for (;;) {
      const page = await ok(sb.from(table).select(cols).order(key).range(out.length, out.length + 999));
      out.push(...page);
      if (page.length < 1000) return out;
    }
  };

  const snap = docs => ({ docs: docs.map(([id, d]) => ({ id, data: () => d })), metadata: { fromCache: false } });
  const read = path => {
    if (path === "own") return snap([...recs.values()].filter(r => r.owner === uid).map(r => [r.id, r.data]));
    if (path === "state") return snap([...state]);
    if (path === "books") return snap([...books]);
    const owner = path.slice(4); // "pub:<owner>"
    return snap([...recs.values()].filter(r => r.owner === owner && r.published).map(r => [r.id, r.data]));
  };
  const tell = () => subs.forEach(s => s.fn(read(s.path)));

  const load = () => loading ??= (async () => {
    try {
      const [r, b, s] = await Promise.all([every("recipes", "id,owner,data,published", "id"), every("books", "user_id,title", "user_id"), every("user_state", "key,value", "key")]);
      recs.clear(); r.forEach(x => recs.set(x.id, x));
      books.clear(); b.forEach(x => books.set(x.user_id, { title: x.title }));
      state.clear(); s.forEach(x => state.set(x.key, x.value));
      last = Date.now();
    } finally { loading = null; }
    tell();
  })();

  return {
    ready: !!sb,
    // Returns null when signed out, else who this is and what they may do.
    async session() {
      const { data } = await sb.auth.getSession();
      const u = data.session?.user;
      if (!u) return null;
      uid = u.id; email = u.email || "";
      const access = await ok(sb.rpc("my_access"));
      return { id: uid, email, avatar: u.user_metadata?.avatar_url || "", member: !!access.member, admin: !!access.admin, scans: access.scans || 0, scanOn: !!access.scan_on };
    },
    signIn: () => sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo: location.origin + location.pathname } }),
    signOut: () => sb.auth.signOut({ scope: "local" }),
    load,
    // Picks up changes made on another device when the page comes back into view.
    refresh: () => { if (uid && Date.now() - last > 15000) load().catch(() => {}); },
    watch(path, fn) { subs.push({ path, fn }); fn(read(path)); },

    async saveRecipe(id, data) {
      await ok(sb.from("recipes").upsert({ id, owner: uid, data, updated_at: now() }, { onConflict: "id" }));
      recs.set(id, { published: false, ...recs.get(id), id, owner: uid, data }); tell();
    },
    async publish(id, published) {
      const rows = await ok(sb.from("recipes").update({ published, updated_at: now() }).eq("id", id).eq("owner", uid).select("id"));
      if (!rows.length) throw { code: "denied" };
      recs.get(id).published = published; tell();
    },
    async deleteRecipe(id) {
      await ok(sb.from("recipes").delete().eq("id", id).eq("owner", uid));
      recs.delete(id); tell();
    },
    async saveBook(title) {
      await ok(sb.from("books").upsert({ user_id: uid, title }, { onConflict: "user_id" }));
      books.set(uid, { title }); tell();
    },
    async saveState(key, value) {
      await ok(sb.from("user_state").upsert({ user_id: uid, key, value, updated_at: now() }, { onConflict: "user_id,key" }));
      state.set(key, value);
    },

    photos: {
      async upload(blob) {
        const id = uid + "/" + crypto.randomUUID() + ".jpg";
        await ok(sb.storage.from("photos").upload(id, blob, { contentType: "image/jpeg", cacheControl: "31536000" }));
        return { id };
      },
      async delete(id) { await ok(sb.storage.from("photos").remove([id])); },
      async copy(from) { const id = uid + "/" + crypto.randomUUID() + ".jpg"; await ok(sb.storage.from("photos").copy(from, id)); return id; },
      // Private links that stop working after a day.
      async links(ids) { const l = await ok(sb.storage.from("photos").createSignedUrls(ids, 86400)); return Object.fromEntries(l.filter(x => x.signedUrl).map(x => [x.path, x.signedUrl])); }
    },

    // Sends photos, dictated text or steps to the read-recipe function, which holds the API key.
    async readRecipe({ images = [], only, english, cats, steps, dictated }, signal) {
      const b64 = blob => new Promise((y, n) => { const f = new FileReader(); f.onload = () => y(f.result.split(",")[1]); f.onerror = n; f.readAsDataURL(blob); });
      const { data } = await sb.auth.getSession();
      if (!data.session) throw { code: "session_expired" };
      let r;
      try {
        r = await fetch(cfg.url + "/functions/v1/read-recipe", {
          method: "POST", signal,
          headers: { apikey: cfg.key, authorization: "Bearer " + data.session.access_token, "content-type": "application/json" },
          body: JSON.stringify({ images: await Promise.all(images.map(b64)), only, english, cats, steps, dictated })
        });
      } catch { throw { code: signal?.aborted ? "cancelled" : "unavailable" }; }
      const out = await r.json().catch(() => null);
      if (!r.ok) throw { code: out?.code && typeof out.code === "string" ? out.code : r.status === 401 ? "session_expired" : "unavailable" };
      return out;
    },

    people: {
      list: () => ok(sb.from("members").select("email,is_admin,scan_limit").order("email")),
      add: e => ok(sb.from("members").insert({ email: e.trim().toLowerCase() })),
      scans: (e, n) => ok(sb.from("members").update({ scan_limit: n }).eq("email", e)),
      remove: e => ok(sb.from("members").delete().eq("email", e))
    }
  };
})();
