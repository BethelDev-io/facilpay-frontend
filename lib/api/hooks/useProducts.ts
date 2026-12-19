"use client";

import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseQueryOptions,
} from "@tanstack/react-query";
import { apiClient, type ApiError } from "@/lib/api/client";
import { productKeys } from "@/lib/api/keys";
import type { Paginated, PaginationParams } from "@/lib/types";
import type {
  CreateProductRequest,
  Product,
  UpdateProductRequest,
} from "@/lib/types/product";

export function useProducts(
  params: PaginationParams = {},
  options?: Partial<UseQueryOptions<Paginated<Product>, ApiError>>,
) {
  return useQuery<Paginated<Product>, ApiError>({
    queryKey: productKeys.list(params),
    queryFn: () =>
      apiClient.get<Paginated<Product>>("/products", {
        params: params as Record<string, string | number>,
      }),
    staleTime: 30_000,
    ...options,
  });
}

export function useCreateProduct() {
  const queryClient = useQueryClient();
  return useMutation<Product, ApiError, CreateProductRequest>({
    mutationFn: (body) => apiClient.post<Product>("/products", { body }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: productKeys.lists() });
    },
  });
}

export function useUpdateProduct(id: string) {
  const queryClient = useQueryClient();
  return useMutation<Product, ApiError, UpdateProductRequest>({
    mutationFn: (body) => apiClient.patch<Product>(`/products/${id}`, { body }),
    onSuccess: (updated) => {
      queryClient.setQueryData(productKeys.detail(id), updated);
      void queryClient.invalidateQueries({ queryKey: productKeys.lists() });
    },
  });
}
