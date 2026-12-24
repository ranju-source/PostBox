/** A letter going into the slot of a post box. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <path d="M8 30C8 16.7 18.7 6 32 6s24 10.700 24 24v22a6 6 0 0 1-6 6H14a6 6 0 0 1-6-6Z" fill="var(--logo-body, #14756c)" />
      <path d="M20 12.500h24V33H20z" fill="#f4fbf8" />
      <path d="m20 12.500 12 10 12-10" fill="none" stroke="#f0a93b" strokeWidth="3" strokeLinejoin="round" />
      <rect x="14" y="31" width="36" height="6" rx="3" fill="#0a3f3b" />
      <rect x="24" y="45" width="16" height="4" rx="2" fill="#f4fbf8" opacity=".55" />
    </svg>
  );
}
