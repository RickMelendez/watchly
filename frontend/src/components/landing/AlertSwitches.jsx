import { useState } from "react";

const ALERTS = [
  { id: "email", sentence: "Email me the moment a site stops answering.", isOn: true },
  { id: "slow", sentence: "Warn me when a page takes longer than 2 seconds.", isOn: true },
  { id: "security", sentence: "Flag failed logins and expiring certificates.", isOn: true },
  { id: "digest", sentence: "Send me a weekly uptime report on Monday.", isOn: false },
];

export default function AlertSwitches() {
  const [settings, setSettings] = useState(() => Object.fromEntries(ALERTS.map(({ id, isOn }) => [id, isOn])));

  const toggle = (id) => setSettings((current) => ({ ...current, [id]: !current[id] }));

  return (
    <div className="alert-bands">
      {ALERTS.map(({ id, sentence }) => (
        <label key={id} className="alert-band">
          <span>{sentence}</span>
          <input type="checkbox" role="switch" checked={settings[id]} onChange={() => toggle(id)} />
          <span className="alert-band__switch" aria-hidden="true" />
        </label>
      ))}
    </div>
  );
}
