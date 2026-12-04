"use client";

const STORAGE_KEY = "salesflow:favorites";
const CHANGE_EVENT = "salesflow:favorites-change";

export function readFavoriteIds(): string[] {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (!stored) return [];
    const parsed: unknown = JSON.parse(stored);
    return Array.isArray(parsed)
      ? parsed.filter((value): value is string => typeof value === "string")
      : [];
  } catch {
    return [];
  }
}

export function toggleFavoriteId(id: string): string[] {
  const current = readFavoriteIds();
  const next = current.includes(id)
    ? current.filter((favoriteId) => favoriteId !== id)
    : [...current, id];

  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  window.dispatchEvent(new Event(CHANGE_EVENT));
  return next;
}

export function favoriteChangeEventName(): string {
  return CHANGE_EVENT;
}
