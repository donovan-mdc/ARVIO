"use client";
import { useTranslation } from "@/lib/i18n";
import "./login.css";


import { useEffect, useState } from "react";
import { ArrowLeft, Eye, EyeOff } from "lucide-react";
import { hasNetlifyBackendConfig, hasSupabaseConfig, getAuthPortalUrl } from "@/lib/config";
import { capturePremiumAttribution } from "@/lib/premiumAnalytics";
import { useAppPick } from "@/lib/store";
import { partnerLoginRedirect } from "@/lib/partnerLinks";

export function LoginScreen() {
  // LG TV build: Chromium 53 can't load the auth portal; sign in with email and password here.
  if (process.env.NEXT_PUBLIC_TV_ONLY === "true") return <TvLoginScreen />;
  return <PortalLoginScreen />;
}

function TvLoginScreen() {
  const translateUi = useTranslation();
  const { backToProfiles, cloudLoginRequired, signIn } = useAppPick("backToProfiles", "cloudLoginRequired", "signIn");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const submit = async (event: { preventDefault: () => void }) => {
    event.preventDefault();
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      await signIn(email.trim().toLowerCase(), password, "sign-in");
      backToProfiles();
    } catch (err) {
      const message = err instanceof Error ? err.message : "";
      setError(/unauthori[sz]ed|invalid|credential|401/i.test(message)
        ? translateUi("Wrong email or password. Turn on Show password to check what you typed.")
        : message || translateUi("Could not sign in."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="login-shell">
      {!cloudLoginRequired && (
        <button type="button" className="login-back" onClick={backToProfiles} aria-label={translateUi("Back")}><ArrowLeft size={20} /> {translateUi(" Back")}</button>
      )}
      <div className="login-hero">
        <div className="login-copy">
          <div className="login-brand-lockup">
            <img src="/arvio-logo.svg" alt="" className="login-brand-logo" />
            <img src="/arvio-wordmark.svg" alt="ARVIO" className="login-wordmark" />
          </div>
          <p className="login-sub">{translateUi("Use your ARVIO Cloud account to sync profiles, continue watching, Trakt activity, addons, catalogs, and playback settings across devices.")}</p>
        </div>
        <form className="login-card" onSubmit={submit}>
          <p className="login-card-title">{translateUi("Sign in to continue")}</p>
          <input className="login-input" type="email" autoComplete="username" autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder={translateUi("Email")} enterKeyHint="next" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
          <input className="login-input" type={showPassword ? "text" : "password"} autoComplete="current-password" autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder={translateUi("Password")} enterKeyHint="go" value={password} onChange={(e) => setPassword(e.target.value)} />
          <button type="button" className="login-show-password" aria-pressed={showPassword} onClick={() => setShowPassword((v) => !v)}>
            {showPassword ? <EyeOff size={18} /> : <Eye size={18} />} {translateUi(showPassword ? "Hide password" : "Show password")}</button>
          {error && <p className="login-error" role="alert">{error}</p>}
          <button type="submit" className="primary login-submit" disabled={busy || !email.trim() || !password}>
            {translateUi(busy ? "Signing in…" : "Sign In with ARVIO Cloud")}</button>
        </form>
      </div>
    </main>
  );
}

function PortalLoginScreen() {
  const translateUi = useTranslation();
  const { backToProfiles, cloudLoginRequired } = useAppPick("backToProfiles", "cloudLoginRequired");
  const cloudConfigured = hasNetlifyBackendConfig() || hasSupabaseConfig();
  const [mounted, setMounted] = useState(false);
  // Signing in hands over to the ARVIO auth portal right away: show that,
  // not a Back button that disappears a moment later.
  const [redirecting] = useState(() => cloudConfigured && typeof window !== "undefined" && !(window.location.hash || "").includes("access_token="));

  const redirectToAuthPortal = () => {
    if (typeof window === "undefined") return;
    const redirectUri = partnerLoginRedirect(window.location.origin, window.location.search);
    const portalUrl = getAuthPortalUrl();
    window.location.href = `${portalUrl}?redirect_uri=${encodeURIComponent(redirectUri)}`;
  };

  useEffect(() => {
    capturePremiumAttribution();
    setMounted(true);
  }, []);

  useEffect(() => {
    if (mounted && cloudConfigured) {
      const hash = window.location.hash || "";
      if (!hash.includes("access_token=")) {
        redirectToAuthPortal();
      }
    }
  }, [mounted, cloudConfigured]);

  if (redirecting) return (
    <main className="login-shell login-redirecting" aria-busy="true">
      <div className="login-card">
        <img src="/arvio-logo.svg" alt="" className="login-brand-logo" />
        <p className="login-card-title" role="status">{translateUi("Opening ARVIO sign-in…")}</p>
        <button type="button" className="secondary login-submit" onClick={redirectToAuthPortal}>{translateUi("Sign In with ARVIO Cloud")}</button>
      </div>
    </main>
  );

  return (
    <main className="login-shell">
      {!cloudLoginRequired && (
        <button type="button" className="login-back" onClick={backToProfiles} aria-label={translateUi("Back")}><ArrowLeft size={20} /> {translateUi(" Back")}</button>
      )}
      <div className="login-hero">
        <div className="login-copy">
          <div className="login-brand-lockup">
            <img src="/arvio-logo.svg" alt="" className="login-brand-logo" />
            <img src="/arvio-wordmark.svg" alt="ARVIO" className="login-wordmark" />
          </div>
          {cloudLoginRequired && <p className="login-tag">{translateUi("Cloud sign-in required")}</p>}
          <p className="login-sub">{translateUi("Use your ARVIO Cloud account to sync profiles, continue watching, Trakt activity, addons, catalogs, and playback settings across devices.")}</p>
          <div className="login-proof">
            <span>{translateUi("Profiles")}</span>
            <span>{translateUi("Watch history")}</span>
            <span>{translateUi("Addons")}</span>
            <span>{translateUi("Trakt sync")}</span>
          </div>
        </div>

        <div className="login-card">
          <p className="login-card-title">{translateUi("Sign in to continue")}</p>
          {!cloudConfigured && <p className="login-error">{translateUi("ARVIO Cloud backend env is missing. Add values in web/.env.local.")}</p>}
          <button type="button" className="primary login-submit" onClick={redirectToAuthPortal} disabled={!cloudConfigured}>
            {translateUi("Sign In with ARVIO Cloud")}</button>
        </div>
      </div>
    </main>
  );
}
