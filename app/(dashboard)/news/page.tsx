import { NewsPage } from '@/components/features/news/NewsPage';
import { loadDispatch } from '@/lib/dispatch';

export const metadata = { title: 'News' };

export default async function News() {
  const edition = await loadDispatch();
  // The layout redirects signed-out visitors; pages render alongside it.
  if (!edition) return null;
  if (edition.stories.length === 0) {
    return <p className="py-16 text-center text-stone-300">No newsroom answered. Reload in a few minutes.</p>;
  }
  return <NewsPage {...edition} />;
}
