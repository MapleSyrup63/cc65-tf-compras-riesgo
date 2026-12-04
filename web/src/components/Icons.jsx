const P = ({ children, size = 18, ...r }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...r}>{children}</svg>
)
export const IDash = (p) => <P {...p}><rect x="3" y="3" width="7" height="9" rx="1.5" /><rect x="14" y="3" width="7" height="5" rx="1.5" /><rect x="14" y="12" width="7" height="9" rx="1.5" /><rect x="3" y="16" width="7" height="5" rx="1.5" /></P>
export const ISim = (p) => <P {...p}><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></P>
export const ITrain = (p) => <P {...p}><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2" /></P>
export const ICluster = (p) => <P {...p}><circle cx="12" cy="12" r="2.5" /><circle cx="4.5" cy="5" r="2" /><circle cx="19.5" cy="5" r="2" /><circle cx="12" cy="20" r="2" /><path d="M6 6l4.5 4M18 6l-4.5 4M12 14.5V18" /></P>
export const ILogout = (p) => <P {...p}><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" /></P>
export const IShield = (p) => <P {...p}><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" /><path d="M9 12l2 2 4-4" /></P>
export const IBolt = (p) => <P {...p}><path d="M13 2L4 14h7l-1 8 9-12h-7z" /></P>
export const IMark = ({ size = 20 }) => <svg width={size} height={size} viewBox="0 0 32 32"><path d="M6 22l6-8 5 5 9-11" fill="none" stroke="#22d3ee" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /><circle cx="26" cy="8" r="3" fill="#f5a524" /></svg>
