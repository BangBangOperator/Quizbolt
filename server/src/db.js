import { createClient } from "@supabase/supabase-js";
import { AppError } from "./errors.js";

// Supabase returns { data, error }; this turns an error into a normal throw (the error handler logs it
// and the browser only sees a generic "server_error").
const must = ({ data, error }) => {
  if (error) throw new Error(error.message);
  return data;
};

// The one database connection. It uses the secret (service-role) key, which bypasses Row Level
// Security, so it must only ever exist on the server. Routes only call the methods below, which is
// also what lets the tests swap in a fake.
export function createDb(config) {
  const client = createClient(config.SUPABASE_URL, config.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // login, refresh and reset use the publishable (anon) key; creating and deleting users uses the secret key
  const anon = config.SUPABASE_ANON_KEY
    ? createClient(config.SUPABASE_URL, config.SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
    : null;
  const needAnon = () => {
    if (!anon) throw new Error("SUPABASE_ANON_KEY is missing in server/.env");
    return anon;
  };
  const toSession = (s) => ({ access_token: s.access_token, refresh_token: s.refresh_token, expires_at: s.expires_at });

  async function ensureProfile(id, name = "") {
    await client.from("profiles").upsert({ id, name }, { onConflict: "id", ignoreDuplicates: true }).then(must); // does nothing if it exists
    return client.from("profiles").select("*").eq("id", id).single().then(must);
  }

  // The category list barely changes, so it is kept for a minute instead of hitting the database on every page load.
  let catalog = null;

  return {
    client,
    // A tiny read, used by /health. Same call shape that `npm run verify` already proved works.
    async ping() {
      const { error } = await client.from("categories").select("slug", { count: "exact", head: true });
      return !error;
    },

    /** [{ slug, name, emoji, color, count }] in display order. (One query reads at most 1000 questions: fine for now.) */
    async listCategories() {
      if (catalog && Date.now() - catalog.at < 60_000) return catalog.rows;
      const [cats, qs] = await Promise.all([
        client.from("categories").select("slug,name,emoji,color").order("sort").then(must),
        client.from("questions").select("category_slug").eq("active", true).then(must),
      ]);
      const counts = {};
      for (const q of qs) counts[q.category_slug] = (counts[q.category_slug] ?? 0) + 1;
      catalog = { at: Date.now(), rows: cats.map((c) => ({ ...c, count: counts[c.slug] ?? 0 })) };
      return catalog.rows;
    },

    /** every active question id, for Quick Play (we pick 10 at random, then load only those) */
    async questionIds() {
      return (await client.from("questions").select("id").eq("active", true).then(must)).map((r) => r.id);
    },
    /** [{ id, category_slug, q, options, why }]; options[0] is the correct answer */
    async questionsByIds(ids) {
      return client.from("questions").select("id,category_slug,q,options,why").in("id", ids).eq("active", true).then(must);
    },
    async questionsByCategory(slug) {
      return client.from("questions").select("id,category_slug,q,options,why").eq("category_slug", slug).eq("active", true).then(must);
    },
    /** [{ id, q, category }]: text only, never answers */
    async searchQuestions(term, limit = 8) {
      const like = `%${term.replace(/[\\%_]/g, "\\$&")}%`; // a typed % or _ is searched literally
      const rows = await client.from("questions").select("id,q,categories!inner(name)").eq("active", true).ilike("q", like).limit(limit).then(must);
      return rows.map((r) => ({ id: r.id, q: r.q, category: r.categories.name }));
    },

    /* ------------------------------------------------------------ accounts */
    /** creates a confirmed user (no email step yet). Throws email_taken. -> user */
    async createUser({ email, password, name }) {
      const { data, error } = await client.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { name } });
      if (error) {
        if (error.code === "email_exists" || /already|registered/i.test(error.message)) {
          throw new AppError("An account with this email already exists. Try signing in.", { code: "email_taken", status: 409 });
        }
        throw new Error(error.message);
      }
      return data.user;
    },
    /** -> { user, session: { access_token, refresh_token, expires_at } }. Throws invalid_credentials. */
    async signIn({ email, password }) {
      const { data, error } = await needAnon().auth.signInWithPassword({ email, password });
      if (error) {
        // same message for "no such account" and "wrong password", so emails can't be probed
        if (error.status === 400 || error.status === 401) throw new AppError("Email or password is incorrect.", { code: "invalid_credentials", status: 401 });
        throw new Error(error.message);
      }
      return { user: data.user, session: toSession(data.session) };
    },
    async refresh(refreshToken) {
      const { data, error } = await needAnon().auth.refreshSession({ refresh_token: refreshToken });
      if (error || !data.session) throw new AppError("Your session has expired. Please sign in again.", { code: "invalid_token", status: 401 });
      return toSession(data.session);
    },
    // redirectTo = the app's /reset-password page (must also be allowed in Supabase > Authentication > URL Configuration)
    async sendReset(email, redirectTo) {
      await needAnon().auth.resetPasswordForEmail(email, redirectTo ? { redirectTo } : undefined);
    },
    /** sets a new password for a signed-in user (the reset link signs them in for a short while) */
    async setPassword(id, password) {
      const { error } = await client.auth.admin.updateUserById(id, { password });
      if (error) {
        // Supabase answers 422 for a weak password or one equal to the old one: show its message
        if (error.status === 422) throw new AppError(error.message, { code: "validation", status: 400 });
        throw new Error(error.message);
      }
    },
    async deleteUser(id) {
      const { error } = await client.auth.admin.deleteUser(id); // profiles, rounds and sessions go with it (on delete cascade)
      if (error) throw new Error(error.message);
    },

    /* ------------------------------------------------------------ progress */
    ensureProfile,
    async updateProfile(id, patch) {
      await client.from("profiles").update(patch).eq("id", id).then(must);
    },
    /** finished rounds, oldest first (the order the frontend history uses) */
    async listRounds(userId, limit = 200) {
      const rows = await client.from("rounds").select("*").eq("user_id", userId).order("created_at", { ascending: false }).limit(limit).then(must);
      return rows.reverse();
    },
    /** Saves a finished round in ONE database transaction (see finish_round in part6.sql).
     *  -> { saved: true, points, capped, rank_before, rank_after, total_points, new_best, new_streak_best }
     *   | { saved: false, points }   when this session was already saved (nothing is paid twice) */
    async finishRound(r) {
      const { data, error } = await client.rpc("finish_round", {
        p_user: r.user_id, p_session: r.session_id, p_day: r.day, p_title: r.title, p_kind: r.kind, p_config: r.config,
        p_difficulty: r.difficulty, p_correct: r.correct, p_total: r.total, p_points: r.points, p_best_streak: r.best_streak,
        p_avg_time: r.avg_time, p_cats: r.cats, p_daily_cap: r.daily_cap,
      });
      if (error) throw new Error(error.message);
      return data;
    },
    /** One call for a whole leaderboard screen (see get_board in part6.sql). */
    async getBoard({ userId, period, key, prevKey, scope }) {
      const { data, error } = await client.rpc("get_board", { p_user: userId, p_period: period, p_key: key, p_prev_key: prevKey, p_scope: scope, p_limit: 50 });
      if (error) throw new Error(error.message);
      return data;
    },
    async resetProgress(userId) {
      await client.from("rounds").delete().eq("user_id", userId).then(must);
      await client.from("scores").delete().eq("user_id", userId).then(must);
      // points_today / points_day are kept on purpose: resetting must not be a way around the daily point limit
      await this.updateProfile(userId, { points: 0, best_points: 0, best_streak: 0, quizzes_today: 0, quizzes_day: null, day_streak: 0, last_play_day: null, unlocked: {} });
    },

    /* ------------------------------------------------------------ friends and rooms */
    /** [{ id, name, points, last_seen }] */
    async listFriends(userId) {
      const links = await client.from("friends").select("friend_id").eq("user_id", userId).then(must);
      if (!links.length) return [];
      return client.from("profiles").select("id,name,points,last_seen").in("id", links.map((l) => l.friend_id)).then(must);
    },
    /** makes two players friends both ways (nothing happens if they already are) */
    async addFriends(a, b) {
      await client.from("friends").upsert([{ user_id: a, friend_id: b }, { user_id: b, friend_id: a }], { onConflict: "user_id,friend_id", ignoreDuplicates: true }).then(must);
    },
    async touchProfile(id) {
      await client.from("profiles").update({ last_seen: new Date().toISOString() }).eq("id", id).then(must);
    },
    /** -> false when that code already exists */
    async createRoom(r) {
      const { error } = await client.from("rooms").insert(r);
      if (error) {
        if (error.code === "23505") return false;
        throw new Error(error.message);
      }
      return true;
    },
    async addRoomMember(code, m) {
      await client.from("room_members").upsert({ room_code: code, ...m }, { onConflict: "room_code,member_key" }).then(must);
    },
    async removeRoomMember(code, key) {
      await client.from("room_members").delete().eq("room_code", code).eq("member_key", key).then(must);
    },
    async deleteRoom(code) {
      await client.from("rooms").delete().eq("code", code).then(must); // members go with it (on delete cascade)
    },
    /** -> { room, members } or null when it does not exist or has expired */
    async loadRoom(code) {
      const room = await client.from("rooms").select("*").eq("code", code).gt("expires_at", new Date().toISOString()).maybeSingle().then(must);
      if (!room) return null;
      const members = await client.from("room_members").select("*").eq("room_code", code).order("joined_at").then(must);
      return { room, members };
    },

    /** sessions hold the answer key and never leave the server */
    async createSession(row) {
      return (await client.from("sessions").insert(row).select("id").single().then(must)).id;
    },
    async getSession(id) {
      return client.from("sessions").select("*").eq("id", id).maybeSingle().then(must);
    },
    async updateSession(id, patch) {
      await client.from("sessions").update(patch).eq("id", id).then(must);
    },
    /** how many rounds this player started since `iso` (a count only: no rows are sent back) */
    async countSessionsSince(userId, iso) {
      const { count, error } = await client.from("sessions").select("id", { count: "exact", head: true }).eq("user_id", userId).gte("started_at", iso);
      if (error) throw new Error(error.message);
      return count ?? 0;
    },
    /** Sessions are only needed while a round is being played, so anything older than a day goes.
     *  This is what keeps the 500 MB free database small. */
    async cleanup() {
      await client.from("sessions").delete().lt("started_at", new Date(Date.now() - 24 * 3_600_000).toISOString()).then(must);
      await client.from("rooms").delete().lt("expires_at", new Date().toISOString()).then(must); // expired rooms
    },
  };
}
