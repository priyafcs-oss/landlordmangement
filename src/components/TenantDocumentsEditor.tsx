import { useState } from "react";
import { X, Paperclip } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DocumentLink } from "@/components/DocumentLink";
import { readFileAsDataUrl } from "@/lib/files";
import { uid } from "@/lib/constants";
import { todayISO } from "@/lib/calculations";
import {
  TENANT_DOCUMENT_CATEGORIES,
  type TenantDocument,
  type TenantDocumentCategory,
} from "@/lib/types";

/**
 * Application-time paperwork (ID, income proof, references, ...) filed against one tenant. Only
 * edits the list in the parent's form state — nothing is stored until the parent saves the tenant.
 */
export function TenantDocumentsEditor({
  value,
  onChange,
}: {
  value: TenantDocument[];
  onChange: (docs: TenantDocument[]) => void;
}) {
  const [category, setCategory] = useState<TenantDocumentCategory>(TENANT_DOCUMENT_CATEGORIES[0]);
  const [inputKey, setInputKey] = useState(0);

  const addFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    const added = await Promise.all(
      Array.from(files).map(async (f) => ({
        id: uid("tdoc"),
        category,
        name: f.name,
        data: await readFileAsDataUrl(f),
        uploadedAt: todayISO(),
      })),
    );
    onChange([...value, ...added]);
    setInputKey((k) => k + 1); // reset the input so the same file can be picked again
  };

  return (
    <div className="space-y-2 rounded-md border p-3">
      <div className="text-xs font-medium">Tenant documents (ID, income proof, references)</div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Select value={category} onValueChange={(v) => setCategory(v as TenantDocumentCategory)}>
          <SelectTrigger className="sm:w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {TENANT_DOCUMENT_CATEGORIES.map((c) => (
              <SelectItem key={c} value={c}>
                {c}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input
          key={inputKey}
          type="file"
          multiple
          accept="application/pdf,image/*"
          onChange={(e) => void addFiles(e.target.files)}
        />
      </div>
      {value.length > 0 && (
        <ul className="space-y-1">
          {value.map((d) => (
            <li key={d.id} className="flex items-center gap-2 text-xs">
              <Badge variant="outline" className="shrink-0">
                {d.category}
              </Badge>
              <DocumentLink
                fileName={d.name}
                fileData={d.data}
                className="min-w-0 truncate text-primary underline"
              >
                <Paperclip className="mr-1 inline h-3 w-3" />
                {d.name}
              </DocumentLink>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="ml-auto h-6 w-6 shrink-0"
                aria-label={`Remove ${d.name}`}
                onClick={() => onChange(value.filter((x) => x.id !== d.id))}
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
