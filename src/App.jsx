import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  MessageCircle, Send, LogOut, UserPlus, Search, MoreVertical,
  Paperclip, Check, CheckCheck, ArrowLeft, Copy, Plus, LockKeyhole
} from "lucide-react";
import { supabase } from "./supabase";

const shortTime = (value) => new Date(value).toLocaleTimeString([], {hour:"2-digit", minute:"2-digit"});
const initials = (name="M") => name.trim().slice(0,1).toUpperCase();

export default function App() {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);
  const [authMode, setAuthMode] = useState("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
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
  const [typing, setTyping] = useState(false);
  const [partnerTyping, setPartnerTyping] = useState(false);
  const [online, setOnline] = useState(false);
  const bottomRef = useRef(null);
  const typingTimer = useRef(null);

  useEffect(() => {
    if (!supabase) { setLoading(false); return; }
    supabase.auth.getSession().then(({data}) => {
      setSession(data.session);
      setLoading(false);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      setLoading(false);
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session?.user) { setProfile(null); setChats([]); return; }
    loadProfileAndChats();
  }, [session?.user?.id]);

  async function loadProfileAndChats() {
    const user = session.user;
    const { data: p } = await supabase.from("profiles").select("*").eq("id", user.id).maybeSingle();
    if (!p) {
      const { data: created, error } = await supabase.from("profiles")
        .insert({id:user.id, display_name: user.user_metadata?.display_name || user.email?.split("@")[0] || "MyChat User"})
        .select().single();
      if (error) setNotice(error.message); else setProfile(created);
    } else setProfile(p);
    await loadChats();
  }

  async function loadChats() {
    const { data, error } = await supabase.from("conversation_members")
      .select("conversation_id, conversations(id, created_at, conversation_members(user_id, profiles(id, display_name, avatar_url)))")
      .eq("user_id", session.user.id);
    if (error) { setNotice(error.message); return; }
    const mapped = (data || []).map(row => {
      const c = row.conversations;
      const other = c?.conversation_members?.find(m => m.user_id !== session.user.id)?.profiles;
      return c ? {id:c.id, other:other || {display_name:"MyChat User"}, created_at:c.created_at} : null;
    }).filter(Boolean);
    setChats(mapped);
    if (activeChat) {
      const still = mapped.find(c => c.id === activeChat.id);
      if (still) setActiveChat(still);
    }
  }

  useEffect(() => {
    if (!activeChat || !session) { setMessages([]); return; }
    let alive = true;
    const load = async () => {
      const { data, error } = await supabase.from("messages").select("*")
        .eq("conversation_id", activeChat.id).order("created_at", {ascending:true}).limit(300);
      if (!alive) return;
      if (error) setNotice(error.message);
      else setMessages(data || []);
      await supabase.from("messages").update({read_at:new Date().toISOString()})
        .eq("conversation_id", activeChat.id).neq("sender_id", session.user.id).is("read_at", null);
    };
    load();
    const channel = supabase.channel("chat-" + activeChat.id)
      .on("postgres_changes", {event:"INSERT", schema:"public", table:"messages", filter:`conversation_id=eq.${activeChat.id}`}, payload => {
        setMessages(prev => prev.some(m => m.id === payload.new.id) ? prev : [...prev, payload.new]);
        if (payload.new.sender_id !== session.user.id) {
          supabase.from("messages").update({read_at:new Date().toISOString()}).eq("id", payload.new.id);
        }
      })
      .on("postgres_changes", {event:"UPDATE", schema:"public", table:"messages", filter:`conversation_id=eq.${activeChat.id}`}, payload => {
        setMessages(prev => prev.map(m => m.id === payload.new.id ? payload.new : m));
      })
      .on("presence", {event:"sync"}, () => {
        const state = channel.presenceState();
        setOnline(Object.values(state).flat().some(p => p.user_id !== session.user.id));
      })
      .on("broadcast", {event:"typing"}, ({payload}) => {
        if (payload.user_id !== session.user.id) {
          setPartnerTyping(!!payload.typing);
          if (payload.typing) setTimeout(() => setPartnerTyping(false), 2500);
        }
      })
      .subscribe(async status => {
        if (status === "SUBSCRIBED") await channel.track({user_id:session.user.id});
      });
    return () => { alive = false; supabase.removeChannel(channel); };
  }, [activeChat?.id, session?.user?.id]);

  useEffect(() => { bottomRef.current?.scrollIntoView({behavior:"smooth"}); }, [messages]);

  async function authenticate(e) {
    e.preventDefault(); setBusy(true); setNotice("");
    try {
      if (authMode === "signup") {
        const {error} = await supabase.auth.signUp({
          email, password,
          options:{data:{display_name:displayName.trim() || email.split("@")[0]}}
        });
        if (error) throw error;
        setNotice("অ্যাকাউন্ট তৈরি হয়েছে। ইমেইল confirmation চালু থাকলে ইনবক্স থেকে নিশ্চিত করুন, তারপর লগইন করুন।");
        setAuthMode("login");
      } else {
        const {error} = await supabase.auth.signInWithPassword({email,password});
        if (error) throw error;
      }
    } catch(err) { setNotice(err.message); }
    finally { setBusy(false); }
  }

  async function continueAsGuest() {
    setBusy(true); setNotice("");
    try {
      const { error } = await supabase.auth.signInAnonymously({
        options: { data: { display_name: displayName.trim() || "Guest" } }
      });
      if (error) throw error;
    } catch (err) { setNotice(err.message); }
    finally { setBusy(false); }
  }

  async function createInvite() {
    setBusy(true); setNotice("");
    const {data,error} = await supabase.rpc("create_chat_invite");
    if (error) setNotice(error.message);
    else { setInviteCode(data); setShowInvite(true); }
    setBusy(false);
  }

  async function acceptInvite(e) {
    e.preventDefault(); setBusy(true); setNotice("");
    const {data,error} = await supabase.rpc("accept_chat_invite", {p_code:partnerCode.trim().toUpperCase()});
    if (error) setNotice(error.message);
    else {
      setNotice("ইনভাইট গ্রহণ করা হয়েছে। এখন চ্যাট করতে পারবেন।");
      setPartnerCode(""); setShowInvite(false); await loadChats();
      const {data: c} = await supabase.from("conversation_members").select("conversation_id")
        .eq("user_id",session.user.id).order("created_at",{ascending:false}).limit(1).maybeSingle();
      if (c) setTimeout(async()=> {
        const {data: row} = await supabase.from("conversations").select("id,created_at,conversation_members(user_id,profiles(display_name,avatar_url))").eq("id",c.conversation_id).single();
        if (row) {
          const other=row.conversation_members.find(m=>m.user_id!==session.user.id)?.profiles;
          setActiveChat({id:row.id,other:other||{display_name:"MyChat User"},created_at:row.created_at});
        }
      },250);
    }
    setBusy(false);
  }

  async function sendMessage(e) {
    e.preventDefault();
    const body = draft.trim();
    if (!body || !activeChat) return;
    setDraft("");
    const {error} = await supabase.from("messages").insert({
      conversation_id:activeChat.id, sender_id:session.user.id, body
    });
    if (error) { setDraft(body); setNotice(error.message); }
  }

  function updateDraft(value) {
    setDraft(value);
    if (!activeChat) return;
    const channel = supabase.channel("chat-" + activeChat.id);
    channel.send({type:"broadcast",event:"typing",payload:{user_id:session.user.id,typing:true}});
    clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(() => {
      channel.send({type:"broadcast",event:"typing",payload:{user_id:session.user.id,typing:false}});
    }, 900);
  }

  async function logout() { await supabase.auth.signOut(); setActiveChat(null); }

  if (!supabase) return <SetupScreen />;
  if (loading) return <div className="center"><div className="spinner"/>MyChat লোড হচ্ছে...</div>;
  if (!session) return <div className="auth-page">
    <div className="auth-card">
      <div className="brand-mark"><MessageCircle size={30}/></div>
      <h1>MyChat</h1><p className="muted">ব্যক্তিগত কথোপকথন, শুধু তোমাদের দুজনের</p>
      <div className="tabs"><button className={authMode==="login"?"selected":""} onClick={()=>setAuthMode("login")}>লগইন</button><button className={authMode==="signup"?"selected":""} onClick={()=>setAuthMode("signup")}>নতুন অ্যাকাউন্ট</button></div>
      <form onSubmit={authenticate} className="stack">
        {authMode==="signup" && <label>তোমার নাম<input value={displayName} onChange={e=>setDisplayName(e.target.value)} placeholder="নাম" /></label>}
        <label>ইমেইল<input type="email" required value={email} onChange={e=>setEmail(e.target.value)} placeholder="name@example.com"/></label>
        <label>পাসওয়ার্ড<input type="password" minLength="6" required value={password} onChange={e=>setPassword(e.target.value)} placeholder="কমপক্ষে ৬ অক্ষর"/></label>
        <button className="primary" disabled={busy}>{busy?"অপেক্ষা করুন...":authMode==="login"?"লগইন":"অ্যাকাউন্ট তৈরি করুন"}</button>
      </form>
      <div className="or">অথবা</div>
      <label>গেস্ট নাম (ঐচ্ছিক)<input value={displayName} onChange={e=>setDisplayName(e.target.value)} placeholder="যেমন: Guest 1" /></label>
      <button type="button" className="outline wide" onClick={continueAsGuest} disabled={busy}>
        {busy ? "অপেক্ষা করুন..." : "গেস্ট হিসেবে প্রবেশ"}
      </button>
      {notice && <div className="notice">{notice}</div>}
      <div className="secure"><LockKeyhole size={14}/> নিরাপদ ব্যক্তিগত চ্যাট</div>
    </div>
  </div>;

  return <div className="app-shell">
    <aside className={`sidebar ${activeChat?"hide-mobile":""}`}>
      <header className="side-header">
        <div className="mini-brand"><MessageCircle size={22}/><b>MyChat</b></div>
        <div className="header-actions"><button title="নতুন ইনভাইট" onClick={createInvite}><UserPlus size={19}/></button><button title="লগআউট" onClick={logout}><LogOut size={19}/></button></div>
      </header>
      <div className="profile-strip"><div className="avatar">{initials(profile?.display_name || "M")}</div><div><b>{profile?.display_name || "MyChat User"}</b><small>{session.user.is_anonymous ? "গেস্ট অ্যাকাউন্ট" : "তোমার অ্যাকাউন্ট"}</small></div></div>
      <div className="search-box"><Search size={17}/><span>চ্যাট খুঁজুন</span></div>
      <div className="section-label">চ্যাট</div>
      {chats.length===0 ? <div className="empty-list"><MessageCircle size={34}/><b>এখনো কোনো চ্যাট নেই</b><p>ইনভাইট তৈরি করে বন্ধুকে যুক্ত করো, অথবা বন্ধুর কোড গ্রহণ করো।</p></div> :
        chats.map(chat=><button key={chat.id} className={`chat-row ${activeChat?.id===chat.id?"active":""}`} onClick={()=>setActiveChat(chat)}>
          <div className="avatar">{initials(chat.other.display_name)}</div><div className="chat-row-text"><b>{chat.other.display_name}</b><small>ব্যক্তিগত চ্যাট</small></div>
        </button>)}
      <div className="sidebar-bottom"><button className="outline wide" onClick={()=>setShowInvite(true)}><Plus size={17}/> ইনভাইট কোড ব্যবহার</button></div>
    </aside>

    <main className={`chat-panel ${!activeChat?"no-chat":""} ${activeChat?"show-mobile":""}`}>
      {activeChat ? <>
        <header className="chat-header">
          <button className="back-btn" onClick={()=>setActiveChat(null)}><ArrowLeft/></button>
          <div className="avatar">{initials(activeChat.other.display_name)}</div>
          <div className="chat-title"><b>{activeChat.other.display_name}</b><small>{partnerTyping?"টাইপ করছেন...":online?"অনলাইন":"ব্যক্তিগত চ্যাট"}</small></div>
          <button className="icon-btn"><MoreVertical/></button>
        </header>
        <div className="messages-area">
          <div className="encryption-note"><LockKeyhole size={13}/> এই কথোপকথনটি শুধু এই চ্যাটের সদস্যদের জন্য।</div>
          {messages.map(m=><div key={m.id} className={`message ${m.sender_id===session.user.id?"mine":"theirs"}`}>
            <div className="bubble">{m.body}<div className="message-meta"><span>{shortTime(m.created_at)}</span>{m.sender_id===session.user.id && (m.read_at?<CheckCheck size={15} className="seen"/>:<Check size={15}/>)}</div></div>
          </div>)}
          {partnerTyping && <div className="typing-bubble">টাইপ করছেন...</div>}
          <div ref={bottomRef}/>
        </div>
        <form className="composer" onSubmit={sendMessage}>
          <button type="button" className="icon-btn" title="ফাইল পাঠানো (পরবর্তী ধাপে)"><Paperclip/></button>
          <input value={draft} onChange={e=>updateDraft(e.target.value)} placeholder="মেসেজ লিখুন..." />
          <button className="send-btn" disabled={!draft.trim()}><Send size={19}/></button>
        </form>
      </> : <div className="welcome">
        <div className="welcome-icon"><MessageCircle size={54}/></div><h2>MyChat-এ স্বাগতম</h2>
        <p>ব্যক্তিগতভাবে কথা বলতে ইনভাইট তৈরি করো অথবা পাওয়া কোড দিয়ে চ্যাট শুরু করো।</p>
        <div className="welcome-actions"><button className="primary" onClick={createInvite}><UserPlus size={17}/> ইনভাইট তৈরি</button><button className="outline" onClick={()=>setShowInvite(true)}>কোড ব্যবহার</button></div>
      </div>}
    </main>

    {showInvite && <div className="modal-backdrop" onClick={()=>setShowInvite(false)}><div className="modal" onClick={e=>e.stopPropagation()}>
      <button className="modal-close" onClick={()=>setShowInvite(false)}>×</button>
      <div className="brand-mark small"><UserPlus/></div><h2>বন্ধুকে যুক্ত করো</h2><p className="muted">একটি ইনভাইট কোড তৈরি করো অথবা বন্ধুর দেওয়া কোড লিখো।</p>
      {inviteCode ? <div className="code-card"><small>তোমার ইনভাইট কোড</small><strong>{inviteCode}</strong><button className="outline" onClick={()=>navigator.clipboard?.writeText(inviteCode)}><Copy size={15}/> কপি</button><small>কোডটি বন্ধুকে পাঠাও। একবার ব্যবহারযোগ্য।</small></div> : <button className="primary wide" onClick={createInvite} disabled={busy}>নতুন ইনভাইট কোড তৈরি</button>}
      <div className="or">অথবা</div>
      <form onSubmit={acceptInvite} className="stack"><label>বন্ধুর ইনভাইট কোড<input value={partnerCode} onChange={e=>setPartnerCode(e.target.value.toUpperCase())} placeholder="যেমন: A1B2C3D4" maxLength={8}/></label><button className="primary" disabled={busy || partnerCode.trim().length<6}>কোড গ্রহণ করে চ্যাট শুরু</button></form>
      {notice && <div className="notice">{notice}</div>}
    </div></div>}
    {notice && !showInvite && <div className="toast" onClick={()=>setNotice("")}>{notice}　×</div>}
  </div>;
}

function SetupScreen() {
  return <div className="center setup"><div className="brand-mark"><MessageCircle/></div><h1>MyChat সেটআপ বাকি</h1><p>প্রজেক্টের .env ফাইলে Supabase URL এবং Anon/Publishable Key যোগ করো।</p><code>VITE_SUPABASE_URL</code><code>VITE_SUPABASE_ANON_KEY</code></div>;
}
