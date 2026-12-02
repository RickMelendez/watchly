// Three by three checks with one in the brand colour: the same idea as the signal grid.
const DOTS = [0, 1, 2].flatMap((row) => [0, 1, 2].map((column) => ({ row, column })));

export default function WatchlyMark({ size = 26 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 26 26" aria-hidden="true">
      <rect width="26" height="26" rx="7" fill="#0E1430" />
      {DOTS.map(({ row, column }) => {
        const isLit = row === 1 && column === 2;
        return (
          <circle
            key={`${row}-${column}`}
            cx={7 + column * 6}
            cy={7 + row * 6}
            r="1.8"
            fill={isLit ? "#FFC629" : "#FFFFFF"}
            opacity={isLit ? 1 : 0.55}
          />
        );
      })}
    </svg>
  );
}
