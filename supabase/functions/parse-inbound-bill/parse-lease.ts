import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { matchProperty } from "./property-match.ts";
import { buildDocumentParts, callGeminiJSON } from "./gemini.ts";
import type { NormalizedBillInput, ParsedLeaseFields, ProposalParseResult } from "./types.ts";
import { isDuplicateEmailMessageId, findByEmailMessageId } from "./idempotency.ts";

const LEASE_PROMPT = `You are extracting structured tenancy data from a residential lease/rent agreement (or lease renewal) email for an Australian rental property.
Extract the fields defined in the response schema as strict JSON.
- leaseStart, leaseExpiry must be formatted YYYY-MM-DD, or null if not stated.
- leaseDuration should be "6 Months", "12 Months", or "Periodic" if it can be inferred from the dates/wording, else null.
- email, phone, bondAmount should be null if not stated. phone is the (first) tenant's phone number.
- pets_allowed: true if the agreement permits the tenant to keep any pet/animal (e.g. an "additional term" or pets clause naming animals), false if it explicitly says no pets, null if not addressed.
- pets_description: the animals as stated, short (e.g. "3 dogs", "1 cat and 1 small dog") — null if none stated.
- max_occupants: the maximum number of people permitted to ordinarily live at the premises, as an integer — null if not stated.
- additional_tenants: every tenant named on the agreement OTHER than the first ("name"), with email/phone if given — empty list if only one tenant.
- additional_terms: any additional/special terms the parties added to the standard form, verbatim or lightly condensed, separated by newlines — null if none. Do not include the standard printed clauses.
- document_date: the date the agreement was signed/prepared, distinct from leaseStart — null if not stated.
- managing_agent_name: the real estate agency that prepared/sent the lease, if any — null for a self-managed landlord (do not guess or invent one).
- confidence is YOUR OWN 0-1 estimate of how certain this extraction is, based on how clearly each field was stated in the source. Use 1.0 only when every field was explicit and unambiguous; lower it when you had to infer or guess.`;

const LEASE_SCHEMA = {
  type: "OBJECT",
  properties: {
    name: { type: "STRING" },
    email: { type: "STRING", nullable: true },
    phone: { type: "STRING", nullable: true },
    rentAmount: { type: "NUMBER" },
    rentFrequency: { type: "STRING", enum: ["Weekly", "Fortnightly", "Monthly"] },
    leaseStart: { type: "STRING", nullable: true },
    leaseExpiry: { type: "STRING", nullable: true },
    leaseDuration: { type: "STRING", enum: ["6 Months", "12 Months", "Periodic"], nullable: true },
    bondAmount: { type: "NUMBER", nullable: true },
    pets_allowed: { type: "BOOLEAN", nullable: true },
    pets_description: { type: "STRING", nullable: true },
    max_occupants: { type: "INTEGER", nullable: true },
    additional_tenants: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING" },
          email: { type: "STRING", nullable: true },
          phone: { type: "STRING", nullable: true },
        },
        required: ["name"],
      },
    },
    additional_terms: { type: "STRING", nullable: true },
    property_address: { type: "STRING" },
    document_date: { type: "STRING", nullable: true },
    managing_agent_name: { type: "STRING", nullable: true },
    confidence: { type: "NUMBER" },
  },
  required: ["name", "rentAmount", "rentFrequency", "property_address", "confidence"],
};

async function callGemini(input: NormalizedBillInput): Promise<ParsedLeaseFields> {
  const apiKey = Deno.env.get("GEMINI_API_KEY");
  if (!apiKey) throw new Error("GEMINI_API_KEY is not configured");
  const parts = buildDocumentParts(LEASE_PROMPT, input);
  return callGeminiJSON<ParsedLeaseFields>(apiKey, parts, LEASE_SCHEMA);
}

function validateParsed(parsed: ParsedLeaseFields): string | null {
  if (!parsed.name || typeof parsed.name !== "string") return "Missing tenant name";
  if (typeof parsed.rentAmount !== "number" || !(parsed.rentAmount > 0)) return "Missing or invalid rent amount";
  return null;
}

export async function parseLeaseAgreement(
  supabase: SupabaseClient,
  input: NormalizedBillInput,
  emailMessageId: string | null,
): Promise<ProposalParseResult> {
  if (emailMessageId) {
    const { data: existing } = await supabase
      .from("ai_intake_proposals")
      .select("id")
      .eq("emailMessageId", emailMessageId)
      .maybeSingle();
    if (existing) return { ok: true, proposalId: existing.id };
  }

  let parsed: ParsedLeaseFields;
  try {
    parsed = await callGemini(input);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Gemini extraction failed" };
  }

  const validationError = validateParsed(parsed);
  if (validationError) return { ok: false, error: validationError };

  const matchedPropertyId = await matchProperty(supabase, parsed.property_address ?? "");

  const row = {
    id: `prop_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`,
    kind: "tenant_lease",
    status: "pending",
    propertyId: matchedPropertyId,
    rawPropertyAddress: parsed.property_address,
    sourceSubject: input.subject,
    emailMessageId,
    sourceFileName: input.pdfFileName,
    sourceFileData: input.pdfStoragePath,
    sourceEmailBody: input.textBody,
    documentDate: parsed.document_date ?? undefined,
    providerName: parsed.managing_agent_name ?? undefined,
    payload: {
      name: parsed.name,
      email: parsed.email ?? undefined,
      phone: parsed.phone ?? undefined,
      rentAmount: parsed.rentAmount,
      rentFrequency: parsed.rentFrequency,
      leaseStart: parsed.leaseStart ?? undefined,
      leaseExpiry: parsed.leaseExpiry ?? undefined,
      leaseDuration: parsed.leaseDuration ?? undefined,
      bondAmount: parsed.bondAmount ?? undefined,
      petsAllowed: parsed.pets_allowed ?? undefined,
      petsDescription: parsed.pets_description ?? undefined,
      maxOccupants: parsed.max_occupants ?? undefined,
      additionalTenants: (parsed.additional_tenants ?? [])
        .filter((t) => t?.name?.trim())
        .map((t) => ({ name: t.name.trim(), email: t.email ?? undefined, phone: t.phone ?? undefined })),
      additionalLeaseTerms: parsed.additional_terms ?? undefined,
      confidence: parsed.confidence,
    },
  };

  const { error } = await supabase.from("ai_intake_proposals").insert(row);
  if (error) {
    if (emailMessageId && isDuplicateEmailMessageId(error)) {
      const existing = await findByEmailMessageId(supabase, "ai_intake_proposals", emailMessageId);
      if (existing) return { ok: true, proposalId: existing.id };
    }
    return { ok: false, error: error.message };
  }

  return { ok: true, proposalId: row.id };
}
