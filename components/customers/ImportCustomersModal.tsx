"use client";

import { useMemo, useRef, useState, type ChangeEvent } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/components/ui/utils";
import {
  CUSTOMER_IMPORT_FIELDS,
  autoMapCustomerHeaders,
  generateCustomerImportTemplateCsv,
  parseCsv,
  triggerCsvDownload,
  type CustomerColumnMapping,
  type CustomerImportField,
} from "@/lib/csvExport";
import {
  applyCustomerImport,
  importedCustomersStore,
  validateCustomerImportRows,
  type CustomerImportSummary,
  type DuplicateStrategy,
  type ExistingCustomerRef,
  type StoredCustomer,
} from "@/lib/customers";

interface ImportCustomersModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  existingCustomers: ExistingCustomerRef[];
  existingStored: StoredCustomer[];
  onImported?: (summary: CustomerImportSummary) => void;
}

type ImportStep = "upload" | "map" | "preview" | "summary";

const FIELD_LABELS: Record<CustomerImportField, { label: string; hint: string }> = {
  name: { label: "Name", hint: "Full name or company" },
  email: { label: "Email", hint: "Used for receipts & dedupe" },
  walletAddress: { label: "Wallet address", hint: "Stellar G… or M… address" },
  tags: { label: "Tags", hint: "Comma-separated labels" },
};

export function ImportCustomersModal({
  open,
  onOpenChange,
  existingCustomers,
  existingStored,
  onImported,
}: ImportCustomersModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<ImportStep>("upload");
  const [fileName, setFileName] = useState("");
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<string[][]>([]);
  const [mapping, setMapping] = useState<CustomerColumnMapping>({
    name: null,
    email: null,
    walletAddress: null,
    tags: null,
  });
  const [duplicateStrategy, setDuplicateStrategy] = useState<DuplicateStrategy>("skip");
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [summary, setSummary] = useState<CustomerImportSummary | null>(null);

  const reset = () => {
    setStep("upload");
    setFileName("");
    setHeaders([]);
    setRows([]);
    setMapping({ name: null, email: null, walletAddress: null, tags: null });
    setDuplicateStrategy("skip");
    setUploadError(null);
    setSummary(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleOpenChange = (next: boolean) => {
    if (!next) reset();
    onOpenChange(next);
  };

  const handleDownloadTemplate = () => {
    const csv = generateCustomerImportTemplateCsv();
    triggerCsvDownload(csv, "facilpay-customers-template.csv");
  };

  const handleFileSelected = async (file: File | undefined) => {
    if (!file) return;
    setUploadError(null);
    try {
      const text = await file.text();
      const parsed = parseCsv(text);
      if (parsed.headers.length === 0 || parsed.rows.length === 0) {
        setUploadError("The CSV file must include a header row and at least one customer row.");
        return;
      }
      setFileName(file.name);
      setHeaders(parsed.headers);
      setRows(parsed.rows);
      setMapping(autoMapCustomerHeaders(parsed.headers));
      setStep("map");
    } catch {
      setUploadError("Could not read this file. Please upload a valid UTF-8 CSV file.");
    }
  };

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    void handleFileSelected(event.target.files?.[0]);
  };

  const validatedRows = useMemo(() => {
    if (rows.length === 0) return [];
    return validateCustomerImportRows(rows, mapping, existingCustomers);
  }, [rows, mapping, existingCustomers]);

  const counts = useMemo(() => {
    return validatedRows.reduce(
      (acc, r) => {
        acc[r.status] += 1;
        return acc;
      },
      { valid: 0, duplicate: 0, invalid: 0 },
    );
  }, [validatedRows]);

  const hasMappingSelection = mapping.email !== null || mapping.walletAddress !== null;
  const canImport = counts.valid > 0 || (duplicateStrategy === "merge" && counts.duplicate > 0);

  const handleConfirmImport = () => {
    const result = applyCustomerImport(validatedRows, existingStored, duplicateStrategy);
    importedCustomersStore.set(result.nextCustomers);
    setSummary(result.summary);
    setStep("summary");
    onImported?.(result.summary);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Import customers</DialogTitle>
          <DialogDescription>
            Upload a CSV file to migrate existing customers, map columns, and validate Stellar addresses before importing.
          </DialogDescription>
        </DialogHeader>

        {/* Stepper */}
        <ol className="flex items-center gap-2 border-b border-zinc-200 pb-3 text-xs dark:border-zinc-800" aria-label="Import steps">
          {(
            [
              { id: "upload", label: "1. Upload" },
              { id: "map", label: "2. Map columns" },
              { id: "preview", label: "3. Preview" },
              { id: "summary", label: "4. Summary" },
            ] as const
          ).map((item) => (
            <li
              key={item.id}
              aria-current={step === item.id ? "step" : undefined}
              className={cn(
                "rounded-full px-2.5 py-1 font-medium",
                step === item.id
                  ? "bg-[#000F24] text-white dark:bg-[#55C2FF] dark:text-black"
                  : "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400",
              )}
            >
              {item.label}
            </li>
          ))}
        </ol>

        {/* Step 1: Upload */}
        {step === "upload" && (
          <div className="space-y-4">
            <div className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-zinc-300 bg-zinc-50/70 p-8 text-center dark:border-zinc-700 dark:bg-zinc-900/50">
              <FileSpreadsheet className="h-9 w-9 text-[#0077B6] dark:text-[#55C2FF]" aria-hidden="true" />
              <p className="mt-3 text-sm font-semibold text-zinc-900 dark:text-white">
                Choose a CSV file to import
              </p>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                Supports Name, Email, Stellar wallet address (G… or M…), and Tags columns.
              </p>

              <input
                ref={fileInputRef}
                id="customer-csv-upload"
                type="file"
                accept=".csv,text/csv"
                onChange={handleInputChange}
                className="sr-only"
              />
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <Button
                  type="button"
                  icon={<Upload className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => fileInputRef.current?.click()}
                >
                  Select CSV file
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  icon={<Download className="h-4 w-4" aria-hidden="true" />}
                  onClick={handleDownloadTemplate}
                >
                  Download CSV template
                </Button>
              </div>
            </div>

            {uploadError && (
              <p role="alert" className="flex items-center gap-1.5 text-xs text-red-600 dark:text-red-400">
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                {uploadError}
              </p>
            )}
          </div>
        )}

        {/* Step 2: Map Columns */}
        {step === "map" && (
          <div className="space-y-4">
            <div className="flex items-center justify-between rounded-lg bg-zinc-50 px-3 py-2 text-xs text-zinc-600 dark:bg-zinc-800/60 dark:text-zinc-300">
              <span className="truncate font-medium">{fileName}</span>
              <span className="shrink-0 tabular-nums">{rows.length} row(s) detected</span>
            </div>

            <div className="space-y-3">
              {CUSTOMER_IMPORT_FIELDS.map((field) => {
                const selectedIndex = mapping[field];
                const sampleValue =
                  selectedIndex !== null && rows[0] ? rows[0][selectedIndex] : "";

                return (
                  <div
                    key={field}
                    className="grid gap-2 rounded-lg border border-zinc-200 p-3 sm:grid-cols-[1fr_220px] sm:items-center dark:border-zinc-800"
                  >
                    <div>
                      <label
                        htmlFor={`map-field-${field}`}
                        className="text-xs font-semibold text-zinc-900 dark:text-white"
                      >
                        {FIELD_LABELS[field].label}
                      </label>
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        {FIELD_LABELS[field].hint}
                        {sampleValue ? (
                          <span className="ml-1 font-mono text-zinc-700 dark:text-zinc-300">
                            · e.g. “{sampleValue}”
                          </span>
                        ) : null}
                      </p>
                    </div>
                    <select
                      id={`map-field-${field}`}
                      value={selectedIndex === null ? "" : String(selectedIndex)}
                      onChange={(e) => {
                        const val = e.target.value;
                        setMapping((prev) => ({
                          ...prev,
                          [field]: val === "" ? null : Number(val),
                        }));
                      }}
                      className="h-9 rounded-lg border border-zinc-300 bg-white px-2.5 text-xs text-zinc-900 focus:border-sky-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
                    >
                      <option value="">— Do not import —</option>
                      {headers.map((header, idx) => (
                        <option key={`${header}-${idx}`} value={String(idx)}>
                          {header || `Column ${idx + 1}`}
                        </option>
                      ))}
                    </select>
                  </div>
                );
              })}
            </div>

            {!hasMappingSelection && (
              <p role="alert" className="text-xs text-amber-700 dark:text-amber-400">
                Map at least <span className="font-semibold">Email</span> or{" "}
                <span className="font-semibold">Wallet address</span> to validate customers.
              </p>
            )}
          </div>
        )}

        {/* Step 3: Validation Preview */}
        {step === "preview" && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 dark:border-emerald-900 dark:bg-emerald-950/40">
                <p className="text-lg font-bold tabular-nums text-emerald-800 dark:text-emerald-300">
                  {counts.valid}
                </p>
                <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                  Ready to add
                </p>
              </div>
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 dark:border-amber-900 dark:bg-amber-950/40">
                <p className="text-lg font-bold tabular-nums text-amber-800 dark:text-amber-300">
                  {counts.duplicate}
                </p>
                <p className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                  Duplicates
                </p>
              </div>
              <div className="rounded-lg border border-red-200 bg-red-50 p-2.5 dark:border-red-900 dark:bg-red-950/40">
                <p className="text-lg font-bold tabular-nums text-red-800 dark:text-red-300">
                  {counts.invalid}
                </p>
                <p className="text-[11px] font-medium text-red-700 dark:text-red-400">
                  Flagged / invalid
                </p>
              </div>
            </div>

            {counts.duplicate > 0 && (
              <fieldset className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-900/60">
                <legend className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                  Duplicate handling ({counts.duplicate} detected)
                </legend>
                <div className="mt-2 flex flex-wrap gap-4 text-xs">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-zinc-700 dark:text-zinc-300">
                    <input
                      type="radio"
                      name="duplicate-strategy"
                      value="skip"
                      checked={duplicateStrategy === "skip"}
                      onChange={() => setDuplicateStrategy("skip")}
                      className="accent-[#20a7ee]"
                    />
                    Skip duplicates
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-2 text-zinc-700 dark:text-zinc-300">
                    <input
                      type="radio"
                      name="duplicate-strategy"
                      value="merge"
                      checked={duplicateStrategy === "merge"}
                      onChange={() => setDuplicateStrategy("merge")}
                      className="accent-[#20a7ee]"
                    />
                    Merge duplicates (combine tags &amp; fill missing fields)
                  </label>
                </div>
              </fieldset>
            )}

            <div className="max-h-64 overflow-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 border-b border-zinc-200 bg-zinc-50 text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900">
                  <tr>
                    <th scope="col" className="px-3 py-2">#</th>
                    <th scope="col" className="px-3 py-2">Customer</th>
                    <th scope="col" className="px-3 py-2">Wallet</th>
                    <th scope="col" className="px-3 py-2">Tags</th>
                    <th scope="col" className="px-3 py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  {validatedRows.slice(0, 100).map((row) => (
                    <tr
                      key={row.rowNumber}
                      className={cn(
                        row.status === "invalid" && "bg-red-50/60 dark:bg-red-950/20",
                        row.status === "duplicate" && "bg-amber-50/60 dark:bg-amber-950/20",
                      )}
                    >
                      <td className="px-3 py-2 tabular-nums text-zinc-500">{row.rowNumber}</td>
                      <td className="px-3 py-2">
                        <div className="font-medium text-zinc-900 dark:text-white">{row.name}</div>
                        {row.email && (
                          <div className="text-[11px] text-zinc-500">{row.email}</div>
                        )}
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] text-zinc-600 dark:text-zinc-400">
                        {row.walletAddress ? `${row.walletAddress.slice(0, 10)}…` : "—"}
                      </td>
                      <td className="px-3 py-2 text-[11px] text-zinc-600 dark:text-zinc-400">
                        {row.tags.length > 0 ? row.tags.join(", ") : "—"}
                      </td>
                      <td className="px-3 py-2">
                        {row.status === "valid" && (
                          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                            Valid
                          </span>
                        )}
                        {row.status === "duplicate" && (
                          <div>
                            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                              Duplicate ({duplicateStrategy})
                            </span>
                            <p className="mt-0.5 text-[10px] text-amber-800 dark:text-amber-300">
                              {row.reasons.join("; ")}
                            </p>
                          </div>
                        )}
                        {row.status === "invalid" && (
                          <div>
                            <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-semibold text-red-800 dark:bg-red-950 dark:text-red-300">
                              Invalid
                            </span>
                            <p className="mt-0.5 text-[10px] text-red-700 dark:text-red-300">
                              {row.reasons.join("; ")}
                            </p>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {validatedRows.length > 100 && (
              <p className="text-[11px] text-zinc-500">
                Showing first 100 of {validatedRows.length} rows in preview.
              </p>
            )}
          </div>
        )}

        {/* Step 4: Summary */}
        {step === "summary" && summary && (
          <div className="space-y-4 py-2">
            <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 dark:border-emerald-900 dark:bg-emerald-950/30">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              <div>
                <p className="text-sm font-semibold text-emerald-900 dark:text-emerald-200">
                  Customer import complete
                </p>
                <p className="mt-0.5 text-xs text-emerald-800/80 dark:text-emerald-300/80">
                  Processed {summary.total} row(s) using the{" "}
                  <span className="font-semibold">{summary.strategy}</span> duplicate strategy.
                </p>
              </div>
            </div>

            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
                <dt className="text-[11px] text-zinc-500">Added</dt>
                <dd className="text-lg font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                  {summary.added}
                </dd>
              </div>
              <div className="rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
                <dt className="text-[11px] text-zinc-500">Merged</dt>
                <dd className="text-lg font-bold tabular-nums text-sky-700 dark:text-sky-400">
                  {summary.merged}
                </dd>
              </div>
              <div className="rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
                <dt className="text-[11px] text-zinc-500">Skipped</dt>
                <dd className="text-lg font-bold tabular-nums text-amber-700 dark:text-amber-400">
                  {summary.skipped}
                </dd>
              </div>
              <div className="rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
                <dt className="text-[11px] text-zinc-500">Invalid</dt>
                <dd className="text-lg font-bold tabular-nums text-red-700 dark:text-red-400">
                  {summary.invalid}
                </dd>
              </div>
            </dl>
          </div>
        )}

        <DialogFooter>
          {step === "upload" && (
            <Button variant="outline" onClick={() => handleOpenChange(false)}>
              Cancel
            </Button>
          )}
          {step === "map" && (
            <>
              <Button variant="outline" onClick={() => setStep("upload")}>
                Back
              </Button>
              <Button
                disabled={!hasMappingSelection}
                onClick={() => setStep("preview")}
              >
                Validate &amp; preview
              </Button>
            </>
          )}
          {step === "preview" && (
            <>
              <Button variant="outline" onClick={() => setStep("map")}>
                Back
              </Button>
              <Button disabled={!canImport} onClick={handleConfirmImport}>
                Import {counts.valid + (duplicateStrategy === "merge" ? counts.duplicate : 0)} customer(s)
              </Button>
            </>
          )}
          {step === "summary" && (
            <Button onClick={() => handleOpenChange(false)}>Done</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
