'use server';

import { revalidatePath } from 'next/cache';
import { createClient, getUser } from '@/lib/supabase/server';
import { parseCinemaId, type Cinema } from '@/lib/cinemas';

/** Add or remove one of your cinemas. Its name and photo are kept for the profile. */
export async function setFavouriteCinema(
  cinema: Pick<Cinema, 'id' | 'name' | 'address' | 'image' | 'webticId'>,
  favourite: boolean
): Promise<{ error: string | null }> {
  const user = await getUser();
  if (!user) return { error: 'Not signed in.' };
  if (!parseCinemaId(cinema.id)) return { error: 'Unknown cinema.' };
  const supabase = await createClient();
  const { error } = favourite
    ? await supabase.from('favourite_cinemas').upsert(
        {
          user_id: user.id,
          cinema_id: cinema.id,
          name: cinema.name.slice(0, 200),
          address: cinema.address?.slice(0, 300) ?? null,
          image: cinema.image?.startsWith('https://') && cinema.image.length <= 1000 ? cinema.image : null,
          webtic_id: cinema.webticId,
        },
        { onConflict: 'user_id,cinema_id', ignoreDuplicates: true }
      )
    : await supabase.from('favourite_cinemas').delete().eq('user_id', user.id).eq('cinema_id', cinema.id);
  if (error?.message.includes('favourite_cinemas_limit')) return { error: 'You already have 30 favourite cinemas.' };
  revalidatePath('/(dashboard)/profile/[nickname]', 'page');
  return { error: error ? 'Could not save. Try again.' : null };
}
