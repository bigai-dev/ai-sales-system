import type { Metadata } from "next";
import { notFound } from "next/navigation";
import ProposalEditor from "@/components/editor/ProposalEditor";
import { getProposalForEdit } from "@/lib/queries/proposals";

export const metadata: Metadata = { title: "Edit proposal" };

// Always read the saved proposal fresh; a remembered copy would show old text.
export const dynamic = "force-dynamic";

export default async function EditProposalPage({
  params,
}: {
  params: Promise<{ id: string; proposalId: string }>;
}) {
  const { id, proposalId } = await params;
  const found = await getProposalForEdit(proposalId);
  if (!found || found.clientId !== id) notFound();

  return (
    <ProposalEditor
      proposalId={found.id}
      clientId={found.clientId}
      clientName={found.doc.client}
      generatedAt={found.doc.generatedAt}
      output={found.doc.output}
      cohortSize={found.doc.pricing.cohortSize}
      perPaxCents={found.doc.pricing.perPaxCents}
    />
  );
}
