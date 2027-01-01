// A household's page (docs/HOUSEHOLD.md §7): the shared room, chores, groceries and who paid what.
import type { Metadata } from 'next';
import { HouseholdPage } from '@/platform/household';

// It belongs to an account: there is nothing here for a search engine to read.
export const metadata: Metadata = { title: 'Home', robots: { index: false, follow: false } };

export default function Page() {
  return <HouseholdPage />;
}
