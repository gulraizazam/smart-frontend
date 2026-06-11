import { Card } from '@/components/ui/card';
import { WhatsAppInbox } from '@/components/whatsapp/inbox';
import { usePermissions } from '@/lib/permissions';

export default function WhatsAppPage() {
  const { has } = usePermissions();

  if (!has('whatsapp.inbox.view')) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">WhatsApp</h1>
          <p className="mt-2 text-13 text-fg-muted">
            You don't have permission to view the WhatsApp inbox.
          </p>
        </Card>
      </div>
    );
  }

  return <WhatsAppInbox />;
}
