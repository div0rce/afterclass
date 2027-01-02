import type { Metadata } from 'next';
import { shared } from '@/og/shared';
import { ExamRoom } from '@/platform/exam';
import { arcadeGameEnabled } from '@/platform/games';

export const metadata: Metadata = shared('Eyes Down', "Cheat the exam. Don't get caught. Three exams, one GPA.");

// The operator's switch is read on every request, so turning the game on needs no rebuild.
export const dynamic = 'force-dynamic';

export default function ExamPage() {
  return <ExamRoom open={arcadeGameEnabled('exam')} />;
}
