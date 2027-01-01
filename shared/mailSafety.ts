// Stub mirroring current behaviour (MIN-90 RED step).
export const isPlainEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)
export const sanitizeApplicantName = (v: string) => v
