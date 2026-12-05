import { beforeEach, describe, expect, it } from "vitest";
import * as server from "./server";
import { bank } from "./bank";

// a tiny in-memory localStorage so the mock auth can run under node
beforeEach(() => {
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
});

// Learn the right answer text for each question. Options are reshuffled in every session and a
// question can only be graded once per session, so keep trying fresh sessions with option 0.
function answerKey(ids) {
  const key = {};
  for (const id of ids) {
    for (let attempt = 0; attempt < 200 && !key[id]; attempt++) {
      const probe = server.createSession({ kind: "retry", ids: [id] });
      if (server.gradeAnswer({ sessionId: probe.id, questionId: id, picked: 0, timeLeft: 10 }).correct) key[id] = probe.questions[0].options[0];
    }
  }
  return key;
}

describe("question bank", () => {
  it("has at least 20 well-formed questions per category", () => {
    for (const [category, list] of Object.entries(bank)) {
      expect(list.length, category).toBeGreaterThanOrEqual(20);
      for (const item of list) {
        expect(item.options, item.q).toHaveLength(4);
        expect(new Set(item.options).size, item.q).toBe(4);
        expect(item.why, item.q).toBeTruthy();
      }
    }
  });
});

describe("sessions", () => {
  it("never sends answers or explanations to the client", () => {
    const s = server.createSession({ kind: "category", category: "Science" });
    expect(s.questions).toHaveLength(server.QUICK_PLAY_COUNT);
    for (const q of s.questions) expect(Object.keys(q).sort()).toEqual(["category", "id", "options", "q"]);
  });

  it("applies difficulty to time and options", () => {
    const easy = server.createSession({ kind: "category", category: "Math", difficulty: "easy", questionTime: 20 });
    const hard = server.createSession({ kind: "category", category: "Math", difficulty: "hard", questionTime: 20 });
    expect(easy.timeLimit).toBe(30);
    expect(easy.questions[0].options).toHaveLength(3);
    expect(hard.timeLimit).toBe(12);
    expect(hard.questions[0].options).toHaveLength(4);
  });

  it("rejects unknown categories and empty retries", () => {
    expect(() => server.createSession({ kind: "category", category: "Nope" })).toThrow();
    expect(() => server.createSession({ kind: "retry", ids: [] })).toThrow();
  });

  it("grades with a growing streak bonus that resets on a miss, and is idempotent", () => {
    const s = server.createSession({ kind: "category", category: "Math", difficulty: "medium", questionTime: 20 });
    const key = answerKey(s.questions.map((q) => q.id));
    const grades = s.questions.slice(0, 5).map((q, i) => {
      const right = q.options.indexOf(key[q.id]);
      const picked = i === 3 ? (right + 1) % q.options.length : right;
      return server.gradeAnswer({ sessionId: s.id, questionId: q.id, picked, timeLeft: 20 });
    });
    expect(grades.map((g) => g.streakBonus)).toEqual([0, 20, 40, 0, 0]);
    expect(grades.map((g) => g.streak)).toEqual([1, 2, 3, 0, 1]);
    expect(grades[3].earned).toBe(0);
    expect(grades[0].explanation).toBeTruthy();
    const again = server.gradeAnswer({ sessionId: s.id, questionId: s.questions[0].id, picked: 0, timeLeft: 0 });
    expect(again).toEqual(grades[0]);
  });

  it("pays more on hard and less on easy", () => {
    const earn = (difficulty) => {
      const s = server.createSession({ kind: "category", category: "Math", difficulty, questionTime: 20 });
      const q = s.questions[0];
      const key = answerKey([q.id]);
      return server.gradeAnswer({ sessionId: s.id, questionId: q.id, picked: q.options.indexOf(key[q.id]), timeLeft: s.timeLimit }).earned;
    };
    expect(earn("hard")).toBeGreaterThan(earn("medium"));
    expect(earn("medium")).toBeGreaterThan(earn("easy"));
  });
});

describe("search", () => {
  it("finds questions by text without leaking answers", () => {
    const hits = server.searchQuestions({ term: "capital" });
    expect(hits.length).toBeGreaterThan(0);
    for (const h of hits) expect(Object.keys(h).sort()).toEqual(["category", "id", "q"]);
    expect(server.searchQuestions({ term: "x" })).toEqual([]);
  });
});

describe("auth (mock)", () => {
  it("signs up, logs in, rejects duplicates and bad input", () => {
    expect(() => server.signUp({ name: "", email: "a@b.co", password: "12345678" })).toThrow();
    expect(() => server.signUp({ name: "Ana", email: "nope", password: "12345678" })).toThrow();
    expect(() => server.signUp({ name: "Ana", email: "a@b.co", password: "short" })).toThrow();
    expect(server.signUp({ name: "Ana", email: "A@b.co", password: "12345678" }).user.email).toBe("a@b.co");
    expect(() => server.signUp({ name: "Ana", email: "a@b.co", password: "12345678" })).toThrow(/already exists/);
    expect(server.logIn({ email: "a@b.co", password: "12345678" }).user.name).toBe("Ana");
    expect(() => server.logIn({ email: "a@b.co", password: "wrong" })).toThrow(/incorrect/);
    server.deleteAccount({ email: "a@b.co" });
    expect(() => server.logIn({ email: "a@b.co", password: "12345678" })).toThrow();
  });
});

describe("rooms (mock)", () => {
  it("creates, joins and rejects unknown codes", () => {
    const room = server.createRoom({ kind: "category", category: "Science", difficulty: "hard" }, { name: "Ana", initials: "A" });
    expect(room.code).toMatch(/^[A-Z2-9]{5}$/);
    expect(server.getRoom({ code: room.code.toLowerCase() }).config.difficulty).toBe("hard");
    expect(() => server.joinRoom({ code: "ZZZZZ" }, { name: "Ana", initials: "A" })).toThrow();
    expect(server.joinRoom({ code: "quiz1" }, { name: "Ana", initials: "A" }).members.some((m) => m.id === "me")).toBe(true);
  });
});
