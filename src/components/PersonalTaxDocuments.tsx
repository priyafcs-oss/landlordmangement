import { useMemo, useState } from "react";
import { Download, Paperclip, Pencil, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { useStore } from "@/lib/store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field } from "@/components/Field";
import { DocumentLink } from "@/components/DocumentLink";
import { readFileAsDataUrl } from "@/lib/files";
import { downloadCsv } from "@/lib/csv";
import { ausFinancialYear, buildFyOptions, fmtCurrency, todayISO } from "@/lib/calculations";
import {
  PERSONAL_DOCUMENT_CATEGORIES,
  type Entity,
  type PersonalDocument,
  type PersonalDocumentCategory,
} from "@/lib/types";

const ALL = "all";

/**
 * Personal (non-property) tax paperwork for one entity — donation receipts, income statements,
 * private health statements — grouped by Australian financial year so it can be handed to an
 * accountant in one go. Kept apart from property income/expenses on purpose: these go on the
 * individual return, not the rental schedule.
 */
export function PersonalTaxDocuments({ entity }: { entity: Entity }) {
  const { state, deletePersonalDocument } = useStore();
  const [fy, setFy] = useState<string>(() => ausFinancialYear(todayISO()));
  const [category, setCategory] = useState<string>(ALL);
  const [editing, setEditing] = useState<PersonalDocument | "new" | null>(null);

  const forEntity = state.personalDocuments.filter((d) => d.entityId === entity.id);
  const inFy = forEntity.filter((d) => fy === ALL || ausFinancialYear(d.documentDate) === fy);
  const shown = inFy
    .filter((d) => category === ALL || d.category === category)
    .sort((a, b) => (a.documentDate < b.documentDate ? 1 : -1));

  const totals = useMemo(() => {
    const m = new Map<string, { count: number; amount: number }>();
    for (const d of inFy) {
      const t = m.get(d.category) ?? { count: 0, amount: 0 };
      t.count += 1;
      t.amount += d.amount ?? 0;
      m.set(d.category, t);
    }
    return [...m.entries()].sort((a, b) => b[1].amount - a[1].amount);
  }, [inFy]);

  const fyOptions = [...buildFyOptions(6)].reverse();

  const exportCsv = () => {
    downloadCsv(
      `tax-documents-${entity.name.replace(/\s+/g, "-").toLowerCase()}-${fy === ALL ? "all" : fy}.csv`,
      ["Date", "Financial year", "Category", "Description", "Amount", "File", "Notes"],
      shown.map((d) => [
        d.documentDate,
        ausFinancialYear(d.documentDate),
        d.category,
        d.title,
        d.amount ?? "",
        d.fileName ?? "",
        d.notes ?? "",
      ]),
    );
  };

  return (
    <div className="space-y-4 text-sm">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="text-xs text-muted-foreground">
          Personal tax paperwork for {entity.name}: donation receipts, income statements, health
          insurance, work expenses. Kept separate from property income and costs.
        </div>
        <Button
          size="sm"
          className="gap-1 self-start sm:self-auto"
          onClick={() => setEditing("new")}
        >
          <Plus className="h-4 w-4" /> Add document
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Select value={fy} onValueChange={setFy}>
          <SelectTrigger className="w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All years</SelectItem>
            {fyOptions.map((y) => (
              <SelectItem key={y} value={y}>
                FY {y}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={category} onValueChange={setCategory}>
          <SelectTrigger className="w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All categories</SelectItem>
            {PERSONAL_DOCUMENT_CATEGORIES.map((c) => (
              <SelectItem key={c} value={c}>
                {c}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {shown.length > 0 && (
          <Button size="sm" variant="outline" className="gap-1" onClick={exportCsv}>
            <Download className="h-4 w-4" /> Export CSV
          </Button>
        )}
      </div>

      {totals.length > 0 && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {totals.map(([cat, t]) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(category === cat ? ALL : cat)}
              className={`rounded-md border p-2 text-left ${category === cat ? "border-primary bg-primary/5" : "hover:bg-muted"}`}
            >
              <div className="truncate text-[11px] text-muted-foreground">{cat}</div>
              <div className="font-medium">{t.amount ? fmtCurrency(t.amount) : "—"}</div>
              <div className="text-[11px] text-muted-foreground">
                {t.count} document{t.count === 1 ? "" : "s"}
              </div>
            </button>
          ))}
        </div>
      )}

      {shown.length === 0 ? (
        <div className="rounded-md border border-dashed p-6 text-center text-xs text-muted-foreground">
          No documents{fy === ALL ? "" : ` for FY ${fy}`}
          {category === ALL ? "" : ` in “${category}”`} yet.
        </div>
      ) : (
        <ul className="divide-y rounded-md border">
          {shown.map((d) => (
            <li key={d.id} className="flex items-start gap-3 p-3">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{d.title}</span>
                  <Badge variant="outline" className="text-[10px]">
                    {d.category}
                  </Badge>
                </div>
                <div className="text-xs text-muted-foreground">
                  {d.documentDate}
                  {d.amount != null && <> · {fmtCurrency(d.amount)}</>}
                </div>
                {d.fileName && d.fileData && (
                  <DocumentLink
                    fileName={d.fileName}
                    fileData={d.fileData}
                    className="max-w-full truncate text-xs text-primary underline"
                  >
                    <Paperclip className="mr-1 inline h-3 w-3" />
                    {d.fileName}
                  </DocumentLink>
                )}
                {d.notes && <div className="text-xs text-muted-foreground">{d.notes}</div>}
              </div>
              <div className="flex shrink-0 gap-1">
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-9 w-9"
                  aria-label="Edit"
                  onClick={() => setEditing(d)}
                >
                  <Pencil className="h-4 w-4" />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-9 w-9 text-destructive"
                  aria-label="Delete"
                  onClick={() => {
                    if (
                      confirm(`Delete "${d.title}"? This removes the record and its attached file.`)
                    ) {
                      deletePersonalDocument(d.id);
                      toast.success("Document deleted");
                    }
                  }}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <PersonalDocumentDialog
          entityId={entity.id}
          doc={editing === "new" ? undefined : editing}
          defaultCategory={category === ALL ? undefined : (category as PersonalDocumentCategory)}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

function PersonalDocumentDialog({
  entityId,
  doc,
  defaultCategory,
  onClose,
}: {
  entityId: string;
  doc?: PersonalDocument;
  defaultCategory?: PersonalDocumentCategory;
  onClose: () => void;
}) {
  const { addPersonalDocument, updatePersonalDocument } = useStore();
  const [form, setForm] = useState({
    category: (doc?.category ??
      defaultCategory ??
      PERSONAL_DOCUMENT_CATEGORIES[0]) as PersonalDocumentCategory,
    title: doc?.title ?? "",
    documentDate: doc?.documentDate ?? todayISO(),
    amount: doc?.amount != null ? String(doc.amount) : "",
    notes: doc?.notes ?? "",
    fileName: doc?.fileName ?? "",
    fileData: doc?.fileData ?? "",
  });

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    const data = await readFileAsDataUrl(f);
    // Prefill the description from the file name when it's still empty.
    setForm((s) => ({
      ...s,
      fileName: f.name,
      fileData: data,
      title: s.title || f.name.replace(/\.[^.]+$/, ""),
    }));
  };

  const save = () => {
    if (!form.title.trim()) return toast.error("Add a short description");
    if (!form.documentDate) return toast.error("Pick the document date");
    const amount = form.amount.trim() ? parseFloat(form.amount) : null;
    if (amount != null && Number.isNaN(amount)) return toast.error("Amount must be a number");
    // null (not undefined) so clearing a field actually clears it — db.ts drops undefined.
    const values = {
      entityId,
      category: form.category,
      title: form.title.trim(),
      documentDate: form.documentDate,
      amount,
      notes: form.notes.trim() || null,
      fileName: form.fileData ? form.fileName : null,
      fileData: form.fileData || null,
    };
    if (doc) updatePersonalDocument(doc.id, values);
    else addPersonalDocument(values);
    toast.success(doc ? "Document updated" : "Document saved");
    onClose();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{doc ? "Edit tax document" : "Add tax document"}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field label="File (PDF or photo)">
              {form.fileData ? (
                <div className="flex items-center gap-2 rounded-md border p-2 text-xs">
                  <DocumentLink
                    fileName={form.fileName}
                    fileData={form.fileData}
                    className="min-w-0 flex-1 truncate text-left text-primary underline"
                  >
                    <Paperclip className="mr-1 inline h-3 w-3" />
                    {form.fileName}
                  </DocumentLink>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8"
                    aria-label="Remove file"
                    onClick={() => setForm((s) => ({ ...s, fileName: "", fileData: "" }))}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              ) : (
                <Input
                  type="file"
                  accept="application/pdf,image/*"
                  onChange={(e) => void onFile(e.target.files?.[0])}
                />
              )}
            </Field>
          </div>
          <div className="sm:col-span-2">
            <Field label="Category">
              <Select
                value={form.category}
                onValueChange={(v) => setForm({ ...form, category: v as PersonalDocumentCategory })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PERSONAL_DOCUMENT_CATEGORIES.map((c) => (
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>
          <div className="sm:col-span-2">
            <Field label="Description *">
              <Input
                value={form.title}
                placeholder="e.g. Temple donation receipt"
                onChange={(e) => setForm({ ...form, title: e.target.value })}
              />
            </Field>
          </div>
          <Field label="Date on document *">
            <Input
              type="date"
              value={form.documentDate}
              onChange={(e) => setForm({ ...form, documentDate: e.target.value })}
            />
          </Field>
          <Field label="Amount ($)">
            <Input
              inputMode="decimal"
              value={form.amount}
              placeholder="Optional"
              onChange={(e) => setForm({ ...form, amount: e.target.value })}
            />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Notes">
              <Textarea
                value={form.notes}
                placeholder="e.g. DGR-registered charity, receipt no. 1234"
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
              />
            </Field>
          </div>
          {form.documentDate && (
            <div className="text-[11px] text-muted-foreground sm:col-span-2">
              Filed under FY {ausFinancialYear(form.documentDate)}.
            </div>
          )}
        </div>
        <DialogFooter className="gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save}>{doc ? "Save" : "Add document"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
