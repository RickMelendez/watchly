// The Figma mark: a yellow disc with the lighthouse lamp and its beam in navy.
// The beam's right edge sits on the disc's edge, so its corners just clear the curve.
export default function WatchlyMark({ size = 26 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 26 26" aria-hidden="true">
      <circle cx="13" cy="13" r="13" fill="#FFC629" />
      <polygon points="13,11 26,7.4 26,18.6 13,15" fill="#0E1430" />
      <circle cx="13" cy="13" r="3.8" fill="#0E1430" />
    </svg>
  );
}
