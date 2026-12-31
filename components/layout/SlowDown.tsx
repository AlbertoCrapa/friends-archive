/** Shown instead of a page to somebody opening them faster than a person can read. */
export function SlowDown() {
  return <p role="status" className="py-16 text-center text-[15px] text-stone-300">You opened a lot of pages at once. Wait a minute, then reload.</p>;
}
