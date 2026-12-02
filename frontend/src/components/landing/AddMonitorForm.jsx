import { useState } from "react";
import { useNavigate } from "react-router-dom";

const INTERVALS = ["30 s", "1 min", "5 min"];

// A preview of the real "add monitor" dialog; submitting sends the visitor to sign up first.
export default function AddMonitorForm() {
  const navigate = useNavigate();
  const [interval, setInterval] = useState(INTERVALS[0]);

  const handleSubmit = (e) => {
    e.preventDefault();
    navigate("/register");
  };

  return (
    <form className="add-monitor" onSubmit={handleSubmit}>
      <h3>Add a monitor</h3>
      <label>
        <span>Website or API</span>
        <input type="url" placeholder="https://yoursite.com" />
      </label>
      <fieldset>
        <legend>Check every</legend>
        <div className="add-monitor__segments">
          {INTERVALS.map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={interval === option}
              onClick={() => setInterval(option)}
            >
              {option}
            </button>
          ))}
        </div>
      </fieldset>
      <label>
        <span>Alert me at</span>
        <input type="email" placeholder="you@yoursite.com" />
      </label>
      <button type="submit" className="site-btn site-btn--ink">Start watching</button>
    </form>
  );
}
