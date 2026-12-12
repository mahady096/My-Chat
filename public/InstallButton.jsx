import React, { useEffect, useState } from "react";

const isStandalone = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent);

export default function InstallButton() {
  const [promptEvent, setPromptEvent] = useState(null);
  const [hidden, setHidden] = useState(() => isStandalone() || sessionStorage.getItem("hide-install") === "1");
  const [iosHelp, setIosHelp] = useState(false);

  useEffect(() => {
    const onPrompt = (e) => { e.preventDefault(); setPromptEvent(e); };
    const onInstalled = () => setHidden(true);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => { window.removeEventListener("beforeinstallprompt", onPrompt); window.removeEventListener("appinstalled", onInstalled); };
  }, []);

  if (hidden || (!promptEvent && !isIOS())) return null;

  async function install() {
    if (promptEvent) {
      promptEvent.prompt();
      await promptEvent.userChoice;
      setPromptEvent(null);
    } else {
      setIosHelp((v) => !v);
    }
  }
  function dismiss() { sessionStorage.setItem("hide-install", "1"); setHidden(true); }

  return (
    <div className="install-bar">
      <button className="install-btn" onClick={install}>📲 অ্যাপ ইনস্টল করুন</button>
      <button className="install-x" onClick={dismiss} aria-label="বন্ধ করুন">×</button>
      {iosHelp && <p className="install-help">iPhone-এ Safari-র Share (⬆️) বাটন চেপে "Add to Home Screen" বেছে নিন।</p>}
    </div>
  );
}
