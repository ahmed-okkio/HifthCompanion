import { defaultLocale, isLocale } from '@/lib/i18n/config';
import { getDictionary } from '@/lib/i18n/dictionaries';
import ProgressScreen from '@/components/progress/ProgressScreen';

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props) {
  const { locale } = await params;
  return { title: getDictionary(isLocale(locale) ? locale : defaultLocale)['nav.progress'] };
}

/** /progress — how each memorized page is holding, and what to revise next. Static shell, client reads. */
export default function ProgressPage() {
  return <ProgressScreen />;
}
