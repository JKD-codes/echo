/**
 * @file use-categories.ts
 * @description Custom hook for managing spending categories.
 * Provides stateful access to category lists and operations to create,
 * update, and remove categories, kept in localStorage.
 */

"use client";


import { useCallback, useEffect, useState } from "react";
import type { Category, Tone } from "@/lib/schema";
import type { DbCategory } from "@/lib/schema";
import type { IconName } from "@/lib/icon-vocab";
import {
  STORE_EVENT,
  loadCategories,
  loadTransactions,
  newId,
  saveCategories,
} from "@/lib/local-store";

export interface CreateCategoryInput {
  /** The display name of the category. */
  name: string;
  /** The Lucide icon identifier. */
  icon?: IconName | null;
  /** The visual color theme. */
  tone?: Tone;
  /** The display order (lower numbers appear first). */
  sort_order?: number;
}

export interface UpdateCategoryInput {
  /** Updated display name. */
  name?: string;
  /** Updated icon identifier. */
  icon?: IconName | null;
  /** Updated color theme. */
  tone?: Tone;
  /** Updated display order. */
  sort_order?: number;
}

/** State and actions provided by the useCategories hook. */
export type CategoriesState = {
  /** The list of all available categories (system + user). */
  categories: DbCategory[];
  /** Always true: categories live in this browser. */
  configured: boolean;
  /** True while fetching category data. */
  loading: boolean;
  /** Error message from the last operation, if any. */
  error: string | null;
  /** Re-reads the category list from localStorage. */
  refresh: () => Promise<void>;
  /** Creates a new custom category. */
  create: (patch: CreateCategoryInput) => Promise<DbCategory | null>;
  /** Updates an existing custom category. */
  update: (id: string, patch: UpdateCategoryInput) => Promise<DbCategory | null>;
  /**
   * Removes a custom category.
   * @returns False if it is built in or still used by transactions.
   */
  remove: (id: string) => Promise<boolean>;
};

/** A category the user can edit (system rows have no user_id). */
function isOwn(c: DbCategory | undefined): c is DbCategory {
  return !!c && c.user_id !== null;
}

/**
 * Hook for managing the application's category system, stored in
 * localStorage. Every instance re-reads the store when any of them writes.
 * @returns A state object with categories and management functions.
 */
export function useCategories(): CategoriesState {
  const [categories, setCategories] = useState<DbCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setCategories(loadCategories());
    setLoading(false);
  }, []);

  useEffect(() => {
    void refresh();
    const onChange = () => void refresh();
    window.addEventListener(STORE_EVENT, onChange);
    window.addEventListener("storage", onChange);
    return () => {
      window.removeEventListener(STORE_EVENT, onChange);
      window.removeEventListener("storage", onChange);
    };
  }, [refresh]);

  const create = useCallback(
    async (patch: CreateCategoryInput): Promise<DbCategory | null> => {
      const name = patch.name.trim().slice(0, 40);
      const all = loadCategories();
      if (!name) {
        setError("Name is required");
        return null;
      }
      if (all.some((c) => c.name.trim().toLowerCase() === name.toLowerCase())) {
        setError("A category with that name already exists");
        return null;
      }
      const category: DbCategory = {
        id: newId(),
        user_id: "local",
        parent_id: null,
        name,
        icon: patch.icon ?? null,
        color: null,
        tone: patch.tone ?? "neutral",
        sort_order: patch.sort_order ?? 100,
      };
      saveCategories([...all, category]);
      setError(null);
      return category;
    },
    [],
  );

  const update = useCallback(
    async (id: string, patch: UpdateCategoryInput): Promise<DbCategory | null> => {
      const all = loadCategories();
      const current = all.find((c) => c.id === id);
      if (!isOwn(current)) {
        setError("Built-in categories can't be edited");
        return null;
      }
      const name = patch.name?.trim().slice(0, 40);
      if (patch.name !== undefined && !name) {
        setError("Name is required");
        return null;
      }
      if (
        name &&
        all.some((c) => c.id !== id && c.name.trim().toLowerCase() === name.toLowerCase())
      ) {
        setError("A category with that name already exists");
        return null;
      }
      const next: DbCategory = {
        ...current,
        ...(name ? { name } : {}),
        ...(patch.icon !== undefined ? { icon: patch.icon } : {}),
        ...(patch.tone !== undefined ? { tone: patch.tone } : {}),
        ...(patch.sort_order !== undefined ? { sort_order: patch.sort_order } : {}),
      };
      saveCategories(all.map((c) => (c.id === id ? next : c)));
      setError(null);
      return next;
    },
    [],
  );

  const remove = useCallback(async (id: string): Promise<boolean> => {
    const all = loadCategories();
    const current = all.find((c) => c.id === id);
    if (!current) return true;
    if (!isOwn(current)) {
      setError("Built-in categories can't be deleted");
      return false;
    }
    if (loadTransactions().some((t) => t.categoryId === id)) {
      setError("This category is still used by some memories");
      return false;
    }
    saveCategories(all.filter((c) => c.id !== id));
    setError(null);
    return true;
  }, []);

  return {
    categories,
    configured: true,
    loading,
    error,
    refresh,
    create,
    update,
    remove,
  };
}

/**
 * Projects a database category record into the UI-specific Category shape.
 * This ensures that the UI layer interacts with a consistent interface
 * regardless of database column naming conventions.
 * @param row The raw database category row.
 * @returns A UI-ready Category object.
 */
export function toUiCategory(row: DbCategory): Category {
  return {
    id: row.id,
    userId: row.user_id,
    parentId: row.parent_id,
    name: row.name,
    icon: row.icon ?? "Package",
    tone: row.tone,
    sortOrder: row.sort_order,
  };
}