'use client';

// What the world made of it: each source's own mark and number, the awards, and
// a few reviews. The same block in the group's sheet and in the one for a title
// you do not have yet.

import { ArrowUpRight, Star, Trophy } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import type { Critics } from '@/lib/ratings';
import type { ItemStory } from '@/types';

/** Brand marks from Simple Icons (CC0), on their 24x24 box. */
const MARKS: Record<string, { color: string; path: string }> = {
  'IMDb': { color: '#f5c518', path: 'M22.3781 0H1.6218C.7411.0583.0587.7437.0018 1.5953l-.001 20.783c.0585.8761.7125 1.543 1.5559 1.6191A.337.337 0 0 0 1.6016 24h20.7971a.4579.4579 0 0 0 .0437-.002c.8727-.0768 1.5568-.8271 1.5568-1.7085V1.7098c0-.8914-.696-1.6416-1.584-1.7078A.3294.3294 0 0 0 22.3781 0zm0 .496a1.2144 1.2144 0 0 1 1.1252 1.2139v20.5797c0 .6377-.4875 1.1602-1.1045 1.2145H1.6016c-.5967-.0543-1.0645-.5297-1.1053-1.1258V1.6284C.5371 1.0185 1.0184.5364 1.6217.496h20.7564zM4.7954 8.2603v7.3636H2.8899V8.2603h1.9055zm6.5367 0v7.3636H9.6707v-4.9704l-.6711 4.9704H7.813l-.6986-4.8618-.0066 4.8618h-1.668V8.2603h2.468c.0748.4476.1492.9694.2307 1.5734l.2712 1.8713.4407-3.4447h2.4817zm2.9772 1.3289c.0742.0404.122.108.1417.2034.0279.0953.0345.3118.0345.6442v2.8548c0 .4881-.0345.7867-.0955.8954-.0609.1152-.2304.1695-.5018.1695V9.5211c.204 0 .3457.0205.4211.0681zm-.0211 6.0347c.4543 0 .8006-.0265 1.0245-.0742.2304-.0477.4204-.1357.5694-.2648.1556-.1218.2642-.298.3251-.5219.0611-.2238.1021-.6648.1021-1.3224v-2.5832c0-.6986-.0271-1.1668-.0742-1.4039-.041-.237-.1431-.4543-.3126-.6437-.1695-.1973-.4198-.3324-.7456-.421-.3191-.0808-.8542-.1285-1.7694-.1285h-1.4244v7.3636h2.3051zm5.14-1.7827c0 .3523-.0199.5762-.0544.6708-.033.0947-.1894.1424-.3046.1424-.1086 0-.19-.0477-.2238-.1351-.041-.0887-.0609-.2986-.0609-.6238v-1.9469c0-.3324.0199-.5423.0543-.6237.0338-.0808.1086-.122.2171-.122.1153 0 .2709.0412.3114.1425.041.0947.0609.2986.0609.6032v1.8926zm-2.4747-5.5809v7.3636h1.7157l.1152-.4675c.1556.1894.3251.3324.5152.4271.1828.0881.4608.1357.678.1357.3047 0 .5629-.0748.7802-.237.2165-.1562.3589-.3462.4198-.5628.0543-.2173.0887-.543.0887-.9841v-2.0675c0-.4409-.0139-.7324-.0344-.8681-.0199-.1357-.0742-.2781-.1695-.4204-.1021-.1425-.2437-.251-.4272-.3325-.1834-.0742-.3999-.1152-.6576-.1152-.2172 0-.4952.0477-.6846.1285-.1835.0887-.353.2238-.5086.4007V8.2603h-1.8309z' },
  'Rotten Tomatoes': { color: '#fa320a', path: 'M5.866 0L4.335 1.262l2.082 1.8c-2.629-.989-4.842 1.4-5.012 2.338 1.384-.323 2.24-.422 3.344-.335-7.042 4.634-4.978 13.148-1.434 16.094 5.784 4.612 13.77 3.202 17.91-1.316C27.26 13.363 22.993.65 10.86 2.766c.107-1.17.633-1.503 1.243-1.602-.89-1.493-3.67-.734-4.556 1.374C7.52 2.602 5.866 0 5.866 0zM4.422 7.217H6.9c2.673 0 2.898.012 3.55.202 1.06.307 1.868.973 2.313 1.904.05.106.092.206.13.305l7.623.008.027 2.912-2.745-.024v7.549l-2.982-.016v-7.522l-2.127.016a2.92 2.92 0 0 1-1.056 1.134c-.287.176-.3.19-.254.264.127.2 2.125 3.642 2.125 3.659l-3.39.019-2.013-3.376c-.034-.047-.122-.068-.344-.084l-.297-.02.037 3.48-3.075-.038zm3.016 2.288l.024.338c.014.186.024.729.024 1.206v.867l.582-.025c.32-.013.695-.049.833-.078.694-.146 1.048-.478 1.087-1.018.027-.378-.063-.636-.303-.87-.318-.309-.761-.416-1.733-.418Z' },
  'Metacritic': { color: '#ffcc33', path: 'M11.99 0A12 12 0 1 0 24 12v-.014A12 12 0 0 0 11.99 0Zm-.055 2.564a9.399 9.399 0 0 1 9.407 9.389v.01a9.399 9.399 0 1 1-9.408-9.399Zm-1.61 17.198 2.046-2.046-3.94-3.94c-.165-.166-.345-.373-.442-.608-.221-.47-.318-1.203.221-1.742.664-.664 1.548-.387 2.406.47l3.788 3.788 2.046-2.046-3.954-3.954a2.48 2.48 0 0 1-.456-.622c-.263-.539-.25-1.216.235-1.7.677-.678 1.562-.429 2.544.553l3.677 3.677 2.046-2.046-3.982-3.982c-2.018-2.018-3.912-1.949-5.212-.65-.498.499-.802 1.024-.954 1.618a4.026 4.026 0 0 0-.055 1.686l-.027.028c-.996-.414-2.13-.166-3 .705-1.162 1.161-1.12 2.392-.982 3.11l-.042.043-1.009-.816-1.77 1.77a64.1 64.1 0 0 1 2.213 2.1z' },
  'TMDB members': { color: '#01b4e4', path: 'M6.62 12a2.291 2.291 0 0 1 2.292-2.295h-.013A2.291 2.291 0 0 1 11.189 12a2.291 2.291 0 0 1-2.29 2.291h.013A2.291 2.291 0 0 1 6.62 12zm10.72-4.062h4.266a2.291 2.291 0 0 0 2.29-2.291 2.291 2.291 0 0 0-2.29-2.296H17.34a2.291 2.291 0 0 0-2.291 2.296 2.291 2.291 0 0 0 2.29 2.29zM2.688 20.645h8.285a2.291 2.291 0 0 0 2.291-2.292 2.291 2.291 0 0 0-2.29-2.295H2.687a2.291 2.291 0 0 0-2.291 2.295 2.291 2.291 0 0 0 2.29 2.292zm10.881-6.354h.81l1.894-4.586H15.19l-1.154 3.008h-.013l-1.135-3.008h-1.154zm4.208 0h1.011V9.705h-1.011zm2.878 0h3.235v-.93h-2.223v-.933h1.99v-.934h-1.99v-.855h2.107v-.934h-3.112zM1.31 7.941h1.01V4.247h1.31v-.895H0v.895h1.31zm3.747 0h1.011V5.959h1.958v1.984h1.011v-4.59h-1.01v1.711H6.061V3.351H5.057zm5.348 0h3.242v-.933H11.41v-.934h1.99v-.933h-1.99v-.856h2.107v-.934h-3.112zM.162 14.296h1.005v-3.52h.013l1.167 3.52h.765l1.206-3.52h.013v3.52h1.011v-4.59H3.82L2.755 12.7h-.013L1.686 9.705H.156zm14.534 6.353h1.641a3.188 3.188 0 0 0 .98-.149 2.531 2.531 0 0 0 .824-.437 2.123 2.123 0 0 0 .567-.713 2.193 2.193 0 0 0 .223-.983 2.399 2.399 0 0 0-.218-1.07 1.958 1.958 0 0 0-.586-.716 2.405 2.405 0 0 0-.873-.392 4.349 4.349 0 0 0-1.046-.13h-1.519zm1.013-3.656h.596a2.26 2.26 0 0 1 .606.08 1.514 1.514 0 0 1 .503.244 1.167 1.167 0 0 1 .34.412 1.28 1.28 0 0 1 .13.587 1.546 1.546 0 0 1-.13.658 1.127 1.127 0 0 1-.347.433 1.41 1.41 0 0 1-.518.238 2.797 2.797 0 0 1-.649.07h-.538zm4.686 3.656h1.88a2.997 2.997 0 0 0 .613-.064 1.735 1.735 0 0 0 .554-.214 1.221 1.221 0 0 0 .402-.39 1.105 1.105 0 0 0 .155-.606 1.188 1.188 0 0 0-.071-.415 1.01 1.01 0 0 0-.204-.34 1.087 1.087 0 0 0-.317-.24 1.297 1.297 0 0 0-.413-.13v-.012a1.203 1.203 0 0 0 .575-.366.962.962 0 0 0 .216-.648 1.081 1.081 0 0 0-.149-.603 1.022 1.022 0 0 0-.389-.354 1.673 1.673 0 0 0-.54-.169 4.463 4.463 0 0 0-.6-.041h-1.712zm1.011-3.734h.687a1.4 1.4 0 0 1 .24.022.748.748 0 0 1 .22.075.432.432 0 0 1 .16.147.418.418 0 0 1 .061.236.47.47 0 0 1-.055.233.433.433 0 0 1-.146.156.62.62 0 0 1-.204.084 1.058 1.058 0 0 1-.23.026h-.745zm0 1.835h.765a1.96 1.96 0 0 1 .266.02 1.015 1.015 0 0 1 .26.07.519.519 0 0 1 .204.152.406.406 0 0 1 .08.26.481.481 0 0 1-.06.253.519.519 0 0 1-.16.168.62.62 0 0 1-.217.09 1.155 1.155 0 0 1-.237.027H21.4z' },
};

/** Under 60% the tomato is rotten, and a bright red one would say the opposite. */
const isRotten = (source: string, value: string) => source === 'Rotten Tomatoes' && parseInt(value, 10) < 60;

function Mark({ source, value }: { source: string; value: string }) {
  const mark = MARKS[source];
  if (!mark) return <Star className="h-6 w-6 shrink-0 text-stone-400" aria-hidden />;
  return (
    <svg viewBox="0 0 24 24" className="h-6 w-6 shrink-0" fill={isRotten(source, value) ? '#8fae3c' : mark.color} aria-hidden>
      <path d={mark.path} />
    </svg>
  );
}

const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 0 });
const TILE = 'flex min-h-[58px] items-center gap-2.5 rounded-[var(--radius-md)] border border-white/[0.08] bg-white/[0.03] px-3 py-2';

export function CriticScores({ score, critics, loading, className = '' }: { score?: ItemStory['score']; critics: Critics; loading: boolean; className?: string }) {
  const tiles: { source: string; value: string; of: string; note: string; url?: string }[] = critics.ratings.map((r) => ({
    source: r.source,
    value: r.value,
    of: r.source === 'IMDb' ? '/10' : r.source === 'Metacritic' ? '/100' : '',
    note: r.votes ? `${r.source} · ${compact.format(r.votes)}` : r.source,
    url: r.url,
  }));
  if (score) {
    tiles.push({
      source: score.label,
      value: score.value.toFixed(1),
      of: '/10',
      note: score.count ? `${score.label.replace(' members', '')} · ${compact.format(score.count)}` : score.label,
    });
  }
  if (tiles.length === 0 && !loading) return null;

  return (
    <section aria-label="Scores" className={className}>
      <ul className="grid grid-cols-2 gap-2">
        {tiles.map((t) => {
          const body = (
            <>
              <Mark source={t.source} value={t.value} />
              <span className="min-w-0">
                <span className="block text-[17px] font-semibold leading-tight tabular-nums text-stone-50">
                  {t.value}
                  <span className="text-[11px] font-normal text-stone-500">{t.of}</span>
                </span>
                <span className="block text-[11px] leading-tight text-stone-400">{t.note}</span>
              </span>
            </>
          );
          return (
            <li key={t.source} className="min-w-0">
              {t.url ? (
                <a href={t.url} target="_blank" rel="noopener noreferrer" title={`Open on ${t.source}`} className={`${TILE} transition-colors hover:border-white/20 hover:bg-white/[0.06]`}>
                  {body}
                </a>
              ) : (
                <div className={TILE}>{body}</div>
              )}
            </li>
          );
        })}
        {/* The usual three, held while they load so the page below stays put. */}
        {loading && [0, 1, 2].map((i) => <li key={i} aria-hidden><Skeleton className="h-[58px] rounded-[var(--radius-md)]" /></li>)}
      </ul>
      {critics.awards && (
        <p className="mt-2.5 flex items-start gap-2 text-[12.5px] leading-relaxed text-stone-300">
          <Trophy className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warn-400" aria-hidden />
          {critics.awards}
        </p>
      )}
    </section>
  );
}

export function CriticReviews({ critics }: { critics: Critics }) {
  // Series keep their Rotten Tomatoes reviews under each season, so those get the main page.
  const pages = critics.ratings.flatMap(({ source, url }): { name: string; url: string }[] => {
    if (!url || source === 'IMDb') return [];
    if (source === 'Metacritic') return [{ name: source, url: `${url}/critic-reviews/` }];
    return [{ name: source, url: url.includes('/m/') ? `${url}/reviews` : url }];
  });
  if (critics.reviews.length === 0 && pages.length === 0) return null;

  return (
    <section className="mt-5">
      <h3 className="label-quiet">Reviews</h3>
      {pages.length > 0 && (
        <p className="mt-1.5 flex flex-wrap gap-x-4 text-[12.5px] text-stone-400">
          {pages.map((p) => (
            <a key={p.name} href={p.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center gap-1 text-stone-300 underline decoration-dotted underline-offset-4 hover:text-stone-50">
              Critics on {p.name} <ArrowUpRight className="h-3 w-3" aria-hidden />
            </a>
          ))}
        </p>
      )}
      {critics.reviews.length > 0 && (
        <>
          <ul className="swipe-row sheet-row mt-2 flex gap-2 overflow-x-auto overflow-y-hidden">
            {critics.reviews.map((r) => (
              <li key={r.url} className="w-[17rem] max-w-[85%] shrink-0 rounded-[var(--radius-md)] border border-white/[0.06] bg-white/[0.02] p-3">
                <p className="flex items-center justify-between gap-2 text-[12.5px]">
                  <span className="truncate font-semibold text-stone-200">{r.author}</span>
                  <span className="shrink-0 tabular-nums text-stone-300">{r.rating}<span className="text-stone-500">/10</span></span>
                </p>
                <p className="mt-1 line-clamp-5 text-[13px] leading-relaxed text-stone-400 [overflow-wrap:anywhere]">{r.text}</p>
                <a href={r.url} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex min-h-8 items-center gap-1 text-[12px] text-stone-300 hover:text-stone-50">
                  Read it all <ArrowUpRight className="h-3 w-3" aria-hidden />
                </a>
              </li>
            ))}
          </ul>
          <p className="mt-1.5 text-[11px] text-stone-500">Written by TMDB members. They can contain spoilers.</p>
        </>
      )}
    </section>
  );
}
