import { requireUser } from '@/lib/auth';
import TripPreviewForm from '@/components/TripPreviewForm';
export default async function NewTrip() {
  await requireUser('/trips/new');
  return <TripPreviewForm/>;
}
