
import React, { useEffect, useRef, useState } from "react";
import {
  MessageCircle, Send, LogOut, UserPlus, Search,
  MoreVertical, Paperclip, Check, CheckCheck,
  ArrowLeft, Copy, Plus, LockKeyhole, Settings, Mail, Image as ImageIcon, Mic, Square, Trash2, Reply, X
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

// Turns a failed Edge Function call into a message that says what is really wrong.
async function functionErrorMessage(error, data, fallback) {
  if (data?.error) return data.error;
  if (error?.name === "FunctionsFetchError") {
    return "সার্ভারে পৌঁছানো যায়নি। ফাংশন ডিপ্লয় আছে কি না এবং ALLOWED_ORIGINS-এ এই সাইটের ঠিকানা আছে কি না দেখুন।";
  }
  try {
    const body = await error?.context?.json();
    if (body?.error) return body.error;
    if (body?.message) return `সার্ভার বলছে: ${body.message} (কোড ${error.context.status})`;
  } catch (_) {}
  return error?.context?.status ? `সার্ভার এরর (কোড ${error.context.status})।` : fallback;
}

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
  const [chatSearch, setChatSearch] = useState("");
  const [messageSearch, setMessageSearch] = useState("");
  const [replyTo, setReplyTo] = useState(null);
  const [recording, setRecording] = useState(false);
  const [mediaBusy, setMediaBusy] = useState(false);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const mediaRecorderRef = useRef(null);
  const audioChunksRef = useRef([]);
  const fileInputRef = useRef(null);
  const avatarInputRef = useRef(null);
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

  // Update last-seen timestamp while the app is active.
  useEffect(() => {
    if (!session?.user?.id) return;
    const updateLastSeen = () => {
      if (document.visibilityState === "visible") {
        supabase.from("profiles").update({ last_seen_at: new Date().toISOString() }).eq("id", session.user.id);
      }
    };
    updateLastSeen();
    const timer = window.setInterval(updateLastSeen, 60000);
    document.addEventListener("visibilitychange", updateLastSeen);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", updateLastSeen); };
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
      let profileData = p;
      if (p.avatar_path) {
        const { data: signed } = await supabase.storage.from("chat-media").createSignedUrl(p.avatar_path, 3600);
        profileData = { ...p, avatar_url: signed?.signedUrl || null };
      }
      setProfile(profileData);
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
              avatar_url,
              avatar_path,
              last_seen_at
            )
          )
        )
      `)
      .eq("user_id", session.user.id);

    if (error) {
      setNotice(error.message);
      return;
    }

    const mapped = await Promise.all((data || [])
      .map(async (row) => {
        const c = row.conversations;

        const members = Array.isArray(c?.conversation_members)
          ? c.conversation_members
          : [];

        let other = members.find((m) => m.user_id !== session.user.id)?.profiles;
        if (other?.avatar_path) {
          const { data: signed } = await supabase.storage.from("chat-media").createSignedUrl(other.avatar_path, 3600);
          other = { ...other, avatar_url: signed?.signedUrl || null };
        }
        return c ? { id: c.id, other: other || { display_name: "MyChat User" }, created_at: c.created_at } : null;
      })
    ).then((items) => items.filter(Boolean));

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

      const ordered = (data || []).slice().reverse();
      const enriched = await Promise.all(ordered.map(async (message) => {
        if (!message.media_path) return message;
        const { data: signed } = await supabase.storage.from("chat-media").createSignedUrl(message.media_path, 3600);
        return { ...message, media_url: signed?.signedUrl || null };
      }));
      setMessages(enriched); // newest 100, oldest first

      await supabase
        .from("messages")
        .update({ delivered_at: new Date().toISOString(), read_at: new Date().toISOString() })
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
        async (payload) => {
          let incoming = payload.new;
          if (incoming.media_path) {
            const { data: signed } = await supabase.storage.from("chat-media").createSignedUrl(incoming.media_path, 3600);
            incoming = { ...incoming, media_url: signed?.signedUrl || null };
          }
          setMessages((prev) => prev.some((m) => m.id === incoming.id)
            ? prev.map((m) => m.id === incoming.id ? incoming : m)
            : [...prev, incoming]);

          if (incoming.sender_id !== session.user.id) {
            supabase
              .from("messages")
              .update({ delivered_at: new Date().toISOString(), read_at: new Date().toISOString() })
              .eq("id", incoming.id);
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
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "profiles", filter: `id=eq.${activeChat.other.id}` },
        (payload) => {
          setActiveChat((current) => current ? { ...current, other: { ...current.other, last_seen_at: payload.new.last_seen_at } } : current);
          setChats((prev) => prev.map((chat) => chat.id === activeChat.id ? { ...chat, other: { ...chat.other, last_seen_at: payload.new.last_seen_at } } : chat));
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
          throw new Error(await functionErrorMessage(error, data, "অ্যাকাউন্ট খোলা যায়নি।"));
        }
      }

      // Email logins use Supabase Auth directly. Username logins resolve the
      // current Auth email server-side, so username continues working after
      // the account email is verified and changed.
      if (isEmail) {
        const { error: sessionError } = await supabase.auth.signInWithPassword({
          email: cleanUsername,
          password,
        });
        if (sessionError) {
          throw new Error(sessionError.status === 429 ? "অনেকবার চেষ্টা হয়েছে, কিছুক্ষণ পরে আবার চেষ্টা করুন।" : "ইমেইল অথবা পাসওয়ার্ড ভুল।");
        }
      } else {
        const { data: loginData, error: loginError } = await supabase.functions.invoke("username-auth", {
          body: { action: "login", username: cleanUsername, password },
        });
        if (loginError || !loginData?.session?.access_token || !loginData?.session?.refresh_token) {
          throw new Error(await functionErrorMessage(loginError, loginData, "ইউজারনেম অথবা পাসওয়ার্ড ভুল।"));
        }
        const { error: setSessionError } = await supabase.auth.setSession({
          access_token: loginData.session.access_token,
          refresh_token: loginData.session.refresh_token,
        });
        if (setSessionError) throw setSessionError;
      }

      setPassword("");
      setUsername(cleanUsername);

      setNotice(
        authMode === "signup"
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
                avatar_url,
                avatar_path,
                last_seen_at
              )
            )
          `)
          .eq("id", conversationId)
          .single();

      if (rowError) throw rowError;

      const members = row.conversation_members || [];

      let other = members.find((m) => m.user_id !== session.user.id)?.profiles;
      if (other?.avatar_path) {
        const { data: signed } = await supabase.storage.from("chat-media").createSignedUrl(other.avatar_path, 3600);
        other = { ...other, avatar_url: signed?.signedUrl || null };
      }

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

  // Optimistic text sending with a retry state.
  async function sendMessage(e) {
    e.preventDefault();
    const body = draft.trim();
    if (!body || !activeChat || !session) return;
    setDraft("");
    const id = crypto.randomUUID();
    const optimistic = { id, conversation_id: activeChat.id, sender_id: session.user.id, body,
      created_at: new Date().toISOString(), read_at: null, pending: true,
      reply_to: replyTo?.id || null, reply_preview: replyTo?.body || null };
    setMessages((prev) => [...prev, optimistic]);
    setReplyTo(null);
    const { error } = await supabase.from("messages").insert({ id, conversation_id: activeChat.id,
      sender_id: session.user.id, body, reply_to: optimistic.reply_to });
    if (error) {
      setMessages((prev) => prev.map((m) => m.id === id ? { ...m, pending: false, failed: true } : m));
      setNotice("মেসেজ পাঠানো যায়নি। আবার পাঠান চাপুন।");
    } else setMessages((prev) => prev.map((m) => m.id === id ? { ...m, pending: false } : m));
  }

  async function retryMessage(message) {
    setMessages((prev) => prev.map((m) => m.id === message.id ? { ...m, pending: true, failed: false } : m));
    const { error } = await supabase.from("messages").insert({ id: message.id, conversation_id: message.conversation_id,
      sender_id: session.user.id, body: message.body, reply_to: message.reply_to || null });
    setMessages((prev) => prev.map((m) => m.id === message.id ? { ...m, pending: false, failed: !!error } : m));
    if (error) setNotice(error.message);
  }

  async function uploadAndSend(file, voice = false) {
    if (!file || !activeChat || !session) return;
    setMediaBusy(true);
    try {
      const supported = file.type.startsWith("image/") || file.type.startsWith("video/") || file.type.startsWith("audio/") || file.type === "application/pdf";
      if (!supported) throw new Error("শুধু ছবি, ভিডিও, অডিও বা PDF পাঠানো যাবে।");
      if (file.size > 25 * 1024 * 1024) throw new Error("ফাইল সর্বোচ্চ ২৫ MB হতে পারবে।");
      const ext = (file.name?.split(".").pop() || file.type.split("/")[1] || "bin").replace(/[^a-z0-9]/gi, "").slice(0, 8);
      const path = `${activeChat.id}/${session.user.id}/${crypto.randomUUID()}.${ext}`;
      const { error: uploadError } = await supabase.storage.from("chat-media").upload(path, file, { contentType: file.type, upsert: false });
      if (uploadError) throw uploadError;
      const { data: row, error } = await supabase.from("messages").insert({ conversation_id: activeChat.id,
        sender_id: session.user.id, body: voice ? "ভয়েস মেসেজ" : (file.name || "মিডিয়া"),
        media_path: path, media_type: file.type, file_name: file.name || "voice-message.webm" }).select().single();
      if (error) { await supabase.storage.from("chat-media").remove([path]); throw error; }
      const { data: signed } = await supabase.storage.from("chat-media").createSignedUrl(path, 3600);
      setMessages((prev) => prev.some((m) => m.id === row.id) ? prev : [...prev, { ...row, media_url: signed?.signedUrl || null }]);
    } catch (err) { setNotice(err.message || "ফাইল পাঠানো যায়নি।"); }
    finally { setMediaBusy(false); }
  }

  async function startVoiceRecording() {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) { setNotice("এই ব্রাউজারে ভয়েস রেকর্ডিং সমর্থিত নয়।"); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (event) => { if (event.data.size) audioChunksRef.current.push(event.data); };
      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || "audio/webm" });
        if (blob.size) await uploadAndSend(new File([blob], "voice-message.webm", { type: blob.type }), true);
      };
      mediaRecorderRef.current = recorder; recorder.start(); setRecording(true);
    } catch (err) { setNotice("মাইক্রোফোনের অনুমতি দিন। " + (err.message || "")); }
  }
  function stopVoiceRecording() { if (mediaRecorderRef.current?.state === "recording") mediaRecorderRef.current.stop(); setRecording(false); }

  async function deleteMessage(message) {
    if (message.sender_id !== session.user.id || message.pending || message.failed) return;
    const { error } = await supabase.from("messages").update({ deleted_at: new Date().toISOString() }).eq("id", message.id);
    if (error) setNotice(error.message);
    else {
      if (message.media_path) await supabase.storage.from("chat-media").remove([message.media_path]);
      setMessages((prev) => prev.map((m) => m.id === message.id ? { ...m, deleted_at: new Date().toISOString(), body: "এই মেসেজটি মুছে ফেলা হয়েছে।", media_url: null } : m));
    }
  }

  async function uploadAvatar(file) {
    if (!file || !session) return;
    setAvatarBusy(true);
    try {
      if (!file.type.startsWith("image/") || file.size > 5 * 1024 * 1024) throw new Error("৫ MB-এর মধ্যে ছবি নির্বাচন করুন।");
      const ext = file.name.split(".").pop().replace(/[^a-z0-9]/gi, "").slice(0, 8) || "jpg";
      const path = `avatars/${session.user.id}/${Date.now()}.${ext}`;
      const { error: upErr } = await supabase.storage.from("chat-media").upload(path, file, { upsert: true, contentType: file.type });
      if (upErr) throw upErr;
      const { data: signed } = await supabase.storage.from("chat-media").createSignedUrl(path, 3600);
      const { data, error } = await supabase.from("profiles").update({ avatar_path: path }).eq("id", session.user.id).select().single();
      if (error) throw error;
      setProfile({ ...data, avatar_url: signed?.signedUrl || null }); setNotice("প্রোফাইল ছবি আপডেট হয়েছে।");
    } catch (err) { setNotice(err.message); }
    finally { setAvatarBusy(false); }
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
            {profile?.avatar_url ? <img src={profile.avatar_url} alt="প্রোফাইল" /> : initials(profile?.display_name || "M")}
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
          <input placeholder="চ্যাট খুঁজুন..." value={chatSearch} onChange={(e) => setChatSearch(e.target.value)} />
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
          chats.filter((chat) => (chat.other.display_name || "").toLowerCase().includes(chatSearch.toLowerCase())).map((chat) => (
            <button
              key={chat.id}
              className={`chat-row ${
                activeChat?.id === chat.id ? "active" : ""
              }`}
              onClick={() => setActiveChat(chat)}
            >
              <div className="avatar">
                {chat.other.avatar_url ? <img src={chat.other.avatar_url} alt="বন্ধুর প্রোফাইল" /> : initials(chat.other.display_name)}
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
                {activeChat.other.avatar_url ? <img src={activeChat.other.avatar_url} alt="বন্ধুর প্রোফাইল" /> : initials(activeChat.other.display_name)}
              </div>

              <div className="chat-title">
                <b>{activeChat.other.display_name}</b>
                <small>
                  {partnerTyping
                    ? "টাইপ করছেন..."
                    : online
                    ? "অনলাইন"
                    : activeChat.other.last_seen_at
                    ? `শেষ দেখা: ${shortTime(activeChat.other.last_seen_at)}`
                    : "অফলাইন"}
                </small>
              </div>

              <input className="message-search" placeholder="মেসেজ খুঁজুন" value={messageSearch} onChange={(e) => setMessageSearch(e.target.value)} />
              <button className="icon-btn" type="button" onClick={() => setMessageSearch("")} title="সার্চ মুছুন"><X size={18}/></button>
            </header>

            <div className="messages-area">
              <div className="encryption-note">
                <LockKeyhole size={13} />
                এই কথোপকথনটি শুধু এই চ্যাটের সদস্যদের জন্য।
              </div>

              {messages.filter((m) => !messageSearch || (m.body || "").toLowerCase().includes(messageSearch.toLowerCase())).map((m) => (
                <div key={m.id} className={`message ${m.sender_id === session.user.id ? "mine" : "theirs"}`}>
                  <div className="bubble">
                    {m.deleted_at ? <i>এই মেসেজটি মুছে ফেলা হয়েছে।</i> : <>
                      {m.reply_to && <div className="reply-preview">{m.reply_preview || "আগের মেসেজের উত্তর"}</div>}
                      {m.media_url && (m.media_type?.startsWith("image/") ? <a href={m.media_url} target="_blank" rel="noreferrer"><img className="chat-image" src={m.media_url} alt="চ্যাটের ছবি" /></a> : m.media_type?.startsWith("video/") ? <video className="chat-video" controls src={m.media_url} /> : m.media_type?.startsWith("audio/") ? <audio controls src={m.media_url} /> : <a href={m.media_url} target="_blank" rel="noreferrer">{m.file_name || "ফাইল দেখুন"}</a>)}
                      {(!m.media_url || !m.media_type?.startsWith("image/") && !m.media_type?.startsWith("video/") && !m.media_type?.startsWith("audio/")) && <div>{m.body}</div>}
                    </>}
                    <div className="message-actions">
                      <button type="button" title="রিপ্লাই" onClick={() => setReplyTo(m)}><Reply size={13}/></button>
                      {m.sender_id === session.user.id && !m.deleted_at && !m.pending && <button type="button" title="মুছে ফেলুন" onClick={() => deleteMessage(m)}><Trash2 size={13}/></button>}
                    </div>
                    {m.failed && <button className="retry-btn" type="button" onClick={() => retryMessage(m)}>আবার পাঠান</button>}
                    <div className="message-meta"><span>{shortTime(m.created_at)}</span>{m.pending ? <span>পাঠানো হচ্ছে…</span> : m.failed ? <span>ব্যর্থ</span> : m.sender_id === session.user.id && (m.read_at ? <CheckCheck size={15} className="seen"/> : m.delivered_at ? <CheckCheck size={15}/> : <Check size={15}/>)}</div>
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

            {replyTo && <div className="reply-bar"><span>রিপ্লাই: {(replyTo.body || "মিডিয়া").slice(0, 80)}</span><button type="button" onClick={() => setReplyTo(null)}><X size={16}/></button></div>}
            <form className="composer" onSubmit={sendMessage}>
              <input ref={fileInputRef} type="file" accept="image/*,video/*,audio/*,application/pdf" hidden onChange={(e) => { uploadAndSend(e.target.files?.[0]); e.target.value = ""; }} />
              <button type="button" className="icon-btn" title="ছবি/ভিডিও/ফাইল পাঠান" disabled={mediaBusy} onClick={() => fileInputRef.current?.click()}><Paperclip/></button>
              {recording ? <button type="button" className="recording-btn" onClick={stopVoiceRecording}><Square size={16}/> বন্ধ</button> : <button type="button" className="icon-btn" title="ভয়েস মেসেজ" onClick={startVoiceRecording}><Mic/></button>}

              <input
                value={draft}
                onChange={(e) =>
                  updateDraft(e.target.value)
                }
                placeholder="মেসেজ লিখুন..."
              />

              <button
                className="send-btn"
                disabled={!draft.trim() || mediaBusy}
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

            <input ref={avatarInputRef} type="file" accept="image/*" hidden onChange={(e) => { uploadAvatar(e.target.files?.[0]); e.target.value = ""; }} />
            <button className="outline wide" disabled={avatarBusy} onClick={() => avatarInputRef.current?.click()}><ImageIcon size={16}/> {avatarBusy ? "আপলোড হচ্ছে..." : "প্রোফাইল ছবি পরিবর্তন"}</button>

            {session.user.email?.endsWith(
              "@mychat.invalid"
            ) ? (
              <>
                <p className="muted">
                  ইমেইল ভেরিফাই করার পরও তুমি আগের Username ও Password দিয়ে লগইন করতে পারবে। চাইলে Verified Email দিয়েও লগইন করা যাবে।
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
