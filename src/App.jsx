
import React, { useEffect, useRef, useState } from "react";
import {
  MessageCircle, Send, LogOut, UserPlus, Search,
  MoreVertical, Paperclip, Check, CheckCheck,
  ArrowLeft, Copy, Plus, LockKeyhole, Settings, Mail
} from "lucide-react";
import { supabase } from "./supabase";

const shortTime = (value) =>
  new Date(value).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });

const initials = (name = "M") =>
  name.trim().slice(0, 1).toUpperCase();

const usernameEmail = (value) =>
  `${value.trim().toLowerCase()}@mychat.invalid`;

export default function App() {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);

  const [authMode, setAuthMode] = useState("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");

  const [emailToAdd, setEmailToAdd] = useState("");
  const [showSettings, setShowSettings] = useState(false);

  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const [profile, setProfile] = useState(null);
  const [chats, setChats] = useState([]);
  const [activeChat, setActiveChat] = useState(null);
  const [messages, setMessages] = useState([]);

  const [draft, setDraft] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [partnerCode, setPartnerCode] = useState("");
  const [showInvite, setShowInvite] = useState(false);

  const [partnerTyping, setPartnerTyping] = useState(false);
  const [online, setOnline] = useState(false);

  const bottomRef = useRef(null);
  const typingTimer = useRef(null);
  const typingChannelRef = useRef(null);

  // Restore existing login session
  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    let mounted = true;

    supabase.auth.getSession().then(({ data, error }) => {
      if (!mounted) return;

      if (error) setNotice(error.message);

      setSession(data?.session || null);
      setLoading(false);
    });

    const { data: listener } =
      supabase.auth.onAuthStateChange((_event, nextSession) => {
        if (!mounted) return;

        setSession(nextSession);
        setLoading(false);
      });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  // Load profile and chats after login
  useEffect(() => {
    if (!session?.user) {
      setProfile(null);
      setChats([]);
      setActiveChat(null);
      setMessages([]);
      return;
    }

    loadProfileAndChats();
  }, [session?.user?.id]);

  async function loadProfileAndChats() {
    if (!session?.user) return;

    const user = session.user;

    const { data: p, error } = await supabase
      .from("profiles")
      .select("*")
      .eq("id", user.id)
      .maybeSingle();

    if (error) {
      setNotice(error.message);
      return;
    }

    if (!p) {
      const { data: created, error: createError } =
        await supabase
          .from("profiles")
          .insert({
            id: user.id,
            display_name:
              user.user_metadata?.display_name ||
              user.email?.split("@")[0] ||
              "MyChat User",
          })
          .select()
          .single();

      if (createError) {
        setNotice(createError.message);
        return;
      }

      setProfile(created);
    } else {
      setProfile(p);
    }

    await loadChats();
  }

  async function loadChats() {
    if (!session?.user) return;

    const { data, error } = await supabase
      .from("conversation_members")
      .select(`
        conversation_id,
        conversations (
          id,
          created_at,
          conversation_members (
            user_id,
            profiles (
              id,
              display_name,
              avatar_url
            )
          )
        )
      `)
      .eq("user_id", session.user.id);

    if (error) {
      setNotice(error.message);
      return;
    }

    const mapped = (data || [])
      .map((row) => {
        const c = row.conversations;

        const members = Array.isArray(c?.conversation_members)
          ? c.conversation_members
          : [];

        const other = members.find(
          (m) => m.user_id !== session.user.id
        )?.profiles;

        return c
          ? {
              id: c.id,
              other: other || { display_name: "MyChat User" },
              created_at: c.created_at,
            }
          : null;
      })
      .filter(Boolean);

    setChats(mapped);

    setActiveChat((current) =>
      current
        ? mapped.find((c) => c.id === current.id) || null
        : null
    );
  }

  // Load messages and realtime subscription
  useEffect(() => {
    if (!activeChat || !session) {
      setMessages([]);
      setOnline(false);
      setPartnerTyping(false);
      return;
    }

    let alive = true;

    const loadMessages = async () => {
      const { data, error } = await supabase
        .from("messages")
        .select("*")
        .eq("conversation_id", activeChat.id)
        .order("created_at", { ascending: false })
        .limit(100);

      if (!alive) return;

      if (error) {
        setNotice(error.message);
        return;
      }

      setMessages((data || []).slice().reverse());   // newest 100, oldest first

      await supabase
        .from("messages")
        .update({ read_at: new Date().toISOString() })
        .eq("conversation_id", activeChat.id)
        .neq("sender_id", session.user.id)
        .is("read_at", null);
    };

    let subscribedOnce = false;
    loadMessages();
    const onBack = () => { if (document.visibilityState === "visible") loadMessages(); };
    document.addEventListener("visibilitychange", onBack);
    window.addEventListener("online", onBack);

    const channel = supabase
      .channel("chat-" + activeChat.id)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `conversation_id=eq.${activeChat.id}`,
        },
        (payload) => {
          setMessages((prev) =>
            prev.some((m) => m.id === payload.new.id)
              ? prev.map((m) => (m.id === payload.new.id ? payload.new : m))
              : [...prev, payload.new]
          );

          if (payload.new.sender_id !== session.user.id) {
            supabase
              .from("messages")
              .update({ read_at: new Date().toISOString() })
              .eq("id", payload.new.id);
          }
        }
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "messages",
          filter: `conversation_id=eq.${activeChat.id}`,
        },
        (payload) => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === payload.new.id ? payload.new : m
            )
          );
        }
      )
      .on("presence", { event: "sync" }, () => {
        const state = channel.presenceState();

        setOnline(
          Object.values(state)
            .flat()
            .some((p) => p.user_id !== session.user.id)
        );
      })
      .on("broadcast", { event: "typing" }, ({ payload }) => {
        if (payload.user_id !== session.user.id) {
          setPartnerTyping(!!payload.typing);
        }
      })
      .subscribe(async (status) => {
        if (status === "SUBSCRIBED") {
          typingChannelRef.current = channel;
          if (subscribedOnce) loadMessages();   // reconnected: fill in anything missed
          subscribedOnce = true;
          await channel.track({
            user_id: session.user.id,
          });
        }
      });

    return () => {
      alive = false;
      typingChannelRef.current = null;
      document.removeEventListener("visibilitychange", onBack);
      window.removeEventListener("online", onBack);
      supabase.removeChannel(channel);
    };
  }, [activeChat?.id, session?.user?.id]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({
      behavior: "smooth",
    });
  }, [messages]);

  // Username authentication using Edge Function
  async function authenticate(e) {
    e.preventDefault();
    setBusy(true);
    setNotice("");

    const typed = username.trim().toLowerCase();
    const isEmail = typed.includes("@");
    const cleanUsername = typed;

    try {
      if (!isEmail && !/^[a-z0-9_]{3,24}$/.test(cleanUsername)) {
        throw new Error("নাম ৩-২৪ অক্ষরের হতে হবে: ইংরেজি ছোট হাতের অক্ষর, সংখ্যা ও _ ব্যবহার করুন, অথবা ইমেইল দিন।");
      }
      if (password.length < 6) {
        throw new Error("পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।");
      }

      if (authMode === "signup") {
        if (isEmail) throw new Error("প্রথমে শুধু নাম দিয়ে অ্যাকাউন্ট খুলুন; ইমেইল পরে যোগ করতে পারবেন।");
        const { data, error } = await supabase.functions.invoke("username-auth", {
          body: { action: "signup", username: cleanUsername, display_name: displayName.trim() || cleanUsername, password },
        });
        if (error || !data?.success) {
          let msg = data?.error;
          try { msg = msg || (await error?.context?.json())?.error; } catch (_) {}
          throw new Error(msg || error?.message || "অ্যাকাউন্ট খোলা যায়নি।");
        }
      }

      // Log in straight from the phone: Supabase then rate-limits each person by their own IP.
      const { error: sessionError } = await supabase.auth.signInWithPassword({
        email: isEmail ? cleanUsername : `${cleanUsername}@mychat.invalid`,
        password,
      });
      if (sessionError) {
        throw new Error(sessionError.status === 429 ? "অনেকবার চেষ্টা হয়েছে, কিছুক্ষণ পরে আবার চেষ্টা করুন।" : "নাম/ইমেইল অথবা পাসওয়ার্ড ভুল।");
      }

      setPassword("");
      setUsername(cleanUsername);

      setNotice(
        action === "signup"
          ? "অ্যাকাউন্ট তৈরি হয়েছে। MyChat-এ স্বাগতম!"
          : "সফলভাবে লগইন হয়েছে।"
      );
    } catch (err) {
      console.error("Authentication error:", err);
      setNotice(
        err.message || "অ্যাকাউন্টে প্রবেশ করা যায়নি।"
      );
    } finally {
      setBusy(false);
    }
  }

  // Email upgrade
  async function upgradeWithEmail(e) {
    e.preventDefault();
    setBusy(true);
    setNotice("");

    try {
      const cleanEmail = emailToAdd.trim().toLowerCase();

      if (!cleanEmail) {
        throw new Error("ইমেইল ঠিকানা লিখো।");
      }

      if (
        !session?.user?.email?.endsWith("@mychat.invalid")
      ) {
        throw new Error(
          "এই অ্যাকাউন্টে ইমেইল পরিবর্তন করা যাচ্ছে না।"
        );
      }

      const { error } = await supabase.auth.updateUser({
        email: cleanEmail,
      });

      if (error) throw error;

      setNotice(
        "ইমেইলে verification link পাঠানো হয়েছে। লিংক নিশ্চিত করার আগে Username দিয়ে লগইন করার ব্যবস্থা সচল রাখো।"
      );
    } catch (err) {
      setNotice(err.message);
    } finally {
      setBusy(false);
    }
  }

  // Create invite code
  async function createInvite() {
    setBusy(true);
    setNotice("");

    const { data, error } = await supabase.rpc(
      "create_chat_invite"
    );

    if (error) {
      setNotice(error.message);
    } else {
      setInviteCode(data);
      setShowInvite(true);
    }

    setBusy(false);
  }

  // Accept friend's invite
  async function acceptInvite(e) {
    e.preventDefault();
    setBusy(true);
    setNotice("");

    try {
      const { data: conversationId, error } =
        await supabase.rpc("accept_chat_invite", {
          p_code: partnerCode.trim().toUpperCase(),
        });

      if (error) throw error;

      const { data: row, error: rowError } =
        await supabase
          .from("conversations")
          .select(`
            id,
            created_at,
            conversation_members (
              user_id,
              profiles (
                display_name,
                avatar_url
              )
            )
          `)
          .eq("id", conversationId)
          .single();

      if (rowError) throw rowError;

      const members = row.conversation_members || [];

      const other = members.find(
        (m) => m.user_id !== session.user.id
      )?.profiles;

      const chat = {
        id: row.id,
        other: other || { display_name: "MyChat User" },
        created_at: row.created_at,
      };

      setChats((prev) => [
        chat,
        ...prev.filter((c) => c.id !== chat.id),
      ]);

      setActiveChat(chat);
      setNotice("বন্ধুকে যুক্ত করা হয়েছে।");
      setPartnerCode("");
      setInviteCode("");
      setShowInvite(false);
    } catch (err) {
      setNotice(err.message);
    } finally {
      setBusy(false);
    }
  }

  // Send message
  async function sendMessage(e) {
    e.preventDefault();

    const body = draft.trim();

    if (!body || !activeChat || !session) return;

    setDraft("");

    // Show the message instantly; the client-made id lets the realtime echo replace it.
    const id = crypto.randomUUID();
    setMessages((prev) => [
      ...prev,
      { id, conversation_id: activeChat.id, sender_id: session.user.id, body, created_at: new Date().toISOString(), read_at: null, pending: true },
    ]);

    const { error } = await supabase
      .from("messages")
      .insert({
        id,
        conversation_id: activeChat.id,
        sender_id: session.user.id,
        body,
      });

    if (error) {
      setMessages((prev) => prev.filter((m) => m.id !== id));
      setDraft(body);
      setNotice(error.message);
    } else {
      setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, pending: false } : m)));
    }
  }

  // Typing indicator
  function updateDraft(value) {
    setDraft(value);

    if (!activeChat || !session) return;

    if (typingChannelRef.current) {
      typingChannelRef.current.send({
        type: "broadcast",
        event: "typing",
        payload: {
          user_id: session.user.id,
          typing: true,
        },
      });
    }

    clearTimeout(typingTimer.current);

    typingTimer.current = setTimeout(() => {
      if (typingChannelRef.current) {
        typingChannelRef.current.send({
          type: "broadcast",
          event: "typing",
          payload: {
            user_id: session.user.id,
            typing: false,
          },
        });
      }
    }, 900);
  }

  // Logout
  async function logout() {
    setBusy(true);

    const { error } = await supabase.auth.signOut();

    if (error) {
      setNotice(error.message);
    } else {
      setActiveChat(null);
      setMessages([]);
      setChats([]);
      setProfile(null);
      setNotice("");
    }

    setBusy(false);
  }

  if (!supabase) return <SetupScreen />;

  if (loading) {
    return (
      <div className="center">
        <div className="spinner" />
        MyChat লোড হচ্ছে...
      </div>
    );
  }

  // Login and signup page
  if (!session) {
    return (
      <div className="auth-page">
        <div className="auth-card">
          <div className="brand-mark">
            <MessageCircle size={30} />
          </div>

          <h1>MyChat</h1>

          <p className="muted">
            ব্যক্তিগত চ্যাট, বন্ধুদের সঙ্গে আলাদা কথোপকথন
          </p>

          <div className="tabs">
            <button
              className={
                authMode === "login" ? "selected" : ""
              }
              onClick={() => setAuthMode("login")}
            >
              লগইন
            </button>

            <button
              className={
                authMode === "signup" ? "selected" : ""
              }
              onClick={() => setAuthMode("signup")}
            >
              নতুন অ্যাকাউন্ট
            </button>
          </div>

          <form onSubmit={authenticate} className="stack">
            {authMode === "signup" && (
              <label>
                তোমার নাম
                <input
                  value={displayName}
                  onChange={(e) =>
                    setDisplayName(e.target.value)
                  }
                  placeholder="যে নামে বন্ধুরা দেখবে"
                />
              </label>
            )}

            <label>
              ইউজারনেম
              <input
                autoComplete="username"
                required
                minLength="3"
                maxLength="24"
                value={username}
                onChange={(e) =>
                  setUsername(e.target.value.toLowerCase())
                }
                placeholder="যেমন: mahady_01"
              />
            </label>

            <small className="muted">
              ইংরেজি অক্ষর, সংখ্যা ও _ ব্যবহার করো।
            </small>

            <label>
              পাসওয়ার্ড
              <input
                autoComplete={
                  authMode === "signup"
                    ? "new-password"
                    : "current-password"
                }
                type="password"
                minLength="6"
                required
                value={password}
                onChange={(e) =>
                  setPassword(e.target.value)
                }
                placeholder="কমপক্ষে ৬ অক্ষর"
              />
            </label>

            <button className="primary" disabled={busy}>
              {busy
                ? "অপেক্ষা করুন..."
                : authMode === "login"
                ? "লগইন"
                : "নতুন অ্যাকাউন্ট তৈরি"}
            </button>
          </form>

          {notice && (
            <div className="notice">{notice}</div>
          )}

          <div className="secure">
            <LockKeyhole size={14} />
            নিরাপদ ব্যক্তিগত চ্যাট
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <aside
        className={`sidebar ${
          activeChat ? "hide-mobile" : ""
        }`}
      >
        <header className="side-header">
          <div className="mini-brand">
            <MessageCircle size={22} />
            <b>MyChat</b>
          </div>

          <div className="header-actions">
            <button
              title="সেটিংস"
              onClick={() => setShowSettings(true)}
            >
              <Settings size={19} />
            </button>

            <button
              title="নতুন ইনভাইট"
              onClick={createInvite}
              disabled={busy}
            >
              <UserPlus size={19} />
            </button>

            <button
              title="লগআউট"
              onClick={logout}
              disabled={busy}
            >
              <LogOut size={19} />
            </button>
          </div>
        </header>

        <div className="profile-strip">
          <div className="avatar">
            {initials(profile?.display_name || "M")}
          </div>

          <div>
            <b>{profile?.display_name || "MyChat User"}</b>
            <small>
              {session.user.email?.endsWith(
                "@mychat.invalid"
              )
                ? "অস্থায়ী অ্যাকাউন্ট"
                : "ইমেইল যুক্ত অ্যাকাউন্ট"}
            </small>
          </div>
        </div>

        <div className="search-box">
          <Search size={17} />
          <span>চ্যাট খুঁজুন</span>
        </div>

        <div className="section-label">চ্যাট</div>

        {chats.length === 0 ? (
          <div className="empty-list">
            <MessageCircle size={34} />
            <b>এখনো কোনো চ্যাট নেই</b>
            <p>
              ইনভাইট তৈরি করে বন্ধুকে যুক্ত করো, অথবা
              বন্ধুর কোড গ্রহণ করো।
            </p>
          </div>
        ) : (
          chats.map((chat) => (
            <button
              key={chat.id}
              className={`chat-row ${
                activeChat?.id === chat.id ? "active" : ""
              }`}
              onClick={() => setActiveChat(chat)}
            >
              <div className="avatar">
                {initials(chat.other.display_name)}
              </div>

              <div className="chat-row-text">
                <b>{chat.other.display_name}</b>
                <small>ব্যক্তিগত চ্যাট</small>
              </div>
            </button>
          ))
        )}

        <div className="sidebar-bottom">
          <button
            className="outline wide"
            onClick={() => setShowInvite(true)}
          >
            <Plus size={17} />
            ইনভাইট কোড ব্যবহার
          </button>
        </div>
      </aside>

      <main
        className={`chat-panel ${
          !activeChat ? "no-chat" : ""
        } ${activeChat ? "show-mobile" : ""}`}
      >
        {activeChat ? (
          <>
            <header className="chat-header">
              <button
                className="back-btn"
                onClick={() => setActiveChat(null)}
              >
                <ArrowLeft />
              </button>

              <div className="avatar">
                {initials(activeChat.other.display_name)}
              </div>

              <div className="chat-title">
                <b>{activeChat.other.display_name}</b>
                <small>
                  {partnerTyping
                    ? "টাইপ করছেন..."
                    : online
                    ? "অনলাইন"
                    : "ব্যক্তিগত চ্যাট"}
                </small>
              </div>

              <button className="icon-btn">
                <MoreVertical />
              </button>
            </header>

            <div className="messages-area">
              <div className="encryption-note">
                <LockKeyhole size={13} />
                এই কথোপকথনটি শুধু এই চ্যাটের সদস্যদের জন্য।
              </div>

              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`message ${
                    m.sender_id === session.user.id
                      ? "mine"
                      : "theirs"
                  }`}
                >
                  <div className="bubble">
                    {m.body}

                    <div className="message-meta">
                      <span>{shortTime(m.created_at)}</span>

                      {m.sender_id === session.user.id &&
                        (m.read_at ? (
                          <CheckCheck
                            size={15}
                            className="seen"
                          />
                        ) : (
                          <Check size={15} />
                        ))}
                    </div>
                  </div>
                </div>
              ))}

              {partnerTyping && (
                <div className="typing-bubble">
                  টাইপ করছেন...
                </div>
              )}

              <div ref={bottomRef} />
            </div>

            <form
              className="composer"
              onSubmit={sendMessage}
            >
              <button
                type="button"
                className="icon-btn"
                title="ফাইল পাঠানো (পরবর্তী ধাপে)"
              >
                <Paperclip />
              </button>

              <input
                value={draft}
                onChange={(e) =>
                  updateDraft(e.target.value)
                }
                placeholder="মেসেজ লিখুন..."
              />

              <button
                className="send-btn"
                disabled={!draft.trim()}
              >
                <Send size={19} />
              </button>
            </form>
          </>
        ) : (
          <div className="welcome">
            <div className="welcome-icon">
              <MessageCircle size={54} />
            </div>

            <h2>MyChat-এ স্বাগতম</h2>

            <p>
              নতুন বন্ধুকে যুক্ত করতে ইনভাইট কোড তৈরি
              করো অথবা বন্ধুর দেওয়া কোড ব্যবহার করো।
              প্রত্যেক বন্ধুর সঙ্গে আলাদা চ্যাট থাকবে।
            </p>

            <div className="welcome-actions">
              <button
                className="primary"
                onClick={createInvite}
              >
                <UserPlus size={17} />
                ইনভাইট তৈরি
              </button>

              <button
                className="outline"
                onClick={() => setShowInvite(true)}
              >
                কোড ব্যবহার
              </button>
            </div>
          </div>
        )}
      </main>

      {/* Account Settings */}
      {showSettings && (
        <div
          className="modal-backdrop"
          onClick={() => setShowSettings(false)}
        >
          <div
            className="modal"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              className="modal-close"
              onClick={() => setShowSettings(false)}
            >
              ×
            </button>

            <div className="brand-mark small">
              <Settings />
            </div>

            <h2>অ্যাকাউন্ট সেটিংস</h2>

            <p className="muted">
              বর্তমান নাম:{" "}
              {profile?.display_name || "MyChat User"}
            </p>

            {session.user.email?.endsWith(
              "@mychat.invalid"
            ) ? (
              <>
                <p className="muted">
                  তোমার অ্যাকাউন্টে ইমেইল যুক্ত করার
                  সুবিধা ভবিষ্যৎ ধাপে চালু করা হবে।
                  এখনই ইমেইল পরিবর্তন করলে Username
                  Login-এ সমস্যা হতে পারে।
                </p>

                <form
                  onSubmit={upgradeWithEmail}
                  className="stack"
                >
                  <label>
                    ইমেইল ঠিকানা
                    <input
                      type="email"
                      required
                      value={emailToAdd}
                      onChange={(e) =>
                        setEmailToAdd(e.target.value)
                      }
                      placeholder="name@example.com"
                    />
                  </label>

                  <button
                    className="primary"
                    disabled={busy}
                  >
                    <Mail size={16} />
                    ইমেইল যুক্ত করার চেষ্টা
                  </button>
                </form>
              </>
            ) : (
              <p className="notice">
                অ্যাকাউন্টের ইমেইল: {session.user.email}
              </p>
            )}

            {notice && (
              <div className="notice">{notice}</div>
            )}
          </div>
        </div>
      )}

      {/* Invite Modal */}
      {showInvite && (
        <div
          className="modal-backdrop"
          onClick={() => setShowInvite(false)}
        >
          <div
            className="modal"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              className="modal-close"
              onClick={() => setShowInvite(false)}
            >
              ×
            </button>

            <div className="brand-mark small">
              <UserPlus />
            </div>

            <h2>বন্ধুকে যুক্ত করো</h2>

            <p className="muted">
              প্রতিটি বন্ধুর জন্য আলাদা ইনভাইট কোড
              তৈরি করো অথবা বন্ধুর দেওয়া কোড লিখো।
            </p>

            {inviteCode ? (
              <div className="code-card">
                <small>তোমার ইনভাইট কোড</small>

                <strong>{inviteCode}</strong>

                <button
                  className="outline"
                  onClick={() =>
                    navigator.clipboard?.writeText(inviteCode)
                  }
                >
                  <Copy size={15} />
                  কপি
                </button>

                <small>
                  কোডটি একজন বন্ধুকে পাঠাও। এটি একবার
                  ব্যবহারযোগ্য এবং ২৪ ঘণ্টা বৈধ।
                </small>
              </div>
            ) : (
              <button
                className="primary wide"
                onClick={createInvite}
                disabled={busy}
              >
                নতুন ইনভাইট কোড তৈরি
              </button>
            )}

            <div className="or">অথবা</div>

            <form
              onSubmit={acceptInvite}
              className="stack"
            >
              <label>
                বন্ধুর ইনভাইট কোড
                <input
                  value={partnerCode}
                  onChange={(e) =>
                    setPartnerCode(
                      e.target.value.toUpperCase()
                    )
                  }
                  placeholder="যেমন: A1B2C3D4"
                  maxLength={8}
                />
              </label>

              <button
                className="primary"
                disabled={
                  busy || partnerCode.trim().length < 6
                }
              >
                কোড গ্রহণ করে চ্যাট শুরু
              </button>
            </form>

            {notice && (
              <div className="notice">{notice}</div>
            )}
          </div>
        </div>
      )}

      {notice && !showInvite && !showSettings && (
        <div
          className="toast"
          onClick={() => setNotice("")}
        >
          {notice}　×
        </div>
      )}
    </div>
  );
}

function SetupScreen() {
  return (
    <div className="center setup">
      <div className="brand-mark">
        <MessageCircle />
      </div>

      <h1>MyChat সেটআপ বাকি</h1>

      <p>
        প্রজেক্টের .env ফাইলে Supabase URL এবং
        Anon/Publishable Key যোগ করো।
      </p>

      <code>VITE_SUPABASE_URL</code>
      <code>VITE_SUPABASE_ANON_KEY</code>
    </div>
  );
}
