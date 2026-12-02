// Wunny accounts API: sign-up, log-in, saved progress, contact messages and the admin tools.
// The storage object is passed in so this file can run against Netlify Blobs or a test store.
import crypto from "node:crypto";

export const ADMINS = ["vincilo", "janisleung"];
const USERNAME = /^[a-z]{2,32}$/;
const SESSION_DAYS = 180;
const MAX_FAILS = 8;
const LOCK_MINUTES = 10;

const json = (status, data) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

const scrypt = (password, salt) =>
  new Promise((resolve, reject) =>
    crypto.scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 }, (err, key) => (err ? reject(err) : resolve(key)))
  );

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt);
  return { salt: salt.toString("base64"), hash: key.toString("base64") };
}

async function checkPassword(password, user) {
  const key = await scrypt(password, Buffer.from(user.salt, "base64"));
  const stored = Buffer.from(user.hash, "base64");
  return stored.length === key.length && crypto.timingSafeEqual(stored, key);
}

const isAdmin = (name) => ADMINS.includes(name);
const publicUser = (u) => ({ username: u.username, admin: isAdmin(u.username), ...(u.pending ? { pending: true } : {}) });

// Fake, joke or offensive names are refused outright: no account is made.
const BLOCKED_NAME_PARTS = ["torture","murder","killer","kills","killing","suicide","terror","nazis","hitler","rapist","raping","porno","sexy","fuck","bullshit","shitty","bitch","cunt","penis","vagina","nigg","faggot","retard","slut","whore","hentai","boobs","poop","fart","kkk","pedo","molest","incest","cocaine","deez","nuts","balls","dildo","horny","jizz","wank","twat","bastard","damn","satan","devil","demon","death","dead","blood","stab","shoot","bomb","jihad","slave","racist","fake","anon","nobody","noname","unknown","asdf","qwerty","test","admin","guest","username","password","wunny","raccoon","lol","lmao","haha","hehe","bruh","sigma","skibidi","rizz","gyat","ohio","mewing","poggers","yeet","noob","troll","idiot","stupid","dumb","loser","sucks","ugly","fatass","hacker","spam","demo","sample","example","janedoe","johndoe","firstname","lastname","epic","legend","queen","batman","superman","spiderman","pikachu","sonic","naruto","goku","shrek","barbie","awesome","angry"];
export const blockedName = (name) => BLOCKED_NAME_PARTS.find(w => name.includes(w)) || null;

// Gibberish check for new usernames (first + last name as one word).
// It only flags: a flagged name still gets an account, but waits for an admin to accept it,
// so rare real names are never turned away by the filter alone.
const KEY_RUNS = ["qwertyuiop", "asdfghjkl", "zxcvbnm", "abcdefghijklmnopqrstuvwxyz"];
const ODD_PAIRS = /jq|qj|qx|xq|qz|zq|xj|jx|zx|xz|vq|qv|fq|qf|jz|zj|vx|xv|qg|gq|qk|kq|qw|wq|qy|yq|vj|jv|fj|jf|pq|qp|zj|bx|xb|cj|jc|gx|xg|kx|xk|mx|xm|qc|cq|vw|wv|kz|zk|fv|vf/;
export function gibberishReasons(name) {
  const why = [];
  const vowels = (name.match(/[aeiouy]/g) || []).length;
  if (name.length < 3) why.push("too short");
  if (!vowels) why.push("no vowels");
  else if (name.length >= 6 && vowels / name.length < 0.2) why.push("very few vowels");
  else if (name.length >= 6 && vowels / name.length > 0.8) why.push("almost all vowels");
  if (/[^aeiouy]{6,}/.test(name)) why.push("long run of consonants");
  if (/(.)\1\1/.test(name)) why.push("same letter 3 times in a row");
  if (/(.{2,4})\1\1/.test(name)) why.push("repeating pattern");
  if (ODD_PAIRS.test(name)) why.push("unusual letter pairs");
  for (const row of KEY_RUNS)
    for (let i = 0; i + 4 <= row.length; i++) {
      const bit = row.slice(i, i + 4);
      if (name.includes(bit) || name.includes([...bit].reverse().join(""))) { why.push("keyboard or alphabet run"); i = row.length; }
    }
  if (name.length >= 8 && new Set(name).size / name.length < 0.35) why.push("too few different letters");
  return [...new Set(why)];
}

// Progress is the app's own save object; keep it a plain object of sensible size.
function cleanProgress(p) {
  if (!p || typeof p !== "object" || Array.isArray(p)) return null;
  const text = JSON.stringify(p);
  if (text.length > 50000) return null;
  return JSON.parse(text);
}

async function readBody(req) {
  try {
    return await req.json();
  } catch {
    return {};
  }
}

// Natural Cantonese voices (Microsoft Azure Speech). Turned on by the AZURE_SPEECH_KEY and AZURE_SPEECH_REGION settings.
const VOICES = { hiugaai: "zh-HK-HiuGaaiNeural", hiumaan: "zh-HK-HiuMaanNeural", wanlung: "zh-HK-WanLungNeural" };
const RATES = { normal: "0%", calm: "-15%", slow: "-35%" };
const escXml = (t) => t.replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]);
const audio = (buf) =>
  new Response(buf, { status: 200, headers: { "content-type": "audio/mpeg", "cache-control": "public, max-age=31536000, immutable" } });

// Passwords for the bonus lesson and the group rooms are kept as fingerprints (hashes), never as plain text.
// To change one, set BONUS_PASSWORD or DEMO_ROOM_PASSWORD in the site's environment settings on Netlify.
const fingerprint = (t) => crypto.createHash("sha256").update("wunny|" + String(t).trim().toLowerCase()).digest("hex");
const BONUS_HASH = "9b1103eb50f81edd656b26f3baa16b23de30ea3f6e072af8b2e4c7de16cdd5a3";
const ROOMS = { demo: "256568f57b3368297b8c27dd5a5a38269427071a9a1f45004f2aac936dab76bb" };
const ROOM_SEEN_MS = 40000;
const sameHash = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

// The bonus lesson lives here, not in the page, so nobody can read it before they unlock it.
const BONUS_LESSON = {
  t: "Street talk",
  g: "Six rude words you'll hear on every Hong Kong street.",
  tip: "Learn these so you understand them. Be careful saying them: 屌 and 仆街 are strong, so keep them away from teachers, parents and bosses.",
  w: [
    ["痴線", "ci1 sin3", "crazy / you're nuts", "你痴線㗎？", "nei5 ci1 sin3 gaa4?", "Are you crazy?"],
    ["收皮", "sau1 pei4", "get lost / shut it", "收皮啦你！", "sau1 pei4 laa1 nei5!", "Oh, get lost!"],
    ["廢柴", "fai3 caai4", "useless person / loser", "佢真係廢柴。", "keoi5 zan1 hai6 fai3 caai4.", "He's such a loser."],
    ["頂你個肺", "ding2 nei5 go3 fai3", "damn you (literally: push your lung)", "頂你個肺，又遲到！", "ding2 nei5 go3 fai3, jau6 ci4 dou3!", "Damn it, late again!"],
    ["仆街", "puk1 gaai1", "damn! / jerk (literally: fall on the street)", "仆街，我冇錢！", "puk1 gaai1, ngo5 mou5 cin2!", "Damn, I have no money!"],
    ["屌", "diu2", "the F-word", "屌，好凍呀！", "diu2, hou2 dung3 aa3!", "F***, it's so cold!"],
  ],
};

export function makeHandler(store, getEnv = () => undefined) {
  const bonusOK = (pw) => sameHash(fingerprint(pw), getEnv("BONUS_PASSWORD") ? fingerprint(getEnv("BONUS_PASSWORD")) : BONUS_HASH);
  const roomOK = (room, pw) => {
    if (!Object.hasOwn(ROOMS, room)) return false;
    const want = room === "demo" && getEnv("DEMO_ROOM_PASSWORD") ? fingerprint(getEnv("DEMO_ROOM_PASSWORD")) : ROOMS[room];
    return sameHash(fingerprint(pw), want);
  };
  // Demo guests: a short-lived pass, no account. Passes and scoreboard spots older than GUEST_HOURS are cleared.
  const GUEST_HOURS = 6;
  const guestKey = (token) => "guests/" + token;
  async function guestFrom(req) {
    const m = (req.headers.get("authorization") || "").match(/^Bearer ([A-Za-z0-9_-]{20,100})$/);
    if (!m) return null;
    const g = await store.get(guestKey(m[1]), { type: "json" });
    if (!g) return null;
    if (Date.now() - g.created > GUEST_HOURS * 36e5) { await store.delete(guestKey(m[1])); return null; }
    return { ...g, token: m[1] };
  }
  const memberKey = (room, name) => `rooms/${room}/${name}`;
  // Everyone seen in the room in the last 40 seconds, best score first.
  async function roster(room) {
    const { blobs } = await store.list({ prefix: `rooms/${room}/` });
    const raw = await Promise.all(blobs.map((x) => store.get(x.key, { type: "json" })));
    const now = Date.now();
    // Guests who closed the tab without leaving: remove their name after 10 minutes away.
    await Promise.all(blobs.filter((x, i) => x.key.includes("/guest-") && (!raw[i] || now - raw[i].at > 600000)).map((x) => store.delete(x.key)));
    return raw
      .map((m, i) => m && { ...m, id: blobs[i].key.split("/").pop() })
      .filter(Boolean)
      .filter((m) => now - m.at < ROOM_SEEN_MS)
      .sort((a, b) => b.score - a.score || a.joined - b.joined)
      .slice(0, 60)
      .map((m) => ({ username: m.username, score: m.score, speed: m.speed, round: m.round, ...(m.guest ? { id: m.id } : {}) }));
  }
  const num = (v, max) => Math.max(0, Math.min(max, Math.floor(Number(v) || 0)));

  const voicesOn = () => Boolean(getEnv("AZURE_SPEECH_KEY") && getEnv("AZURE_SPEECH_REGION"));

  async function speech(url) {
    if (!voicesOn()) return json(503, { error: "Wunny voices aren't switched on yet." });
    const voice = VOICES[url.searchParams.get("voice")];
    const rate = RATES[url.searchParams.get("rate")] || RATES.normal;
    const text = (url.searchParams.get("text") || "").trim();
    // Only short Cantonese course text: keeps the voice service from being used for anything else.
    if (!voice || !text || text.length > 120 || !/[\u3400-\u9fff]/.test(text) || (text.match(/[A-Za-z]/g) || []).length > 16)
      return json(400, { error: "That can't be spoken." });
    const key = "tts/" + crypto.createHash("sha256").update(`${voice}|${rate}|${text}`).digest("hex");
    const cached = await store.get(key, { type: "arrayBuffer" });
    if (cached) return audio(cached);
    const ssml = `<speak version="1.0" xml:lang="zh-HK"><voice name="${voice}"><prosody rate="${rate}">${escXml(text)}</prosody></voice></speak>`;
    const r = await fetch(`https://${getEnv("AZURE_SPEECH_REGION")}.tts.speech.microsoft.com/cognitiveservices/v1`, {
      method: "POST",
      headers: {
        "Ocp-Apim-Subscription-Key": getEnv("AZURE_SPEECH_KEY"),
        "Content-Type": "application/ssml+xml",
        "X-Microsoft-OutputFormat": "audio-24khz-48kbitrate-mono-mp3",
        "User-Agent": "wunny",
      },
      body: ssml,
    });
    if (!r.ok) {
      console.error("speech service", r.status, await r.text().catch(() => ""));
      return json(502, { error: "The voice service didn't answer." });
    }
    const buf = await r.arrayBuffer();
    await store.set(key, buf);
    return audio(buf);
  }

  const userKey = (name) => "users/" + name;
  const sessionKey = (token) => "sessions/" + token;
  const getUser = (name) => store.get(userKey(name), { type: "json" });
  const putUser = (u) => store.setJSON(userKey(u.username), u);

  async function newSession(username) {
    const token = crypto.randomBytes(32).toString("base64url");
    await store.setJSON(sessionKey(token), { username, created: Date.now() });
    return token;
  }

  async function authenticate(req) {
    const m = (req.headers.get("authorization") || "").match(/^Bearer ([A-Za-z0-9_-]{20,100})$/);
    if (!m) return null;
    const session = await store.get(sessionKey(m[1]), { type: "json" });
    if (!session) return null;
    if (Date.now() - session.created > SESSION_DAYS * 864e5) {
      await store.delete(sessionKey(m[1]));
      return null;
    }
    const user = await getUser(session.username);
    return user ? { user, token: m[1] } : null;
  }

  return async function handle(req) {
    const path = new URL(req.url).pathname.replace(/^\/api/, "").replace(/\/+$/, "");
    const method = req.method;
    try {
      if (path === "/health") return json(200, { ok: true, voices: voicesOn() });
      if (path === "/tts" && method === "GET") return speech(new URL(req.url));

      if (path === "/signup" && method === "POST") {
        const b = await readBody(req);
        const username = String(b.username || "");
        const password = String(b.password || "");
        if (!USERNAME.test(username))
          return json(400, { error: "Usernames use lowercase English letters only, with no spaces. Example: janedoe." });
        if (password.length < 8 || password.length > 200)
          return json(400, { error: "Your password needs at least 8 characters." });
        if (blockedName(username))
          return json(400, { error: "That doesn't look like a real first and last name. Wunny only makes accounts for real names." });
        if (await getUser(username))
          return json(409, { error: "That username is already taken. If it's yours, log in instead." });
        const now = Date.now();
        const user = {
          username,
          ...(await hashPassword(password)),
          created: now,
          lastSeen: now,
          progress: cleanProgress(b.progress),
          fails: 0,
          lockUntil: 0,
        };
        const why = gibberishReasons(username);
        if (why.length) user.pending = true;
        await putUser(user);
        await store.delete("declined/" + username);
        if (why.length) {
          const id = now + "-" + crypto.randomBytes(4).toString("hex");
          await store.setJSON("messages/" + id, {
            id, kind: "verify", name: "Name check", username, reasons: why, created: now,
            message: `${username} signed up, but the name was flagged as possible gibberish (${why.join(", ")}). Accept it if it's a real name, or decline it.`,
          });
        }
        const token = await newSession(username);
        return json(201, { token, user: publicUser(user), progress: user.progress, epoch: 0 });
      }

      // "Join the demo" on the sign-up / log-in screen: no account. Demo learners type a name for the
      // scoreboard and the room password. Nothing is kept: the guest pass and scoreboard spot are deleted
      // when they leave, and anything left behind is cleared after a few hours.
      if (path === "/demo" && method === "POST") {
        const b = await readBody(req);
        const name = String(b.name || "").trim().replace(/\s+/g, " ");
        if (!/^[A-Za-z][A-Za-z '-]{0,23}$/.test(name))
          return json(400, { error: "Type your first name using English letters, like Jane." });
        if (blockedName(name.toLowerCase().replace(/[^a-z]/g, "")))
          return json(400, { error: "Please use your real first name. It shows on the room scoreboard." });
        if (!roomOK("demo", String(b.password || ""))) {
          await new Promise((r) => setTimeout(r, 600));
          return json(403, { error: "That's not the demo password. Ask the Wunny team for it." });
        }
        const token = crypto.randomBytes(32).toString("base64url");
        const id = "guest-" + crypto.randomBytes(6).toString("hex");
        const now = Date.now();
        await store.setJSON(guestKey(token), { id, name, room: "demo", created: now });
        await store.setJSON(memberKey("demo", id), { username: name, guest: true, score: 0, speed: 0, round: 1, joined: now, at: now });
        return json(200, { guest: token, me: id, name, room: "demo", roster: await roster("demo") });
      }

      // Demo guests can only keep their scoreboard spot up to date and leave.
      if ((path === "/group/ping" || path === "/group/leave") && method === "POST") {
        const g = await guestFrom(req);
        if (g) {
          const b = await readBody(req);
          const room = String(b.room || "");
          if (room !== g.room) return json(403, { error: "That room has closed." });
          if (path === "/group/leave") {
            await store.delete(memberKey(room, g.id));
            await store.delete(guestKey(g.token));
            return json(200, { ok: true });
          }
          const mine = await store.get(memberKey(room, g.id), { type: "json" });
          if (!mine) return json(401, { error: "Your demo session ended. Join the demo again." });
          Object.assign(mine, { score: num(b.score, 100000), speed: num(b.speed, 1000), round: num(b.round, 100000) || 1, at: Date.now() });
          await store.setJSON(memberKey(room, g.id), mine);
          return json(200, { ok: true, roster: await roster(room) });
        }
      }

      if (path === "/login" && method === "POST") {
        const b = await readBody(req);
        const username = String(b.username || "").trim().toLowerCase();
        const password = String(b.password || "");
        const user = USERNAME.test(username) ? await getUser(username) : null;
        if (user && user.lockUntil > Date.now())
          return json(429, { error: `Too many tries. Wait ${LOCK_MINUTES} minutes, then try again.` });
        if (!user || !(await checkPassword(password, user))) {
          if (user) {
            user.fails = (user.fails || 0) + 1;
            if (user.fails >= MAX_FAILS) {
              user.fails = 0;
              user.lockUntil = Date.now() + LOCK_MINUTES * 60e3;
            }
            await putUser(user);
          }
          return json(401, { error: "That username and password don't match. Check the spelling and try again." });
        }
        user.fails = 0;
        user.lockUntil = 0;
        user.lastSeen = Date.now();
        await putUser(user);
        const token = await newSession(username);
        return json(200, { token, user: publicUser(user), progress: user.progress, epoch: user.epoch || 0 });
      }

      if (path === "/contact" && method === "POST") {
        const b = await readBody(req);
        if (b.website) return json(200, { ok: true }); // filled only by spam bots
        const name = String(b.name || "").trim().slice(0, 80);
        const email = String(b.email || "").trim().slice(0, 120);
        const message = String(b.message || "").trim();
        if (!message || message.length < 5) return json(400, { error: "Write a message before you send it." });
        if (message.length > 2000) return json(400, { error: "Keep your message under 2,000 characters." });
        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json(400, { error: "That email address doesn't look right." });
        const sender = await authenticate(req);
        const id = Date.now() + "-" + crypto.randomBytes(4).toString("hex");
        await store.setJSON("messages/" + id, { id, name, email, message, username: sender ? sender.user.username : null, created: Date.now() });
        return json(200, { ok: true });
      }

      // "Forgot your password?" on the log-in screen: tells the admins, without saying whether the account exists.
      if (path === "/forgot" && method === "POST") {
        const b = await readBody(req);
        if (b.website) return json(200, { ok: true });
        const username = String(b.username || "").trim().toLowerCase();
        const reach = String(b.reach || "").trim().slice(0, 120);
        if (!USERNAME.test(username)) return json(400, { error: "Type the username you signed up with: lowercase letters only, like janedoe." });
        const { blobs } = await store.list({ prefix: "messages/" });
        const recent = Date.now() - 10 * 60e3;
        for (const x of blobs) {
          const t = Number(x.key.slice(9).split("-")[0]);
          if (t > recent) { const m = await store.get(x.key, { type: "json" }); if (m && m.kind === "password" && m.username === username) return json(200, { ok: true }); }
        }
        const exists = !!(await getUser(username));
        const id = Date.now() + "-" + crypto.randomBytes(4).toString("hex");
        await store.setJSON("messages/" + id, {
          id, kind: "password", name: "Password help", username, reach, exists,
          message: `${username} forgot their password and asked for a reset.${reach ? " Reach them at: " + reach : ""}`,
          created: Date.now(),
        });
        return json(200, { ok: true });
      }

      const auth = await authenticate(req);
      if (!auth) {
        const m = (req.headers.get("authorization") || "").match(/^Bearer ([A-Za-z0-9_-]{20,100})$/);
        const s = m && (await store.get(sessionKey(m[1]), { type: "json" }));
        if (s && (await store.get("declined/" + s.username, { type: "json" }))) {
          await store.delete(sessionKey(m[1]));
          return json(401, { declined: true, error: "The Wunny team couldn't verify that name, so the account was removed. Sign up again with your real first and last name, or reach us on the Contact page." });
        }
        return json(401, { error: "Please log in again." });
      }
      const me = auth.user;
      // Flagged names wait here until an admin accepts them.
      if (me.pending && !["/me", "/logout"].includes(path))
        return json(403, { pending: true, error: "Your name is waiting for the Wunny team to verify it." });

      if (path === "/me" && method === "GET") {
        me.lastSeen = Date.now();
        await putUser(me);
        return json(200, { user: publicUser(me), progress: me.progress, epoch: me.epoch || 0 });
      }

      if (path === "/progress" && method === "PUT") {
        const b = await readBody(req);
        const progress = cleanProgress(b.progress);
        if (!progress) return json(400, { error: "Your progress couldn't be saved." });
        if ((Number(b.epoch) || 0) < (me.epoch || 0))
          return json(409, { error: "Your progress was reset.", progress: me.progress, epoch: me.epoch });
        me.progress = progress;
        me.lastSeen = Date.now();
        await putUser(me);
        return json(200, { ok: true });
      }

      if (path === "/bonus" && method === "POST") {
        const b = await readBody(req);
        if (!bonusOK(String(b.password || ""))) return json(403, { error: "That's not the password. Ask the Wunny team for it." });
        return json(200, { lesson: BONUS_LESSON });
      }

      // Group sessions: a room keeps each player's name and score for as long as they're playing.
      if (path === "/group/join" && method === "POST") {
        const b = await readBody(req);
        const room = String(b.room || "").trim().toLowerCase();
        if (!Object.hasOwn(ROOMS, room)) return json(404, { error: "There's no room with that name. The open room is called demo." });
        if (!roomOK(room, String(b.password || ""))) return json(403, { error: "That's not the room password." });
        const now = Date.now();
        await store.setJSON(memberKey(room, me.username), { username: me.username, score: 0, speed: 0, round: 1, joined: now, at: now });
        return json(200, { ok: true, room, roster: await roster(room) });
      }
      if (path === "/group/ping" && method === "POST") {
        const b = await readBody(req);
        const room = String(b.room || "");
        if (!Object.hasOwn(ROOMS, room)) return json(404, { error: "That room has closed." });
        const mine = await store.get(memberKey(room, me.username), { type: "json" });
        if (!mine) return json(403, { error: "Join the room first." });
        Object.assign(mine, { score: num(b.score, 100000), speed: num(b.speed, 1000), round: num(b.round, 100000) || 1, at: Date.now() });
        await store.setJSON(memberKey(room, me.username), mine);
        return json(200, { ok: true, roster: await roster(room) });
      }
      if (path === "/group/leave" && method === "POST") {
        const b = await readBody(req);
        const room = String(b.room || "");
        if (Object.hasOwn(ROOMS, room)) await store.delete(memberKey(room, me.username));
        return json(200, { ok: true });
      }

      if (path === "/logout" && method === "POST") {
        await store.delete(sessionKey(auth.token));
        return json(200, { ok: true });
      }

      if (path.startsWith("/admin/")) {
        if (!isAdmin(me.username)) return json(403, { error: "Only Wunny admins can see this." });

        if (path === "/admin/learners" && method === "GET") {
          const { blobs } = await store.list({ prefix: "users/" });
          const users = (await Promise.all(blobs.map((x) => store.get(x.key, { type: "json" })))).filter(Boolean);
          return json(200, {
            learners: users.map((u) => ({
              username: u.username,
              admin: isAdmin(u.username),
              created: u.created,
              lastSeen: u.lastSeen,
              pending: !!u.pending,
              progress: u.progress || null,
            })),
          });
        }

        if (path === "/admin/reset-progress" && method === "POST") {
          const b = await readBody(req);
          const name = String(b.username || "");
          const target = USERNAME.test(name) ? await getUser(name) : null;
          if (!target) return json(404, { error: "There's no learner with that username." });
          target.progress = null;
          target.epoch = (target.epoch || 0) + 1;
          await putUser(target);
          return json(200, { ok: true });
        }

        if (path === "/admin/delete-user" && method === "POST") {
          const b = await readBody(req);
          const name = String(b.username || "");
          if (isAdmin(name)) return json(403, { error: "Admin accounts can't be deleted here." });
          const target = USERNAME.test(name) ? await getUser(name) : null;
          if (!target) return json(404, { error: "There's no learner with that username." });
          await store.delete(userKey(name));
          return json(200, { ok: true });
        }

        // Accept or decline a name flagged as possible gibberish.
        if (path === "/admin/verify" && method === "POST") {
          const b = await readBody(req);
          const name = String(b.username || "");
          const target = USERNAME.test(name) ? await getUser(name) : null;
          if (!target) return json(404, { error: "There's no learner with that username." });
          if (b.accept) {
            delete target.pending;
            await putUser(target);
          } else {
            if (isAdmin(name)) return json(403, { error: "Admin accounts can't be declined." });
            await store.delete(userKey(name));
            await store.setJSON("declined/" + name, { at: Date.now() });
          }
          const { blobs } = await store.list({ prefix: "messages/" });
          for (const x of blobs) {
            const m = await store.get(x.key, { type: "json" });
            if (m && m.kind === "verify" && m.username === name) await store.delete(x.key);
          }
          return json(200, { ok: true });
        }

        if (path === "/admin/messages" && method === "GET") {
          const { blobs } = await store.list({ prefix: "messages/" });
          const msgs = (await Promise.all(blobs.map((x) => store.get(x.key, { type: "json" })))).filter(Boolean);
          msgs.sort((a, b) => b.created - a.created);
          return json(200, { messages: msgs });
        }

        if (path === "/admin/messages/delete" && method === "POST") {
          const b = await readBody(req);
          const id = String(b.id || "");
          if (!/^\d+-[0-9a-f]{8}$/.test(id)) return json(400, { error: "That message couldn't be found." });
          await store.delete("messages/" + id);
          return json(200, { ok: true });
        }

        if (path === "/admin/reset" && method === "POST") {
          const b = await readBody(req);
          const name = String(b.username || "");
          const password = String(b.password || "");
          if (password.length < 8) return json(400, { error: "The new password needs at least 8 characters." });
          const target = USERNAME.test(name) ? await getUser(name) : null;
          if (!target) return json(404, { error: "There's no learner with that username." });
          Object.assign(target, await hashPassword(password), { fails: 0, lockUntil: 0 });
          await putUser(target);
          return json(200, { ok: true });
        }
      }

      return json(404, { error: "Not found." });
    } catch (err) {
      console.error(err);
      return json(500, { error: "Something went wrong on our side. Try again in a moment." });
    }
  };
}
