import { useEffect, useRef } from "react";

// Each dot stands for one check. A wave of passing checks rolls left to right,
// and now and then one dot fails (red ring) and recovers.
const SPACING = 22;
const DOT_RADIUS = 1.4;
const WAVE_SECONDS = 7;
const WAVE_WIDTH = 90;
const INCIDENT_EVERY_MS = 2600;
const INCIDENT_LIFE_MS = 2400;
const INK = "14, 20, 48";
const UP = "31, 157, 85";
const DOWN = "214, 69, 69";

export default function SignalGrid({ className }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas.getContext("2d");
    const isReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let width = 0;
    let height = 0;
    let frameId = 0;
    let incidents = [];
    let lastIncidentAt = 0;

    const resize = () => {
      const ratio = window.devicePixelRatio || 1;
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = width * ratio;
      canvas.height = height * ratio;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
    };

    const addIncident = (now) => {
      const columns = Math.floor(width / SPACING);
      const rows = Math.floor(height / SPACING);
      incidents.push({
        x: (1 + Math.floor(Math.random() * columns)) * SPACING,
        y: (1 + Math.floor(Math.random() * rows)) * SPACING,
        startedAt: now,
      });
      lastIncidentAt = now;
    };

    const drawDots = (waveX) => {
      for (let x = SPACING; x < width; x += SPACING) {
        const distance = Math.abs(x - waveX);
        const lift = distance < WAVE_WIDTH ? 1 - distance / WAVE_WIDTH : 0;
        context.fillStyle = lift > 0.05 ? `rgba(${UP}, ${0.15 + lift * 0.6})` : `rgba(${INK}, 0.13)`;
        for (let y = SPACING; y < height; y += SPACING) {
          context.beginPath();
          context.arc(x, y, DOT_RADIUS + lift * 0.9, 0, Math.PI * 2);
          context.fill();
        }
      }
    };

    const drawIncidents = (now) => {
      incidents = incidents.filter((incident) => now - incident.startedAt < INCIDENT_LIFE_MS);
      for (const incident of incidents) {
        const progress = (now - incident.startedAt) / INCIDENT_LIFE_MS;
        const fade = 1 - progress;
        context.fillStyle = `rgba(${DOWN}, ${fade})`;
        context.beginPath();
        context.arc(incident.x, incident.y, 3, 0, Math.PI * 2);
        context.fill();
        context.strokeStyle = `rgba(${DOWN}, ${fade * 0.5})`;
        context.lineWidth = 1.5;
        context.beginPath();
        context.arc(incident.x, incident.y, 4 + progress * 22, 0, Math.PI * 2);
        context.stroke();
      }
    };

    const draw = (now) => {
      context.clearRect(0, 0, width, height);
      const cycle = (now / 1000 / WAVE_SECONDS) % 1;
      drawDots(cycle * (width + WAVE_WIDTH * 2) - WAVE_WIDTH);
      if (isReducedMotion) return;
      if (now - lastIncidentAt > INCIDENT_EVERY_MS) addIncident(now);
      drawIncidents(now);
      frameId = requestAnimationFrame(draw);
    };

    const observer = new ResizeObserver(() => {
      resize();
      if (isReducedMotion) draw(0);
    });
    observer.observe(canvas);
    resize();
    frameId = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(frameId);
      observer.disconnect();
    };
  }, []);

  return <canvas ref={canvasRef} className={className} aria-hidden="true" />;
}
