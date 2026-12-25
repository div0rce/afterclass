// apps/web — the term in an archive address. A term is a label such as "Fall 2026", so its address
// carries a %20, and the router hands a page the segment as it stands in the address. Read through here,
// a page shows and asks for the term itself: "Fall 2026", not "Fall%202026".

/** The term a `[term]` segment names: decoded once, or as it stands when it is not a valid encoding. */
export function termFromParam(raw: string | readonly string[] | undefined): string {
  const segment = typeof raw === 'string' ? raw : (raw?.[0] ?? '');
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}
