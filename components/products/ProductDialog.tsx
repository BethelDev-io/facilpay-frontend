"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { assetDecimals, toDecimalString } from "@/lib/i18n/format";
import type { AssetType, CreateProductRequest, Product } from "@/lib/types";

interface ProductDialogProps {
  open: boolean;
  product: Product | null;
  onClose: () => void;
  onSave: (request: CreateProductRequest) => Promise<void>;
  onStatusChange: (status: Product["status"]) => Promise<void>;
}

const assets: AssetType[] = ["USDC", "EURC", "XLM"];

export function ProductDialog({
  open,
  product,
  onClose,
  onSave,
  onStatusChange,
}: ProductDialogProps) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [price, setPrice] = useState("");
  const [asset, setAsset] = useState<AssetType>("USDC");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(product?.name ?? "");
    setDescription(product?.description ?? "");
    setImageUrl(product?.imageUrl ?? "");
    setPrice(product ? toDecimalString(product.price, assetDecimals(product.asset).maximumFractionDigits) : "");
    setAsset(product?.asset ?? "USDC");
    setError(null);
  }, [open, product]);

  const decimals = assetDecimals(asset).maximumFractionDigits;
  const step = 10 ** -decimals;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    const numericPrice = Number(price);
    const decimalPattern = new RegExp(`^\\d+(?:\\.\\d{1,${decimals}})?$`);
    if (!name.trim()) {
      setError("Product name is required.");
      return;
    }
    if (!decimalPattern.test(price) || !Number.isFinite(numericPrice) || numericPrice <= 0) {
      setError(`Enter a positive price with no more than ${decimals} decimal places.`);
      return;
    }
    setSaving(true);
    try {
      await onSave({
        name: name.trim(),
        description: description.trim(),
        imageUrl: imageUrl.trim() || null,
        price: numericPrice,
        asset,
      });
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save the product.");
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async () => {
    if (!product) return;
    setSaving(true);
    setError(null);
    try {
      await onStatusChange(product.status === "active" ? "archived" : "active");
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not update the product.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => !nextOpen && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{product ? "Edit product" : "Create product"}</DialogTitle>
          <DialogDescription>
            Reuse this item in payment links, invoices, and subscriptions.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <label className="block text-sm font-medium text-zinc-800">
            Name
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              className="mt-1.5 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
              placeholder="Coffee & Pastry"
            />
          </label>
          <label className="block text-sm font-medium text-zinc-800">
            Description
            <textarea
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              rows={3}
              className="mt-1.5 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
              placeholder="What the customer is purchasing"
            />
          </label>
          <label className="block text-sm font-medium text-zinc-800">
            Image URL <span className="font-normal text-zinc-500">(optional)</span>
            <input
              type="url"
              value={imageUrl}
              onChange={(event) => setImageUrl(event.target.value)}
              className="mt-1.5 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
              placeholder="https://example.com/product.jpg"
            />
          </label>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block text-sm font-medium text-zinc-800">
              Price
              <input
                type="number"
                min={step}
                step={step}
                value={price}
                onChange={(event) => setPrice(event.target.value)}
                className="mt-1.5 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm tabular-nums outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
              />
            </label>
            <label className="block text-sm font-medium text-zinc-800">
              Asset
              <select
                value={asset}
                onChange={(event) => setAsset(event.target.value as AssetType)}
                className="mt-1.5 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
              >
                {assets.map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
            </label>
          </div>
          <p className="text-xs text-zinc-500">
            {asset} prices support up to {decimals} decimal places.
          </p>
          {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
          <DialogFooter>
            {product && (
              <button
                type="button"
                disabled={saving}
                onClick={handleStatusChange}
                className="mr-auto rounded-md border border-zinc-300 px-3.5 py-2 text-sm font-semibold text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
              >
                {product.status === "active" ? "Archive" : "Restore"}
              </button>
            )}
            <button type="button" onClick={onClose} className="rounded-md border border-zinc-300 px-3.5 py-2 text-sm font-semibold text-zinc-700 hover:bg-zinc-50">
              Cancel
            </button>
            <button type="submit" disabled={saving} className="rounded-md bg-[#000F24] px-3.5 py-2 text-sm font-semibold text-white hover:bg-[#15304d] disabled:opacity-50">
              {saving ? "Saving…" : product ? "Save changes" : "Create product"}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
