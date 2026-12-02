"use server";
import { refreshTag } from "@/lib/cache";
import { routes } from "@/lib/constants/routes";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db/client";
import { clients } from "@/db/schema";
import { parseMoney } from "@/db/lib/money";
import type { Result } from "@/lib/types";
import type { DecisionMaker, ClientSize } from "@/lib/types/client";

// NOTE: do not re-export `DecisionMaker` (or any type) from this file.
// Next.js's server-actions loader treats every export in a `"use server"`
// file as a runtime action and emits `export { DecisionMaker }` which
// crashes at load time because TypeScript types don't exist at runtime.
// Importers should pull `DecisionMaker` directly from `@/lib/types/client`.

function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}

export type NewClientInput = {
  name: string;
  contactName: string;
  contactRole?: string;
  industry?: string;
  size?: ClientSize;
  employees?: number;
  devCount?: number;
  arr?: string; // "RM 70K" — workshop value (excl. SST)
  // Stage is no longer set here: a client's stage is derived from its deals.
  health?: number;
  products?: string[];
};

export async function createClient(input: NewClientInput): Promise<Result<{ id: string }>> {
  if (!input.name.trim()) return { ok: false, error: "Name is required" };
  if (!input.contactName.trim()) return { ok: false, error: "Contact is required" };

  const exists = await db
    .select({ id: clients.id })
    .from(clients)
    .where(eq(clients.name, input.name.trim()));
  if (exists.length > 0) return { ok: false, error: "Client with that name already exists" };
  if (input.arr?.trim() && parseMoney(input.arr) <= 0) {
    return { ok: false, error: 'Could not read that amount. Type it like "70000" or "RM 70K".' };
  }

  const [row] = await db
    .insert(clients)
    .values({
      name: input.name.trim(),
      initials: initialsOf(input.name),
      contactName: input.contactName.trim(),
      contactRole: input.contactRole?.trim() || null,
      industry: input.industry?.trim() || null,
      size: input.size ?? "Mid-market",
      employees: input.employees ?? null,
      devCount: input.devCount ?? null,
      arrCents: input.arr ? parseMoney(input.arr) : 0,
      health: input.health ?? 50,
      products: input.products ?? [],
      gradient: "",
      lastActivityAt: Date.now(),
    })
    .returning({ id: clients.id });

  refreshTag("clients");
  refreshTag("dashboard-kpis");
  revalidatePath("/clients");
  revalidatePath(routes.today());
  return { ok: true, data: { id: row.id } };
}

export type ClientPatch = Partial<NewClientInput>;

export async function updateClient(id: string, patch: ClientPatch): Promise<Result> {
  const set: Partial<typeof clients.$inferInsert> = {};
  if (patch.name !== undefined) {
    set.name = patch.name.trim();
    set.initials = initialsOf(patch.name);
  }
  if (patch.contactName !== undefined) set.contactName = patch.contactName.trim();
  if (patch.contactRole !== undefined) set.contactRole = patch.contactRole.trim() || null;
  if (patch.industry !== undefined) set.industry = patch.industry.trim() || null;
  if (patch.size !== undefined) set.size = patch.size;
  if (patch.employees !== undefined) set.employees = patch.employees;
  if (patch.arr !== undefined) {
    if (patch.arr.trim() && parseMoney(patch.arr) <= 0) {
      return { ok: false, error: 'Could not read that amount. Type it like "70000" or "RM 70K".' };
    }
    set.arrCents = parseMoney(patch.arr);
  }
  if (patch.health !== undefined) set.health = patch.health;
  if (patch.products !== undefined) set.products = patch.products;
  set.lastActivityAt = Date.now();

  await db.update(clients).set(set).where(eq(clients.id, id));
  refreshTag("clients");
  refreshTag("dashboard-kpis");
  revalidatePath("/clients");
  revalidatePath(`/clients/${id}`);
  return { ok: true };
}

export type DiscoveryPatch = {
  goals?: string;
  painPoints?: string;
  currentStack?: string[];
  decisionMakers?: DecisionMaker[];
  budgetSignal?: string;
  timelineSignal?: string;
  source?: "referral" | "cold_inbound" | "event" | "linkedin" | "warm_intro" | "other" | "";
  notes?: string;
};

export async function updateClientDiscovery(
  id: string,
  patch: DiscoveryPatch,
): Promise<Result> {
  const set: Partial<typeof clients.$inferInsert> = {};
  if (patch.goals !== undefined) set.goals = patch.goals.trim() || null;
  if (patch.painPoints !== undefined) set.painPoints = patch.painPoints.trim() || null;
  if (patch.currentStack !== undefined) {
    set.currentStack = patch.currentStack
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 12);
  }
  if (patch.decisionMakers !== undefined) {
    set.decisionMakers = patch.decisionMakers
      .filter((dm) => dm.name.trim())
      .map((dm) => ({
        name: dm.name.trim(),
        role: dm.role.trim(),
        stance: dm.stance,
      }))
      .slice(0, 8);
  }
  if (patch.budgetSignal !== undefined)
    set.budgetSignal = patch.budgetSignal.trim() || null;
  if (patch.timelineSignal !== undefined)
    set.timelineSignal = patch.timelineSignal.trim() || null;
  if (patch.source !== undefined) {
    set.source = patch.source ? patch.source : null;
  }
  if (patch.notes !== undefined) set.notes = patch.notes.trim() || null;
  set.lastActivityAt = Date.now();

  await db.update(clients).set(set).where(eq(clients.id, id));
  refreshTag("clients");
  revalidatePath(`/clients/${id}`);
  return { ok: true };
}

export async function deleteClient(id: string): Promise<Result> {
  await db.delete(clients).where(eq(clients.id, id));
  refreshTag("clients");
  refreshTag("pipeline");
  refreshTag("dashboard-kpis");
  revalidatePath("/clients");
  revalidatePath(routes.deals());
  return { ok: true };
}
