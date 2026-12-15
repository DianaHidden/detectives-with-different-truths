// Line icons from design 09 (24 × 24, stroke 1.8).
const PATHS = {
  next: "M4 12h16m-7-7 7 7-7 7",
  back: "M20 12H4m7-7-7 7 7 7",
  down: "M6 9l6 6 6-6",
  close: "M6 6l12 12M6 18 18 6",
  mail: "M4 5h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2Zm-1 2 9 6 9-6",
  wallet: "M20 9V6H5a2 2 0 0 1 0-4h12v4M3 4v15q0 2 2 2h15v-5m1-6h-5a3 3 0 0 0 0 6h5zm-5 3h.4",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      strokeWidth="1.8"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
