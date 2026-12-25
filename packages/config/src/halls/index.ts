// @quad/config/halls — the halls a player of each campus can say they live in (docs/ROOM.md §2b). Its
// own entry, so a page that needs a tenant's name does not carry every building with it: only the API
// reads this, and sends the one hall a room needs.
import type { hall } from '@quad/core';
import { RUTGERS_HALLS } from './rutgers.js';

const HALLS: Readonly<Record<string, readonly hall.Hall[]>> = { ten_rutgers: RUTGERS_HALLS };

/** Every hall of a campus, by part of campus. None for a campus whose halls are not drawn yet. */
export const hallsOf = (tenantId: string): readonly hall.Hall[] => HALLS[tenantId] ?? [];

export const hallOf = (tenantId: string, id: string | null): hall.Hall | null => hallsOf(tenantId).find((h) => h.id === id) ?? null;
