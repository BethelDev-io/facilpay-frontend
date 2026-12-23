import type { AssetType } from "./asset";

export interface InvoiceRecord {
  id: string;
  invoiceNumber: string;
  customerEmail: string;
  amount: number;
  asset: AssetType;
  dueDate: string;
  status: "open" | "paid" | "void";
}
