// Did the browser's Back (or Forward) bring us to this page? Then it is a page
// you already had: it is put back as you left it, with nothing sliding in again.

let popped: string | null = null;

// Capture, to be set before the router draws the page.
if (typeof window !== 'undefined') window.addEventListener('popstate', () => (popped = window.location.pathname), true);

export const cameBack = () => typeof window !== 'undefined' && popped === window.location.pathname;
/** The page is drawn: from here on it is an ordinary one. */
export const arrived = () => void (popped = null);
