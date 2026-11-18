/** The AgentMob mark (same design as build/icon.svg): four agent tiles, one waiting. */
export function Logo({ size = 18 }: { readonly size?: number }) {
  return (
    <svg viewBox="92 92 840 840" width={size} height={size} aria-hidden="true" className="logo">
      <defs>
        <linearGradient id="am-blue" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#6f9cf5" />
          <stop offset="1" stopColor="#3a66d1" />
        </linearGradient>
        <linearGradient id="am-amber" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f7c44a" />
          <stop offset="1" stopColor="#e08b14" />
        </linearGradient>
      </defs>
      <rect x="92" y="92" width="840" height="840" rx="190" fill="#1f2430" />
      <rect x="196" y="196" width="296" height="296" rx="58" fill="url(#am-blue)" />
      <rect x="532" y="196" width="296" height="296" rx="58" fill="url(#am-amber)" />
      <rect x="196" y="532" width="296" height="296" rx="58" fill="url(#am-blue)" />
      <rect x="532" y="532" width="296" height="296" rx="58" fill="url(#am-blue)" />
    </svg>
  );
}
