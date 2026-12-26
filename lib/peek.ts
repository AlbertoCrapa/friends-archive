// What the screen you are leaving already knows about the one you are opening:
// a face and a name, a group and who is in it. The next page's loading screen
// draws it at once, while the rest is on its way. In memory only, never saved.

export interface Peek {
  title: string;
  image?: string | null;
  /** Groups: what it is about, who is in it, and whether it is private. */
  description?: string | null;
  members?: string[];
  visibility?: string;
}

const known = new Map<string, Peek>();
const pathOf = (href: string) => href.split(/[?#]/)[0];

export const leavePeek = (href: string, peek: Peek) => void known.set(pathOf(href), peek);
export const peekAt = (pathname: string) => known.get(pathOf(pathname));
