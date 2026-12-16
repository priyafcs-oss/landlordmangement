import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { appendAdditionalLeaseTerms } from "@/lib/leaseTemplate";

describe("appendAdditionalLeaseTerms", () => {
  it("adds a page containing additional lease terms", async () => {
    const source = await PDFDocument.create();
    source.addPage();

    const result = await appendAdditionalLeaseTerms(
      await source.save(),
      "Keep the garden maintained.",
    );
    const generated = await PDFDocument.load(result);

    expect(generated.getPageCount()).toBe(2);
  });

  it("does not add an empty terms page", async () => {
    const source = await PDFDocument.create();
    source.addPage();
    const sourceBytes = await source.save();

    const result = await appendAdditionalLeaseTerms(sourceBytes, " \n ");
    const generated = await PDFDocument.load(result);

    expect(generated.getPageCount()).toBe(1);
  });

  it("continues terms across pages when they do not fit on one page", async () => {
    const source = await PDFDocument.create();
    source.addPage();

    const terms = `${"Maintain the garden and keep the outdoor area tidy. ".repeat(120)}`;
    const result = await appendAdditionalLeaseTerms(await source.save(), terms);
    const generated = await PDFDocument.load(result);

    expect(generated.getPageCount()).toBeGreaterThan(2);
  });
});
