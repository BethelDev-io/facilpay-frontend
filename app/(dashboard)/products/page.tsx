"use client";

import { useMemo, useState } from "react";
import { Archive, Package, Pencil, Plus } from "lucide-react";
import { ProductDialog } from "@/components/products/ProductDialog";
import {
  useCreateProduct,
  useProducts,
  useUpdateProduct,
} from "@/lib/api/hooks";
import { assetDecimals, toDecimalString } from "@/lib/i18n/format";
import type {
  CreateProductRequest,
  Product,
  ProductStatus,
} from "@/lib/types";

function productPrice(product: Product) {
  const decimals = assetDecimals(product.asset).maximumFractionDigits;
  return `${toDecimalString(product.price, decimals)} ${product.asset}`;
}

export default function ProductsPage() {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<ProductStatus | "all">("all");
  const [dialogProduct, setDialogProduct] = useState<Product | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const productsQuery = useProducts({ page: 1, pageSize: 100 });
  const createProduct = useCreateProduct();
  const updateProduct = useUpdateProduct(dialogProduct?.id ?? "");

  const products = productsQuery.data?.data ?? [];
  const visibleProducts = useMemo(() => {
    const query = search.trim().toLowerCase();
    return products.filter((product) => {
      if (status !== "all" && product.status !== status) return false;
      return !query || [product.name, product.description, product.asset]
        .some((value) => value.toLowerCase().includes(query));
    });
  }, [products, search, status]);

  const openCreate = () => {
    setDialogProduct(null);
    setDialogOpen(true);
  };

  const openEdit = (product: Product) => {
    setDialogProduct(product);
    setDialogOpen(true);
  };

  const saveProduct = async (request: CreateProductRequest) => {
    if (dialogProduct) {
      await updateProduct.mutateAsync(request);
    } else {
      await createProduct.mutateAsync(request);
    }
  };

  const changeStatus = async (nextStatus: ProductStatus) => {
    if (!dialogProduct) return;
    await updateProduct.mutateAsync({ status: nextStatus });
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-4 border-b border-zinc-200 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-sky-700">Catalog</p>
          <h1 className="mt-1 text-2xl font-semibold text-zinc-950">Products</h1>
          <p className="mt-1 text-sm text-zinc-600">
            Define items once and reuse them across payment links.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-2 rounded-md bg-[#000F24] px-3.5 py-2.5 text-sm font-semibold text-white hover:bg-[#15304d]"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          New product
        </button>
      </header>

      <div className="flex flex-col gap-3 sm:flex-row">
        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search products"
          className="w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100 sm:max-w-sm"
        />
        <select
          value={status}
          onChange={(event) => setStatus(event.target.value as ProductStatus | "all")}
          className="rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-800"
        >
          <option value="all">All statuses</option>
          <option value="active">Active</option>
          <option value="archived">Archived</option>
        </select>
      </div>

      {productsQuery.isPending ? (
        <p className="rounded-md border border-zinc-200 bg-white px-4 py-10 text-center text-sm text-zinc-500">
          Loading products…
        </p>
      ) : productsQuery.isError ? (
        <p role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-4 py-10 text-center text-sm text-rose-700">
          Could not load products.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-md border border-zinc-200 bg-white">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="border-b border-zinc-200 bg-zinc-50 text-xs font-semibold uppercase text-zinc-500">
              <tr>
                <th className="px-4 py-3">Product</th>
                <th className="px-4 py-3">Price</th>
                <th className="px-4 py-3">Asset</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {visibleProducts.map((product) => (
                <tr key={product.id} className="hover:bg-zinc-50/70">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      {product.imageUrl ? (
                        <img src={product.imageUrl} alt="" className="h-10 w-10 rounded-md object-cover" />
                      ) : (
                        <span className="flex h-10 w-10 items-center justify-center rounded-md bg-zinc-100 text-zinc-500">
                          <Package className="h-5 w-5" aria-hidden="true" />
                        </span>
                      )}
                      <span>
                        <span className="block font-semibold text-zinc-900">{product.name}</span>
                        <span className="block max-w-md truncate text-xs text-zinc-500">
                          {product.description || "No description"}
                        </span>
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-3 font-semibold tabular-nums text-zinc-900">
                    {productPrice(product)}
                  </td>
                  <td className="px-4 py-3 text-zinc-700">{product.asset}</td>
                  <td className="px-4 py-3">
                    <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold ${
                      product.status === "active"
                        ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                        : "border-zinc-200 bg-zinc-100 text-zinc-600"
                    }`}>
                      {product.status === "active" ? "Active" : "Archived"}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => openEdit(product)}
                        aria-label={`Edit ${product.name}`}
                        className="rounded-md p-2 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
                      >
                        {product.status === "archived" ? <Archive className="h-4 w-4" /> : <Pencil className="h-4 w-4" />}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {visibleProducts.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-12 text-center text-sm text-zinc-500">
                    No products match these filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      <ProductDialog
        open={dialogOpen}
        product={dialogProduct}
        onClose={() => setDialogOpen(false)}
        onSave={saveProduct}
        onStatusChange={changeStatus}
      />
    </div>
  );
}
