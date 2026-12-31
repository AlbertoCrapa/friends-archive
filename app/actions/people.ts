'use server';

import { createClient, getUser } from '@/lib/supabase/server';

/** Follow or unfollow a person (TMDB id). Name/photo are kept for Home. */
export async function setFavouritePerson(
  personId: number,
  follow: boolean,
  name: string,
  photo: string | null
): Promise<{ error: string | null }> {
  const user = await getUser();
  if (!user) return { error: 'Not signed in.' };
  if (!Number.isInteger(personId) || personId <= 0) return { error: 'Unknown person.' };
  const supabase = await createClient();
  const { error } = follow
    ? await supabase
        .from('favourite_people')
        .upsert(
          { user_id: user.id, person_id: personId, name: name.slice(0, 200), photo: photo?.startsWith('https://image.tmdb.org/') ? photo : null },
          // Following twice is a no-op; there is no UPDATE policy to need.
          { onConflict: 'user_id,person_id', ignoreDuplicates: true }
        )
    : await supabase.from('favourite_people').delete().eq('user_id', user.id).eq('person_id', personId);
  // No revalidatePath: it would drop the page you go back to. lib/offline.ts notes the write.
  return { error: error ? 'Could not save. Try again.' : null };
}
