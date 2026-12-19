import type { AssetType } from "./asset";

export type ProductStatus = "active" | "archived";

export interface Product {
  id: string;
  name: string;
  description: string;
  imageUrl: string | null;
  price: number;
  asset: AssetType;
  status: ProductStatus;
  createdAt: string;
  updatedAt: string;
}

export type CreateProductRequest = Omit<Product, "id" | "status" | "createdAt" | "updatedAt">;

export type UpdateProductRequest = Partial<
  Omit<Product, "id" | "createdAt" | "updatedAt">
>;
