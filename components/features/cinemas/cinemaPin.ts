import type { Cinema } from '@/lib/cinemas';

/**
 * A cinema's pin on a Mapbox map: a real link, so it can be opened in a new
 * tab, but a plain tap moves inside the app instead of loading it all again.
 */
export function cinemaPin(cinema: Cinema, favourite: boolean, go: (href: string) => void) {
  const pin = document.createElement('a');
  pin.href = `/cinemas/${cinema.id}`;
  pin.className = favourite ? 'cinema-pin cinema-pin-favourite' : 'cinema-pin';
  pin.title = cinema.name;
  pin.setAttribute('aria-label', cinema.name);
  pin.addEventListener('click', (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    go(`/cinemas/${cinema.id}`);
  });
  return pin;
}
