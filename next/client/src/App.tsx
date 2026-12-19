import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { auth, Msg, Session } from "./api";

const STORAGE_KEY = "discore.session";

function loadSession(): Session | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

export default function App() {
  const [session, setSession] = useState<Session | null>(loadSession);
  const [loginNotice, setLoginNotice] = useState("");

  if (!session) {
    return (
      <Login
        notice={loginNotice}
        onDone={(s) => {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
          setLoginNotice("");
          setSession(s);
        }}
      />
    );
  }

  return (
    <Chat
      session={session}
      onLogout={(reason) => {
        localStorage.removeItem(STORAGE_KEY);
        setLoginNotice(reason ?? "");
        setSession(null);
      }}
    />
  );
}

function Login({ onDone, notice }: { onDone: (s: Session) => void; notice: string }) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      onDone(await auth(mode, username, password));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login">
      <form className="login-card" onSubmit={submit}>
        <img src="/favicon.svg" alt="" className="login-logo" />
        <h1>Discore</h1>
        <p className="muted">
          {mode === "login" ? "Войдите, чтобы поговорить с друзьями" : "Создайте аккаунт за пару секунд"}
        </p>
        {notice && <p className="error">{notice}</p>}
        <label>
          Имя пользователя
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
            autoFocus
          />
        </label>
        <label>
          Пароль
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={mode === "login" ? "current-password" : "new-password"}
          />
        </label>
        {error && <p className="error">{error}</p>}
        <button className="primary" disabled={busy}>
          {mode === "login" ? "Войти" : "Создать аккаунт"}
        </button>
        <button
          type="button"
          className="link"
          onClick={() => {
            setMode(mode === "login" ? "register" : "login");
            setError("");
          }}
        >
          {mode === "login" ? "Нет аккаунта? Зарегистрироваться" : "Уже есть аккаунт? Войти"}
        </button>
      </form>
    </div>
  );
}

function Chat({ session, onLogout }: { session: Session; onLogout: (reason?: string) => void }) {
  const [friends, setFriends] = useState<string[]>([]);
  const [online, setOnline] = useState<string[]>([]);
  const [messages, setMessages] = useState<Record<string, Msg[]>>({});
  const [unread, setUnread] = useState<Record<string, number>>({});
  const [current, setCurrent] = useState("general");
  const [text, setText] = useState("");
  const [friendName, setFriendName] = useState("");
  const [notice, setNotice] = useState("");
  const [connected, setConnected] = useState(false);

  const ws = useRef<WebSocket | null>(null);
  const currentRef = useRef(current);
  currentRef.current = current;
  const logoutRef = useRef(onLogout);
  logoutRef.current = onLogout;
  const bottom = useRef<HTMLDivElement>(null);

  const send = useCallback((data: object) => {
    if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(JSON.stringify(data));
  }, []);

  useEffect(() => {
    let closed = false;
    let failures = 0;
    let retry: number | undefined;

    const connect = () => {
      const proto = location.protocol === "https:" ? "wss" : "ws";
      const sock = new WebSocket(`${proto}://${location.host}/ws?token=${encodeURIComponent(session.token)}`);
      ws.current = sock;
      let gotHello = false;

      sock.onmessage = (e) => {
        const m = JSON.parse(e.data);
        switch (m.type) {
          case "hello":
            gotHello = true;
            failures = 0;
            setConnected(true);
            setFriends(m.friends);
            setOnline(m.online);
            sock.send(JSON.stringify({ type: "history", channel: currentRef.current }));
            break;
          case "presence":
            setOnline(m.online);
            break;
          case "friends":
            setFriends(m.friends);
            break;
          case "history":
            setMessages((prev) => ({ ...prev, [m.channel]: m.messages }));
            break;
          case "message":
            setMessages((prev) => {
              const list = prev[m.channel] ?? [];
              if (list.some((x) => x.id === m.message.id)) return prev;
              return { ...prev, [m.channel]: [...list, m.message] };
            });
            if (m.channel !== currentRef.current) {
              setUnread((u) => ({ ...u, [m.channel]: (u[m.channel] ?? 0) + 1 }));
            }
            break;
          case "error":
            setNotice(m.error);
            break;
        }
      };

      sock.onclose = () => {
        setConnected(false);
        if (closed) return;
        if (!gotHello) {
          failures += 1;
          if (failures >= 2) {
            logoutRef.current("Сессия устарела, войдите снова");
            return;
          }
        }
        retry = window.setTimeout(connect, 2000);
      };
    };

    connect();
    const ping = window.setInterval(() => send({ type: "ping" }), 25000);

    return () => {
      closed = true;
      window.clearTimeout(retry);
      window.clearInterval(ping);
      ws.current?.close();
    };
  }, [session.token, send]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [messages[current]?.length, current]);

  const open = (channel: string) => {
    setCurrent(channel);
    setUnread((u) => ({ ...u, [channel]: 0 }));
    setNotice("");
    send({ type: "history", channel });
  };

  const submitMessage = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    send({ type: "send", channel: current, text });
    setText("");
  };

  const submitFriend = (e: FormEvent) => {
    e.preventDefault();
    if (!friendName.trim()) return;
    setNotice("");
    send({ type: "friend_add", name: friendName });
    setFriendName("");
  };

  const dmPartners = Array.from(
    new Set([
      ...friends,
      ...Object.keys(messages)
        .filter((k) => k.startsWith("dm:"))
        .map((k) => k.slice(3)),
    ])
  ).sort();

  const title = current === "general" ? "# общий" : `@ ${current.slice(3)}`;
  const list = messages[current] ?? [];

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <img src="/favicon.svg" alt="" />
          <span>Discore</span>
        </div>

        <nav className="group">
          <h2>Каналы</h2>
          <button className={current === "general" ? "item active" : "item"} onClick={() => open("general")}>
            <span># общий</span>
            {unread["general"] ? <b className="badge">{unread["general"]}</b> : null}
          </button>
        </nav>

        <nav className="group grow">
          <h2>Друзья</h2>
          {dmPartners.length === 0 && <p className="muted small">Добавьте друга по имени, чтобы написать ему</p>}
          {dmPartners.map((name) => {
            const ch = `dm:${name}`;
            return (
              <button key={name} className={current === ch ? "item active" : "item"} onClick={() => open(ch)}>
                <span>
                  <i className={online.includes(name) ? "dot on" : "dot"} />
                  {name}
                </span>
                {unread[ch] ? <b className="badge">{unread[ch]}</b> : null}
              </button>
            );
          })}
          <form className="add-friend" onSubmit={submitFriend}>
            <input
              placeholder="Имя друга"
              value={friendName}
              onChange={(e) => setFriendName(e.target.value)}
            />
            <button>Добавить</button>
          </form>
        </nav>

        <div className="me">
          <span>
            <i className={connected ? "dot on" : "dot"} />
            {session.user}
          </span>
          <button className="link" onClick={() => onLogout()}>
            Выйти
          </button>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <h2>{title}</h2>
          {!connected && <span className="muted small">Подключаемся…</span>}
        </header>

        <div className="messages">
          {list.length === 0 && <p className="muted empty">Здесь пока тихо. Напишите первое сообщение.</p>}
          {list.map((m, i) => {
            const prev = list[i - 1];
            const grouped = prev && prev.from === m.from && m.at - prev.at < 5 * 60 * 1000;
            return (
              <div key={m.id} className={grouped ? "msg grouped" : "msg"}>
                {!grouped && (
                  <div className="meta">
                    <span className={m.from === session.user ? "author me" : "author"}>{m.from}</span>
                    <time>{new Date(m.at).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}</time>
                  </div>
                )}
                <p>{m.text}</p>
              </div>
            );
          })}
          <div ref={bottom} />
        </div>

        {notice && <p className="error notice">{notice}</p>}

        <form className="composer" onSubmit={submitMessage}>
          <input
            placeholder={current === "general" ? "Написать в общий канал" : `Написать ${current.slice(3)}`}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <button className="primary">Отправить</button>
        </form>
      </main>
    </div>
  );
}
