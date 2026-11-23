import { LegalPage } from '@/components/Legal';
import { ACCOUNT_DELETION } from '@/lib/legal';

/** Public: how to delete your account (Google Play's "delete account" link). */
export default function AccountDeletion() {
  return <LegalPage doc={ACCOUNT_DELETION} />;
}
