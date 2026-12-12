import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Icon } from "@/components/Icon";
import DifficultyPicker, { DIFFICULTY_OPTIONS } from "@/components/DifficultyPicker";
import EmptyState from "@/components/EmptyState";
import ErrorState from "@/components/ErrorState";
import { RowsSkeleton } from "@/components/Skeleton";
import { useApp } from "@/context/AppContext";
import { useCatalog } from "@/context/CatalogContext";
import { useToast } from "@/context/ToastContext";
import { createRoom, getFriends, getRoom, inviteFriend, joinRoom, leaveRoom, startMatch, isLive } from "@/api";
import { useAsync } from "@/hooks/useAsync";
import RoomMatch from "@/pages/RoomMatch";

const CODE_RE = /^[A-Z0-9]{5}$/;

export default function Friends() {
  const { code } = useParams();
  return code ? <RoomView key={code} code={code.toUpperCase()} /> : <RoomHome />;
}

/* ------------------------------------------------------- create / join */

function RoomHome() {
  const { name, initials, prefs } = useApp();
  const { categories } = useCatalog();
  const navigate = useNavigate();
  const toast = useToast();
  const [topic, setTopic] = useState("quick");
  const [joinCode, setJoinCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [joinError, setJoinError] = useState("");
  const friends = useAsync(() => getFriends(), []);

  async function create() {
    setBusy(true);
    try {
      const config = topic === "quick" ? { kind: "quick" } : { kind: "category", category: topic };
      const room = await createRoom({ ...config, difficulty: prefs.difficulty }, { name, initials });
      navigate(`/friends/${room.code}`);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function join(e) {
    e.preventDefault();
    const clean = joinCode.trim().toUpperCase();
    if (!CODE_RE.test(clean)) return setJoinError("Room codes have 5 letters or numbers.");
    setBusy(true);
    setJoinError("");
    try {
      const room = await joinRoom(clean, { name, initials });
      navigate(`/friends/${room.code}`);
    } catch (err) {
      setJoinError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="content lb-page">
      <section className="welcome">
        <div>
          <p className="eyebrow">TOGETHER</p>
          <h1>Play with friends</h1>
          <p className="subtitle">Create a room, share the code, and start the same quiz together.</p>
        </div>
      </section>

      <div className="set-grid">
        <section className="set-card">
          <p className="eyebrow">HOST</p>
          <h2>Create a room</h2>
          <div className="set-body room-form">
            <div className="field">
              <label htmlFor="room-topic">Topic</label>
              <select id="room-topic" className="select" value={topic} onChange={(e) => setTopic(e.target.value)}>
                <option value="quick">Quick Play (mixed)</option>
                {categories.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.emoji} {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Difficulty</label>
              <DifficultyPicker />
            </div>
            <button className="primary-btn" onClick={create} disabled={busy}>
              {busy ? "Working…" : "Create room"} <Icon name="arrow" size={18} />
            </button>
          </div>
        </section>

        <section className="set-card">
          <p className="eyebrow">GUEST</p>
          <h2>Join with a code</h2>
          <form className="set-body field" onSubmit={join} noValidate>
            <label htmlFor="join-code">Room code</label>
            <div className="field-row">
              <input id="join-code" value={joinCode} onChange={(e) => { setJoinCode(e.target.value.toUpperCase()); setJoinError(""); }} maxLength={5} placeholder="QUIZ1" autoComplete="off" autoCapitalize="characters" aria-invalid={Boolean(joinError)} aria-describedby="join-hint" className="code-input" />
              <button className="primary-btn" type="submit" disabled={busy || joinCode.length < 5}>
                Join
              </button>
            </div>
            <p id="join-hint" className={`field-hint${joinError ? " error" : ""}`} role={joinError ? "alert" : undefined}>
              {joinError || (isLive ? "Ask the host for the code." : "Try QUIZ1 to join Noah's demo room.")}
            </p>
          </form>
        </section>
      </div>

      <section className="set-card">
        <p className="eyebrow">YOUR CIRCLE</p>
        <h2>Friends</h2>
        <FriendList state={friends} />
      </section>
    </div>
  );
}

function FriendList({ state, onInvite, invited = [] }) {
  const { data, error, loading, reload } = state;
  if (loading && !data) return <RowsSkeleton count={3} />;
  if (error && !data) return <ErrorState title="Couldn't load your friends" error={error} onRetry={reload} />;
  if (!data?.length) return <EmptyState emoji="👋" title="No friends yet" text="Friends you add will show up here." />;
  return (
    <div className="review-list friend-list">
      {data.map((f) => (
        <div className="review-row" key={f.id}>
          <span className="avatar" style={{ backgroundColor: f.color }}>{f.initials}</span>
          <span className="review-copy">
            <strong>{f.name}</strong>
            <small>
              <span className={`dot ${f.online ? "on" : ""}`} aria-hidden="true" /> {f.online ? "Online" : "Offline"} · Level {f.level}
            </small>
          </span>
          {onInvite && (
            <button className="secondary-btn small" disabled={invited.includes(f.id)} onClick={() => onInvite(f)}>
              {invited.includes(f.id) ? "Invited" : "Invite"}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

/* ----------------------------------------------------------- the lobby */

function RoomView({ code }) {
  const { name, initials } = useApp();
  const navigate = useNavigate();
  const toast = useToast();
  const [room, setRoom] = useState(null);
  const [error, setError] = useState(null);
  const [invited, setInvited] = useState([]);
  const friends = useAsync(() => getFriends(), []);
  const left = useRef(false);
  const [starting, setStarting] = useState(false);
  const [dismissed, setDismissed] = useState(null); // a finished match you have closed

  const load = useCallback(async () => {
    if (left.current) return;
    try {
      const next = await getRoom(code);
      if (!left.current) setRoom(next);
      setError(null);
    } catch (err) {
      setError(err);
    }
  }, [code]);

  // refresh every second, so joins, the start and answers show up on every screen
  useEffect(() => {
    load();
    const id = setInterval(load, 1000);
    return () => clearInterval(id);
  }, [load]);

  // arriving by link on a fresh page: make sure you are in the room
  useEffect(() => {
    joinRoom(code, { name, initials }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  async function invite(friend) {
    try {
      await inviteFriend(code, friend.id);
      setInvited((l) => [...l, friend.id]);
      toast.success(`Invited ${friend.name.split(" ")[0]}`);
      load();
    } catch (err) {
      toast.error(err.message);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      toast.success("Room code copied");
    } catch {
      toast.error("Couldn't copy. Select the code and copy it manually.");
    }
  }

  async function start() {
    setStarting(true);
    try {
      setRoom(await startMatch(code));
    } catch (err) {
      toast.error(err.message);
    } finally {
      setStarting(false);
    }
  }

  async function leave() {
    left.current = true;
    await leaveRoom(code).catch(() => {});
    navigate("/friends", { replace: true });
  }

  if (error && (!room || error.code === "not_found")) {
    return (
      <div className="content lb-page">
        <ErrorState title="Room not found" error={error} onRetry={load}>
          <button className="secondary-btn" onClick={() => navigate("/friends", { replace: true })}>
            Back
          </button>
        </ErrorState>
      </div>
    );
  }
  if (!room) {
    return (
      <div className="content lb-page" aria-busy="true">
        <RowsSkeleton count={3} />
      </div>
    );
  }

  if (room.match && room.match.id !== dismissed) {
    return <RoomMatch key={room.match.id} match={room.match} config={room.config} onClose={() => setDismissed(room.match.id)} onLeave={leave} />;
  }

  const level = DIFFICULTY_OPTIONS.find((o) => o.id === room.config.difficulty)?.label ?? "Medium";
  const topic = room.config.kind === "quick" ? "Quick Play" : room.config.category;

  return (
    <div className="content lb-page">
      <section className="welcome">
        <div>
          <p className="eyebrow">ROOM</p>
          <h1>{topic} · {level}</h1>
          <p className="subtitle">Hosted by {room.host}. {room.members.length < 2 ? "Waiting for another player to join…" : room.isHost ? "Start when everyone is in." : "Waiting for the host to start."}</p>
        </div>
        <button className="room-code" onClick={copy} aria-label={`Room code ${code.split("").join(" ")}. Press to copy`}>
          <small>CODE</small>
          <strong>{code}</strong>
          <span>Copy</span>
        </button>
      </section>

      <div className="set-grid">
        <section className="set-card">
          <p className="eyebrow">IN THE ROOM · {room.members.length}</p>
          <h2>Players</h2>
          <div className="review-list" aria-live="polite">
            {room.members.map((m) => (
              <div className="review-row" key={m.id}>
                <span className={`avatar ${(m.isMe || m.id === "me") ? "avatar-j" : ""}`} style={m.color ? { backgroundColor: m.color } : undefined}>
                  {(m.isMe || m.id === "me") ? initials : m.initials}
                </span>
                <span className="review-copy">
                  <strong>{(m.isMe || m.id === "me") ? `${name} (you)` : m.name}</strong>
                  <small>{m.name === room.host ? "Host" : "Ready"}</small>
                </span>
              </div>
            ))}
          </div>
          <div className="room-actions">
            {room.isHost && (
              <button className="primary-btn" onClick={start} disabled={starting || room.members.length < 2}>
                {room.members.length < 2 ? "Need 2 players" : starting ? "Starting…" : "Start quiz"} <Icon name="arrow" size={18} />
              </button>
            )}
            <button className="secondary-btn" onClick={leave}>
              Leave room
            </button>
          </div>
        </section>

        <section className="set-card">
          <p className="eyebrow">INVITE</p>
          <h2>Friends</h2>
          <FriendList state={friends} onInvite={invite} invited={invited} />
        </section>
      </div>
    </div>
  );
}
