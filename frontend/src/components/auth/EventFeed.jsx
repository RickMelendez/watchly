import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Activity, Gauge, KeyRound, ShieldAlert, ShieldCheck } from "lucide-react";
import "./event-feed.css";

const VISIBLE_EVENTS = 3;
const NEXT_EVENT_MS = 3200;

// Sample events that show the three things Watchly watches: uptime, speed and security.
const EVENTS = [
  { kind: "up", Icon: Activity, title: "api.yoursite.com is up", detail: "200 OK · 88 ms" },
  { kind: "risk", Icon: ShieldAlert, title: "Blocked 14 failed logins", detail: "3 IP addresses · /admin" },
  { kind: "slow", Icon: Gauge, title: "checkout.yoursite.com is slow", detail: "Answering in 1.2 s" },
  { kind: "safe", Icon: ShieldCheck, title: "TLS certificate renewed", detail: "yoursite.com · valid 90 days" },
  { kind: "up", Icon: Activity, title: "checkout.yoursite.com recovered", detail: "Back to 140 ms after 3 min" },
  { kind: "safe", Icon: KeyRound, title: "API key rotated", detail: "Production · by you" },
];

export default function EventFeed() {
  const [count, setCount] = useState(VISIBLE_EVENTS);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return undefined;
    const timer = setInterval(() => setCount((value) => value + 1), NEXT_EVENT_MS);
    return () => clearInterval(timer);
  }, []);

  const visible = Array.from({ length: VISIBLE_EVENTS }, (_, index) => {
    const position = count - 1 - index;
    return { id: position, ...EVENTS[position % EVENTS.length] };
  });

  return (
    <ul className="auth-feed" aria-label="Example events">
      <AnimatePresence initial={false}>
        {visible.map(({ id, kind, Icon, title, detail }) => (
          <motion.li
            key={id}
            layout
            className={`auth-event auth-event--${kind}`}
            initial={{ opacity: 0, y: -16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96 }}
            transition={{ duration: 0.3, ease: "easeOut" }}
          >
            <span className="auth-event__icon"><Icon size={18} strokeWidth={2} /></span>
            <span>
              <strong>{title}</strong>
              <small>{detail}</small>
            </span>
          </motion.li>
        ))}
      </AnimatePresence>
    </ul>
  );
}
