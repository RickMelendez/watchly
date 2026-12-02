import React, { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ArrowRight, Eye, EyeOff, LockKeyhole } from "lucide-react";
import api from "../services/api";
import SignalGrid from "./auth/SignalGrid";
import EventFeed from "./auth/EventFeed";
import WatchlyMark from "./site/WatchlyMark";
import "./auth/auth.css";

const EMAIL_PATTERN = /^[\w-]+(\.[\w-]+)*@([\w-]+\.)+[a-zA-Z]{2,7}$/;

export default function Login({ onLogin }) {
  const location = useLocation();
  const navigate = useNavigate();
  const isSignUp = location.pathname === "/register";
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isPasswordVisible, setIsPasswordVisible] = useState(false);
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const signIn = async () => {
    const res = await api.post("/auth/login", { email, password });
    if (!res.data.access_token) throw new Error("No token in login response");
    localStorage.setItem("token", res.data.access_token);
    if (onLogin) onLogin();
    navigate("/dashboard");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    if (!EMAIL_PATTERN.test(email)) {
      setError("Enter a valid email address.");
      return;
    }
    setIsLoading(true);
    try {
      if (isSignUp) await api.post("/auth/register", { name, email, password });
      await signIn();
    } catch {
      setError(isSignUp ? "We couldn’t create your account. Try again." : "That email and password don’t match.");
    } finally {
      setIsLoading(false);
    }
  };

  const switchMode = () => {
    setError("");
    navigate(isSignUp ? "/login" : "/register");
  };

  return (
    <div className="auth">
      <SignalGrid className="auth__grid" />

      <header className="auth__top">
        <Link to="/" className="site-logo"><WatchlyMark /> Watchly</Link>
        <Link to="/" className="auth__back">Back to site</Link>
      </header>

      <main className="auth__form-col">
        <div className="auth-card">
          <h1>{isSignUp ? "Create your account." : "Welcome back."}</h1>
          <p className="auth-card__lead">
            {isSignUp
              ? "Add your first site in a minute. We start checking it right away."
              : "Log in to see what happened while you were away."}
          </p>

          <form className="auth-form" onSubmit={handleSubmit} noValidate>
            {error && <p className="auth-error" role="alert">{error}</p>}

            {isSignUp && (
              <div className="auth-field">
                <label htmlFor="auth-name">Your name</label>
                <div className="auth-input">
                  <input id="auth-name" type="text" placeholder="Ana Rivera" value={name}
                    onChange={(e) => setName(e.target.value)} required autoComplete="name" />
                </div>
              </div>
            )}

            <div className="auth-field">
              <label htmlFor="auth-email">Email</label>
              <div className="auth-input">
                <input id="auth-email" type="email" placeholder="you@yoursite.com" value={email}
                  onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
              </div>
            </div>

            <div className="auth-field">
              <label htmlFor="auth-password">Password</label>
              <div className="auth-input">
                <input id="auth-password" className="has-toggle" type={isPasswordVisible ? "text" : "password"}
                  placeholder={isSignUp ? "At least 8 characters" : "Your password"} value={password}
                  onChange={(e) => setPassword(e.target.value)} required
                  autoComplete={isSignUp ? "new-password" : "current-password"} />
                <button type="button" className="auth-input__toggle"
                  onClick={() => setIsPasswordVisible((value) => !value)}
                  aria-label={isPasswordVisible ? "Hide password" : "Show password"}>
                  {isPasswordVisible ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>

            <button className="auth-submit" type="submit" disabled={isLoading}>
              {isLoading ? "One moment…" : isSignUp ? "Create account" : "Log in"}
              {!isLoading && <ArrowRight size={18} />}
            </button>
          </form>

          <p className="auth-switch">
            {isSignUp ? "Already have an account? " : "New to Watchly? "}
            <button type="button" onClick={switchMode}>{isSignUp ? "Log in" : "Create an account"}</button>
          </p>

          <p className="auth-trust">
            <LockKeyhole size={16} />
            Your password is stored hashed, never in plain text, and your session uses a signed token.
          </p>
        </div>
      </main>

      <section className="auth__story" aria-label="What Watchly does">
        <h2>Every request seen. Every threat caught.</h2>
        <p>Uptime, speed and security in one feed, checked every 30 seconds.</p>
        <EventFeed />
      </section>
    </div>
  );
}
