import type { Role } from "./protocol";

export interface Session {
  email: string;
  role: Role;
}

export interface AdminRep {
  /** The staff id in the diary system. */
  id: string;
  name: string;
  areas: string[];
  active: boolean;
  /** False when the person is no longer in the diary's staff list. */
  onSchedule: boolean;
}

export interface AdminReps {
  syncedAt: number;
  reps: AdminRep[];
}

/** One diary record that occupies a slot. The times are instants (epoch ms). */
export interface SlotItem {
  kind: "booking" | "timeoff";
  startMs: number;
  endMs: number;
  /** What the diary calls it, for example the customer's name. Empty when the diary gives none. */
  title: string;
  note: string;
}

/** What is in one rep's slot, for admins only. */
export interface SlotDetail {
  rep: string;
  date: string;
  hour: number;
  items: SlotItem[];
}

export interface AdminUser {
  email: string;
  role: Role;
  isSelf: boolean;
  /** False until the person has used their set-password link. */
  hasPassword: boolean;
  linkPending: boolean;
}

/** A one-time set-password link. The admin sends it to the person; it works once. */
export interface SetupLink {
  email: string;
  url: string;
  expiresAt: number;
}

export interface ApiError {
  error: string;
}
