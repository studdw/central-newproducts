export type User = { id: number; email: string; name: string; role: "admin" | "member"; is_active: boolean; must_change_password: boolean; last_login_at?: string | null; created_at?: string };
export type Specialty = { id: number; code: string; name: string };
export type Meta = {
  specialties: Specialty[]; phases: string[]; active_phases: string[]; priorities: string[]; routes: string[];
  interest: string[]; decisions: string[]; journey_status: string[]; default_journey: string[]; event_kinds: string[];
  fields: Record<string, string>; demo_mode: boolean;
};
export type AssetSummary = {
  id: number; name: string; molecule?: string | null; company?: string | null; specialty?: string; specialty_code?: string;
  territory?: string | null; libbs_phase: string; priority?: string | null; route?: string | null; owner?: string | null;
  expected_launch?: string | null; next_review?: string | null; updated_at: string; interest?: string | null; clinical_phase?: string | null;
  version?: number;
};
