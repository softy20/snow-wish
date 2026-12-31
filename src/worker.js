import { DurableObject } from "cloudflare:workers";

const json = (body, status = 200) =>
  Response.json(body, { status, headers: { "cache-control": "no-store" } });

const LINK = /https?:|www\./i;
// 욕설. public/index.html의 BAD와 똑같이 맞춘다. 띄어 쓴 '혹시 발표' 같은 말은 걸리지 않게 한다
const BAD=/씨[^가-힣\s]*[발빨팔]|(^|[^가-힣])(시[^가-힣\s]*[발빨](?!점|역|택시)|[씨시]\s+발(?![가-힣]))|개시발|병[^가-힣\s]*신(?![경년])|지[^가-힣\s]*랄|좆|씹[새할년]|[개이저]새[^가-힣\s]*끼|새끼[야들]|미친[년놈]|창녀|니[애에]미|느금마|엠창|뒤져라|죽여버|섹스|[ㅅㅆ][^가-힣ㄱ-ㅣ\s]*ㅂ|ㅂ[^가-힣ㄱ-ㅣ\s]*ㅅ|ㅈㄹ|ㄱㅅㄲ|\b(fuck|shit|bitch|nigg)/i;
const rude = (t) => BAD.test(t.normalize("NFC").replace(/\p{Cf}/gu, ""));
const RUDE = "쓸 수 없는 말이 들어 있어요. 다른 말로 바꿔 주세요.";
const num = (v, a, b) => (typeof v !== "object" && Number.isFinite(+v) ? Math.min(b, Math.max(a, +v)) : a);
const sayOf = (v) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");

// 눈사람: 자리(u, v), 크기(b, h), 생김새(hat, c1, c2), 하는 말(say)
async function snowmen(req, env, wall, id) {
  let key = "";
  try { key = decodeURIComponent(req.headers.get("x-key") || ""); } catch {}
  if (req.method === "DELETE" && id) {
    const admin = !!env.ADMIN_KEY && key === env.ADMIN_KEY;
    return (await wall.removeMan(id, key, admin)) ? json({ ok: true }) : json({ error: "지울 수 없어요." }, 403);
  }
  if (!["POST", "PATCH"].includes(req.method) || (req.method === "PATCH") !== !!id)
    return json({ error: "잘못된 요청이에요." }, 405);
  if (!(req.headers.get("content-type") || "").includes("application/json"))
    return json({ error: "잘못된 요청이에요." }, 415);
  const d = await req.json().catch(() => null);
  if (!d || typeof d !== "object") return json({ error: "잘못된 요청이에요." }, 400);
  const say = sayOf(d.say);
  if (say.length > 60) return json({ error: "60자까지 쓸 수 있어요." }, 400);
  if (LINK.test(say)) return json({ error: "링크는 보낼 수 없어요." }, 400);
  if (rude(say)) return json({ error: RUDE }, 400);
  const ip = "man " + (req.headers.get("cf-connecting-ip") || "local");
  if (!(await wall.allow(ip, 12))) return json({ error: "조금 천천히 해 주세요. 1분 뒤에 다시 할 수 있어요." }, 429);
  if (id) return (await wall.sayMan(id, key, say)) ? json({ ok: true }) : json({ error: "내가 만든 눈사람만 말하게 할 수 있어요." }, 403);
  return json(await wall.addMan({ u: num(d.u, 0, 1), v: num(d.v, 0, 1), b: num(d.b, 12, 46), h: num(d.h, 8, 46),
    hat: num(d.hat, 0, 4) | 0, c1: num(d.c1, 0, 5) | 0, c2: num(d.c2, 0, 5) | 0 }, say), 201);
}

// 사진: 앱 안 브라우저에서 저장하거나 브라우저로 넘길 때만 10분 동안 맡아 둔다. 주소를 아는 사람만 볼 수 있다
async function photo(req, wall, id) {
  if (req.method === "GET" && id) {
    const b = await wall.getPhoto(id);
    if (!b) return json({ error: "사진 보관 시간이 지났어요." }, 404);
    const dl = new URL(req.url).searchParams.has("dl");
    return new Response(b, { headers: { "content-type": "image/png", "cache-control": "no-store", "x-content-type-options": "nosniff",
      "x-robots-tag": "noindex", "content-disposition": (dl ? "attachment" : "inline") + '; filename="2027-wish.png"' } });
  }
  if (req.method !== "POST" || id) return json({ error: "잘못된 요청이에요." }, 405);
  if (+(req.headers.get("content-length") || 0) > 4e6) return json({ error: "사진이 너무 커요." }, 413);
  const b = await req.arrayBuffer(), h = new Uint8Array(b, 0, Math.min(8, b.byteLength));
  if (b.byteLength > 4e6) return json({ error: "사진이 너무 커요." }, 413);
  if ([137, 80, 78, 71, 13, 10, 26, 10].some((v, i) => h[i] !== v)) return json({ error: "사진만 맡길 수 있어요." }, 400);
  const r = await wall.putPhoto(b, req.headers.get("cf-connecting-ip") || "local");
  return r ? json({ id: r }, 201) : json({ error: "조금 천천히 찍어 주세요. 1분 뒤에 다시 할 수 있어요." }, 429);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const wall = env.WALL.get(env.WALL.idFromName("2027"));
    const man = url.pathname.match(/^\/api\/snowmen(?:\/([a-z0-9-]+))?$/);
    if (man) return snowmen(req, env, wall, man[1]);
    const pic = url.pathname.match(/^\/api\/photo(?:\/([a-z0-9-]+))?$/);
    if (pic) return photo(req, wall, pic[1]);
    const m = url.pathname.match(/^\/api\/wishes(?:\/([a-z0-9-]+))?$/);
    if (!m) return json({ error: "없는 주소예요." }, 404);

    if (req.method === "GET" && !m[1]) return json(await wall.list());

    if (req.method === "POST" && !m[1]) {
      if (!(req.headers.get("content-type") || "").includes("application/json"))
        return json({ error: "잘못된 요청이에요." }, 415);
      const body = await req.json().catch(() => null);
      const t = typeof body?.t === "string" ? body.t.replace(/\s+/g, " ").trim() : "";
      const to = ["me", "you", "all"].includes(body?.to) ? body.to : "all";
      if (!t.replace(/[\s\p{C}\u115f\u1160\u2800\u3164\uffa0]/gu, "") || t.length > 60) return json({ error: "1자부터 60자까지 쓸 수 있어요." }, 400);
      if (/https?:|www\./i.test(t)) return json({ error: "링크는 보낼 수 없어요." }, 400);
      if (rude(t)) return json({ error: RUDE }, 400);
      // IP는 도배 방지용으로 메모리에서만 잠깐 쓰고 저장하지 않는다.
      const r = await wall.add(t, to, req.headers.get("cf-connecting-ip") || "local");
      return r ? json(r, 201) : json({ error: "조금 천천히 보내 주세요. 1분 뒤에 다시 쓸 수 있어요." }, 429);
    }

    if (req.method === "DELETE" && m[1]) {
      let key = "";
      try { key = decodeURIComponent(req.headers.get("x-key") || ""); } catch {}
      const admin = !!env.ADMIN_KEY && key === env.ADMIN_KEY;
      return (await wall.remove(m[1], key, admin)) ? json({ ok: true }) : json({ error: "지울 수 없어요." }, 403);
    }
    return json({ error: "잘못된 요청이에요." }, 405);
  },
};

export class Wall extends DurableObject {
  recent = new Map();
  cache = null;
  constructor(ctx, env) {
    super(ctx, env);
    ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS wishes (n INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE, t TEXT, dest TEXT, key TEXT)"
    );
    ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS snowmen (n INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE, look TEXT, say TEXT, key TEXT)"
    );
  }
  // 한 줄에 2MB까지만 들어가서 1MB씩 나눠 담고, 10분이 지나면 지운다
  putPhoto(buf, ip) {
    if (!this.allow("photo " + ip, 6)) return null;
    const sql = this.ctx.storage.sql, id = crypto.randomUUID(), now = Date.now();
    sql.exec("CREATE TABLE IF NOT EXISTS photos (id TEXT, i INTEGER, at INTEGER, data BLOB, PRIMARY KEY (id, i))");
    sql.exec("DELETE FROM photos WHERE at < ?", now - 6e5);
    if (sql.exec("SELECT COUNT(DISTINCT id) AS n FROM photos").one().n >= 100) return null;
    for (let i = 0; i * 1e6 < buf.byteLength; i++) sql.exec("INSERT INTO photos VALUES (?, ?, ?, ?)", id, i, now, buf.slice(i * 1e6, (i + 1) * 1e6));
    this.ctx.storage.setAlarm(now + 61e4);
    return id;
  }
  getPhoto(id) {
    try {
      const a = this.ctx.storage.sql.exec("SELECT data FROM photos WHERE id = ? AND at > ? ORDER BY i", id, Date.now() - 6e5).toArray();
      if (!a.length) return null;
      const out = new Uint8Array(a.reduce((n, r) => n + r.data.byteLength, 0));
      let at = 0;
      for (const r of a) { out.set(new Uint8Array(r.data), at); at += r.data.byteLength; }
      return out.buffer;
    } catch { return null; }
  }
  alarm() {
    this.ctx.storage.sql.exec("DELETE FROM photos WHERE at < ?", Date.now() - 6e5);
  }
  list() {
    // 목록은 메모리에 두고, 글이 바뀔 때만 다시 읽는다 (무료 한도 절약)
    return this.cache ??= { wishes: this.ctx.storage.sql.exec("SELECT id, t, dest AS 'to' FROM wishes ORDER BY n DESC LIMIT 300").toArray(),
      men: this.ctx.storage.sql.exec("SELECT id, look, say FROM snowmen ORDER BY n DESC LIMIT 40").toArray()
        .map((r) => ({ ...JSON.parse(r.look), id: r.id, say: r.say })) };
  }
  allow(who, max) {
    if (who.includes(":")) who = who.split(":").slice(0, 4).join(":"); // IPv6는 같은 회선끼리 묶는다
    const now = Date.now();
    for (const [k, v] of this.recent) if (now - v.at(-1) > 60000) this.recent.delete(k);
    const hits = (this.recent.get(who) || []).filter((x) => now - x < 60000);
    if (hits.length >= max) return false;
    this.recent.set(who, [...hits, now]);
    return true;
  }
  addMan(look, say) {
    const id = crypto.randomUUID(), key = crypto.randomUUID();
    this.cache = null;
    this.ctx.storage.sql.exec("INSERT INTO snowmen (id, look, say, key) VALUES (?, ?, ?, ?)", id, JSON.stringify(look), say, key);
    return { id, key };
  }
  ownsMan(id, key, admin) {
    const row = this.ctx.storage.sql.exec("SELECT key FROM snowmen WHERE id = ?", id).toArray()[0];
    return !!row && (admin || row.key === key);
  }
  sayMan(id, key, say) {
    if (!this.ownsMan(id, key, false)) return false;
    this.cache = null;
    this.ctx.storage.sql.exec("UPDATE snowmen SET say = ? WHERE id = ?", say, id);
    return true;
  }
  removeMan(id, key, admin) {
    if (!this.ownsMan(id, key, admin)) return false;
    this.cache = null;
    this.ctx.storage.sql.exec("DELETE FROM snowmen WHERE id = ?", id);
    return true;
  }
  add(t, to, ip) {
    if (!this.allow(ip, 6)) return null;
    const id = crypto.randomUUID(), key = crypto.randomUUID();
    this.cache = null;
    this.ctx.storage.sql.exec("INSERT INTO wishes (id, t, dest, key) VALUES (?, ?, ?, ?)", id, t, to, key);
    return { id, key };
  }
  remove(id, key, admin) {
    const row = this.ctx.storage.sql.exec("SELECT key FROM wishes WHERE id = ?", id).toArray()[0];
    if (!row || !(admin || row.key === key)) return false;
    this.cache = null;
    this.ctx.storage.sql.exec("DELETE FROM wishes WHERE id = ?", id);
    return true;
  }
}
