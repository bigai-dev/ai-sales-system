import { PAGE } from "@/lib/constants/copy";
import ClientsView from "@/components/views/ClientsView";
import { getClientList } from "@/lib/queries/clients";

export const metadata = { title: PAGE.clients.title };

// Always build this page fresh: it shows live, time-sensitive data, and a
// pre-built copy went stale between saves.
export const dynamic = "force-dynamic";

export default async function ClientsPage() {
  const clientList = await getClientList();
  return <ClientsView clientList={clientList} />;
}
