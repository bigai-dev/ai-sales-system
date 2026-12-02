import { desc, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { clients, proposals } from "@/db/schema";
import { pricingFor, type ProposalDoc } from "@/lib/exporters/proposal";

export type ProposalListItem = {
  id: string;
  cohortSize: number;
  totalCents: number;
  venue: "on_site" | "remote" | "hybrid";
  generatedAt: number;
};

export async function getProposalsByClient(clientId: string): Promise<ProposalListItem[]> {
  const rows = await db
    .select({
      id: proposals.id,
      cohortSize: proposals.cohortSize,
      totalCents: proposals.totalCents,
      venue: proposals.venue,
      generatedAt: proposals.generatedAt,
    })
    .from(proposals)
    .where(eq(proposals.clientId, clientId))
    .orderBy(desc(proposals.generatedAt));
  return rows;
}

export async function getProposalDoc(id: string): Promise<ProposalDoc | null> {
  const [row] = await db.select().from(proposals).where(eq(proposals.id, id));
  if (!row) return null;
  const [client] = await db
    .select({ name: clients.name })
    .from(clients)
    .where(eq(clients.id, row.clientId));
  if (!client) return null;

  // Totals always follow the stored headcount and price per person, so an
  // edited price can never disagree with the figures printed under it.
  const pricing = pricingFor(row.cohortSize, row.perPaxCents);

  return {
    client: client.name,
    generatedAt: row.generatedAt,
    output: row.output,
    pricing,
  };
}

/** One proposal with what the editor needs: its client and the document. */
export async function getProposalForEdit(
  id: string,
): Promise<{ id: string; clientId: string; doc: ProposalDoc } | null> {
  const [row] = await db
    .select({ id: proposals.id, clientId: proposals.clientId })
    .from(proposals)
    .where(eq(proposals.id, id));
  if (!row) return null;
  const doc = await getProposalDoc(id);
  if (!doc) return null;
  return { id: row.id, clientId: row.clientId, doc };
}
