// Your favourite cinemas, as the Cinema shape the rest of the app speaks.
// Works with the browser and the server client; RLS returns only your own rows.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Cinema } from '@/lib/cinemas';

/** Newest first. [] on any error, including "the table isn't there yet". */
export async function favouriteCinemas(supabase: SupabaseClient): Promise<Cinema[]> {
  const { data } = await supabase
    .from('favourite_cinemas')
    .select('cinema_id, name, address, image, webtic_id')
    .order('created_at', { ascending: false });
  return (data ?? []).map((f) => {
    const [lat, lon] = f.cinema_id.split('_').map(Number);
    return {
      id: f.cinema_id, name: f.name, lat, lon, address: f.address, image: f.image, webticId: f.webtic_id,
      website: null, phone: null, screens: null, wikidata: null,
    };
  });
}
