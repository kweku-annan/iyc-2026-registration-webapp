/**
 * Typed API query hooks for TanStack Query.
 * All calls go through lib/api.ts so the base URL stays in one place.
 */

import { useMutation, useQuery, type UseMutationOptions } from "@tanstack/react-query";
import { api, HttpError } from "./api";

// ── Types ─────────────────────────────────────────────────────────────────────

export interface RegistrationStatus {
  is_open: boolean;
}

export interface OtpVerifyResponse {
  token: string;
}

export interface RegistrationResult {
  detail: string;
  already_registered: boolean;
}

export interface TicketData {
  first_name: string;
  last_name: string;
  other_names: string | null;
  date_of_birth: string;
  age: number;
  profession: string;
  student_status: boolean;
  school_name: string | null;
  location: string;
  accommodation_preference: string;
  invitation_by_someone: boolean;
  invitation_by_who: string | null;
  church: string;
  attended_before: boolean;
  ticket_code: string;
  ticket_token: string;
}

export interface RegistrationPayload {
  first_name: string;
  last_name: string;
  other_names: string | null;
  date_of_birth: string;
  profession: string;
  student_status: boolean;
  school_name: string | null;
  location: string;
  accommodation_preference: string;
  invitation_by_someone: boolean;
  invitation_by_who: string | null;
  phone: string;
  email?: string | null; // optional — not required
  church: string;
  attended_before: boolean;
  // otp_token intentionally omitted — OTP step is disconnected from the flow.
  // useSendOtp / useVerifyOtp hooks below still exist for future re-enablement.
  website: ""; // honeypot — always empty
  turnstile_token?: string | null;
}

export interface OtpSendResponse {
    detail: string;
    already_registered: boolean;
}

// ── Queries ────────────────────────────────────────────────────────────────────

export function useRegistrationStatus() {
  return useQuery<RegistrationStatus, HttpError>({
    queryKey: ["registration-status"],
    queryFn: () => api.get<RegistrationStatus>("/registrations/status"),
    staleTime: 30_000, // re-check every 30 s
    retry: 2,
  });
}

export function useTicket(token: string | undefined) {
  return useQuery<TicketData, HttpError>({
    queryKey: ["ticket", token],
    queryFn: () => api.get<TicketData>(`/tickets/${token}`),
    enabled: Boolean(token),
    staleTime: Infinity, // ticket data doesn't change
    retry: 1,
  });
}

// ── Mutations ─────────────────────────────────────────────────────────────────

// export function useSendOtp(
//   options?: UseMutationOptions<{ detail: string }, HttpError, { phone: string }>,
// ) {
//   return useMutation({
//     mutationFn: (payload: { phone: string }) =>
//       api.post<{ detail: string }>("/registrations/otp/send", payload),
//     ...options,
//   });
// }

export function useSendOtp(
    options?: UseMutationOptions<OtpSendResponse, HttpError, { phone: string }>,
) {
  return useMutation({
    mutationFn: (payload: { phone: string }) =>
      api.post<OtpSendResponse>("/registrations/otp/send", payload),
    ...options,
  });
}

export function useVerifyOtp(
  options?: UseMutationOptions<OtpVerifyResponse, HttpError, { phone: string; code: string }>,
) {
  return useMutation({
    mutationFn: (payload: { phone: string; code: string }) =>
      api.post<OtpVerifyResponse>("/registrations/otp/verify", payload),
    ...options,
  });
}

export function useCreateRegistration(
  options?: UseMutationOptions<RegistrationResult, HttpError, RegistrationPayload>,
) {
  return useMutation({
    mutationFn: (payload: RegistrationPayload) =>
      api.post<RegistrationResult>("/registrations", payload),
    ...options,
  });
}

// ── Admin queries ──────────────────────────────────────────────────────────────

export interface AdminStats {
  total_registered: number;
  checked_in: number;
  walk_ins: number;
  pending_testimonials: number;
}

export interface AdminRegistration {
  id: number;
  first_name: string;
  last_name: string;
  other_names: string | null;
  date_of_birth: string;
  age: number;
  profession: string;
  student_status: boolean;
  school_name: string | null;
  location: string;
  accommodation_preference: string;
  invitation_by_someone: boolean;
  invitation_by_who: string | null;
  phone_e164: string;
  email: string | null;
  church: string;
  attended_before: boolean;
  ticket_code: string;
  source: string;
  phone_verified_at: string | null;
  registered_at: string;
  checked_in_at: string | null;
}

export interface PaginatedRegistrations {
  items: AdminRegistration[];
  total: number;
  skip: number;
  limit: number;
}

export interface AdminUser {
  id: number;
  name: string;
  email: string;
  role: string;
  csrf_token: string | null;
}

export interface LoginPayload {
  email: string;
  password: string;
}

export function useAdminStats() {
  return useQuery<AdminStats, HttpError>({
    queryKey: ["admin", "stats"],
    queryFn: () => api.get<AdminStats>("/admin/stats"),
    refetchInterval: 30_000,
  });
}

export function useAdminRegistrations(search: string, skip: number, limit: number) {
  return useQuery<PaginatedRegistrations, HttpError>({
    queryKey: ["admin", "registrations", search, skip, limit],
    queryFn: () =>
      api.get<PaginatedRegistrations>("/admin/registrations", { search, skip, limit }),
    placeholderData: (prev) => prev,
  });
}

export function useAdminLogin(
  options?: UseMutationOptions<AdminUser, HttpError, LoginPayload>,
) {
  return useMutation({
    mutationFn: (payload: LoginPayload) => api.post<AdminUser>("/auth/login", payload),
    ...options,
  });
}

export function useAdminLogout(
  csrfToken: string,
  options?: UseMutationOptions<unknown, HttpError, void>,
) {
  return useMutation({
    mutationFn: () =>
      fetch(`${import.meta.env.VITE_API_URL ?? "http://localhost:8000"}/auth/logout`, {
        method: "POST",
        credentials: "include",
        headers: { "X-CSRF-Token": csrfToken, "Content-Type": "application/json" },
      }),
    ...options,
  });
}

export function usePatchSettings(csrfToken: string) {
  return useMutation({
    mutationFn: (payload: { registration_open?: boolean; registration_closes_at?: string }) =>
      fetch(`${import.meta.env.VITE_API_URL ?? "http://localhost:8000"}/admin/settings`, {
        method: "PATCH",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrfToken,
        },
        body: JSON.stringify(payload),
      }).then(async (res) => {
        if (!res.ok) {
          const body = await res.json().catch(() => ({ detail: res.statusText }));
          throw new HttpError(res.status, body);
        }
        return res.json();
      }),
  });
}

export function useAnonymize(csrfToken: string) {
  return useMutation({
    mutationFn: (id: number) =>
      fetch(
        `${import.meta.env.VITE_API_URL ?? "http://localhost:8000"}/admin/registrations/${id}`,
        {
          method: "DELETE",
          credentials: "include",
          headers: { "X-CSRF-Token": csrfToken, "Content-Type": "application/json" },
        },
      ).then(async (res) => {
        if (!res.ok) {
          const body = await res.json().catch(() => ({ detail: res.statusText }));
          throw new HttpError(res.status, body);
        }
        return res.json();
      }),
  });
}

// ── Testimonials ─────────────────────────────────────────────────────────────

export interface TestimonialPublic {
  id: number;
  body: string;
  computed_name: string;
}

export interface TestimonialPayload {
  body: string;
  privacy_mode: "public" | "anonymous_name_private" | "anonymous_no_name";
  display_name?: string;
  private_name?: string;
  consent: boolean;
}

export interface TestimonialAdmin {
  id: number;
  body: string;
  privacy_mode: string;
  display_name: string | null;
  private_name: string | null;
  alias_name: string | null;
  registration_id: number | null;
  consent: boolean;
  status: "pending" | "approved" | "rejected";
  featured: boolean;
  created_at: string;
}

export function useSubmitTestimony() {
  return useMutation({
    mutationFn: (payload: TestimonialPayload) => api.post("/testimonials", payload),
  });
}

export function useTestimonialsFeatured() {
  return useQuery<TestimonialPublic[], Error>({
    queryKey: ["testimonials", "featured"],
    queryFn: () => api.get("/testimonials/featured"),
  });
}

export function useAdminTestimonials() {
  return useQuery<TestimonialAdmin[], Error>({
    queryKey: ["admin", "testimonials"],
    queryFn: () =>
      fetch(`${import.meta.env.VITE_API_URL ?? "http://localhost:8000"}/admin/testimonials`, {
        credentials: "include",
      }).then(async (res) => {
        if (!res.ok) {
          const body = await res.json().catch(() => ({ detail: res.statusText }));
          throw new HttpError(res.status, body);
        }
        return res.json();
      }),
  });
}

export function useUpdateTestimonial(csrfToken: string) {
  return useMutation({
    mutationFn: ({ id, payload }: { id: number; payload: { body?: string; status?: string; featured?: boolean } }) =>
      fetch(`${import.meta.env.VITE_API_URL ?? "http://localhost:8000"}/admin/testimonials/${id}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "X-CSRF-Token": csrfToken, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }).then(async (res) => {
        if (!res.ok) {
          const body = await res.json().catch(() => ({ detail: res.statusText }));
          throw new HttpError(res.status, body);
        }
        return res.json();
      }),
  });
}

// ── Partners ───────────────────────────────────────────────────────────────────

export interface Partner {
  id: number;
  name: string;
  logo_url: string;
  website_url: string | null;
  location: string | null;
  sort_order: number;
  is_active: boolean;
}

export type PartnerCreate = Omit<Partner, "id">;
export type PartnerUpdate = Partial<PartnerCreate>;

export function usePartners() {
  return useQuery<Partner[], Error>({
    queryKey: ["partners"],
    queryFn: () => api.get("/partners"),
  });
}

export function useAdminPartners() {
  return useQuery<Partner[], Error>({
    queryKey: ["admin", "partners"],
    queryFn: () =>
      fetch(`${import.meta.env.VITE_API_URL ?? "http://localhost:8000"}/admin/partners`, {
        credentials: "include",
      }).then(async (res) => {
        if (!res.ok) {
          const body = await res.json().catch(() => ({ detail: res.statusText }));
          throw new HttpError(res.status, body);
        }
        return res.json();
      }),
  });
}

export function useCreatePartner(csrfToken: string) {
  return useMutation({
    mutationFn: (payload: PartnerCreate) =>
      fetch(`${import.meta.env.VITE_API_URL ?? "http://localhost:8000"}/admin/partners`, {
        method: "POST",
        credentials: "include",
        headers: { "X-CSRF-Token": csrfToken, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }).then(async (res) => {
        if (!res.ok) {
          const body = await res.json().catch(() => ({ detail: res.statusText }));
          throw new HttpError(res.status, body);
        }
        return res.json();
      }),
  });
}

export function useUpdatePartner(csrfToken: string) {
  return useMutation({
    mutationFn: ({ id, payload }: { id: number; payload: PartnerUpdate }) =>
      fetch(`${import.meta.env.VITE_API_URL ?? "http://localhost:8000"}/admin/partners/${id}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "X-CSRF-Token": csrfToken, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }).then(async (res) => {
        if (!res.ok) {
          const body = await res.json().catch(() => ({ detail: res.statusText }));
          throw new HttpError(res.status, body);
        }
        return res.json();
      }),
  });
}

export function useDeletePartner(csrfToken: string) {
  return useMutation({
    mutationFn: (id: number) =>
      fetch(`${import.meta.env.VITE_API_URL ?? "http://localhost:8000"}/admin/partners/${id}`, {
        method: "DELETE",
        credentials: "include",
        headers: { "X-CSRF-Token": csrfToken, "Content-Type": "application/json" },
      }).then(async (res) => {
        if (!res.ok) {
          const body = await res.json().catch(() => ({ detail: res.statusText }));
          throw new HttpError(res.status, body);
        }
        return res.json();
      }),
  });
}

export function useUploadImage(csrfToken: string) {
  return useMutation({
    mutationFn: (formData: FormData) =>
      fetch(`${import.meta.env.VITE_API_URL ?? "http://localhost:8000"}/admin/upload/image`, {
        method: "POST",
        credentials: "include",
        headers: { "X-CSRF-Token": csrfToken },
        body: formData,
      }).then(async (res) => {
        if (!res.ok) {
          const body = await res.json().catch(() => ({ detail: res.statusText }));
          throw new HttpError(res.status, body);
        }
        return res.json();
      }),
  });
}


// ── Users (Organizers & Volunteers) ──────────────────────────────────────────

export interface UserAdmin {
  id: number;
  name: string;
  email: string;
  role: "organizer" | "volunteer";
  is_active: boolean;
  created_at: string;
}

export interface CreateUserPayload {
  name: string;
  email: string;
  password: string;
  role: "organizer" | "volunteer";
}

export interface UpdateUserPayload {
  name?: string;
  role?: "organizer" | "volunteer";
  is_active?: boolean;
  password?: string;
}

export function useAdminUsers(csrfToken: string | null) {
  return useQuery<UserAdmin[], Error>({
    queryKey: ["admin-users"],
    queryFn: () =>
      fetch(`${import.meta.env.VITE_API_URL ?? "http://localhost:8000"}/admin/users`, {
        credentials: "include",
        headers: { "X-CSRF-Token": csrfToken ?? "" },
      }).then(async (res) => {
        if (!res.ok) {
          const body = await res.json().catch(() => ({ detail: res.statusText }));
          throw new HttpError(res.status, body);
        }
        return res.json();
      }),
    enabled: !!csrfToken,
  });
}

export function useCreateUser(csrfToken: string) {
  return useMutation({
    mutationFn: (payload: CreateUserPayload) =>
      fetch(`${import.meta.env.VITE_API_URL ?? "http://localhost:8000"}/admin/users`, {
        method: "POST",
        credentials: "include",
        headers: { "X-CSRF-Token": csrfToken, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }).then(async (res) => {
        if (!res.ok) {
          const body = await res.json().catch(() => ({ detail: res.statusText }));
          throw new HttpError(res.status, body);
        }
        return res.json();
      }),
  });
}

export function useUpdateUser(csrfToken: string) {
  return useMutation({
    mutationFn: ({ id, payload }: { id: number; payload: UpdateUserPayload }) =>
      fetch(`${import.meta.env.VITE_API_URL ?? "http://localhost:8000"}/admin/users/${id}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "X-CSRF-Token": csrfToken, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }).then(async (res) => {
        if (!res.ok) {
          const body = await res.json().catch(() => ({ detail: res.statusText }));
          throw new HttpError(res.status, body);
        }
        return res.json();
      }),
  });
}

export function useDeleteUser(csrfToken: string) {
  return useMutation({
    mutationFn: (id: number) =>
      fetch(`${import.meta.env.VITE_API_URL ?? "http://localhost:8000"}/admin/users/${id}`, {
        method: "DELETE",
        credentials: "include",
        headers: { "X-CSRF-Token": csrfToken },
      }).then(async (res) => {
        if (!res.ok) {
          const body = await res.json().catch(() => ({ detail: res.statusText }));
          throw new HttpError(res.status, body);
        }
        return res.json();
      }),
  });
}

// ── Check-in System ─────────────────────────────────────────────────────────

export interface CheckinLookupResult {
  id: number;
  first_name: string;
  last_name: string;
  other_names: string | null;
  date_of_birth: string;
  age: number | null;
  profession: string;
  student_status: boolean;
  school_name: string | null;
  location: string;
  accommodation_preference: string;
  invitation_by_someone: boolean;
  invitation_by_who: string | null;
  attended_before: boolean;
  phone_e164: string;
  email: string | null;
  church: string;
  ticket_code: string;
  registered_at: string;
  checked_in_at: string | null;
  source: string;
}

export interface WalkInPayload {
  first_name: string;
  last_name: string;
  other_names?: string | null;
  date_of_birth: string;
  profession: string;
  student_status: boolean;
  school_name?: string | null;
  location: string;
  accommodation_preference: "camp_site" | "hotel" | "hostel";
  invitation_by_someone: boolean;
  invitation_by_who?: string | null;
  phone: string;
  email?: string | null;
  church: string;
  attended_before: boolean;
}

export function useCheckinLookup(csrfToken: string | null, code: string) {
  return useQuery<CheckinLookupResult, Error>({
    queryKey: ["checkin-lookup", code],
    queryFn: () =>
      fetch(`${import.meta.env.VITE_API_URL ?? "http://localhost:8000"}/checkin/lookup/${encodeURIComponent(code)}`, {
        credentials: "include",
        headers: { "X-CSRF-Token": csrfToken ?? "" },
      }).then(async (res) => {
        if (!res.ok) {
          const body = await res.json().catch(() => ({ detail: res.statusText }));
          throw new HttpError(res.status, body);
        }
        return res.json();
      }),
    enabled: !!csrfToken && !!code,
    retry: false,
  });
}

export function useCheckinSearch(csrfToken: string | null, query: string) {
  return useQuery<CheckinLookupResult[], Error>({
    queryKey: ["checkin-search", query],
    queryFn: () =>
      fetch(`${import.meta.env.VITE_API_URL ?? "http://localhost:8000"}/checkin/search?q=${encodeURIComponent(query)}`, {
        credentials: "include",
        headers: { "X-CSRF-Token": csrfToken ?? "" },
      }).then(async (res) => {
        if (!res.ok) {
          const body = await res.json().catch(() => ({ detail: res.statusText }));
          throw new HttpError(res.status, body);
        }
        return res.json();
      }),
    enabled: !!csrfToken && query.length >= 3,
  });
}

export function useCheckinConfirm(csrfToken: string) {
  return useMutation({
    mutationFn: (code: string) =>
      fetch(`${import.meta.env.VITE_API_URL ?? "http://localhost:8000"}/checkin/confirm/${encodeURIComponent(code)}`, {
        method: "POST",
        credentials: "include",
        headers: { "X-CSRF-Token": csrfToken },
      }).then(async (res) => {
        if (!res.ok) {
          const body = await res.json().catch(() => ({ detail: res.statusText }));
          throw new HttpError(res.status, body);
        }
        return res.json();
      }),
  });
}

export function useUncheckIn(csrfToken: string) {
  return useMutation<{ detail: string }, HttpError, string>({
    mutationFn: (code: string) =>
      fetch(`${import.meta.env.VITE_API_URL ?? "http://localhost:8000"}/checkin/uncheck/${encodeURIComponent(code)}`, {
        method: "POST",
        credentials: "include",
        headers: { "X-CSRF-Token": csrfToken },
      }).then(async (res) => {
        if (!res.ok) {
          const body = await res.json().catch(() => ({ detail: res.statusText }));
          throw new HttpError(res.status, body);
        }
        return res.json();
      }),
  });
}

export function useWalkInRegistration(csrfToken: string) {
  return useMutation<CheckinLookupResult, HttpError, WalkInPayload>({
    mutationFn: (payload: WalkInPayload) =>
      fetch(`${import.meta.env.VITE_API_URL ?? "http://localhost:8000"}/checkin/walk-in`, {
        method: "POST",
        credentials: "include",
        headers: { "X-CSRF-Token": csrfToken, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }).then(async (res) => {
        if (!res.ok) {
          const body = await res.json().catch(() => ({ detail: res.statusText }));
          throw new HttpError(res.status, body);
        }
        return res.json();
      }),
  });
}

// ── Admin Gallery Hooks ──────────────────────────────────────────────────────

export interface AdminGalleryPhoto {
  id: number;
  slug: string;
  title: string;
  caption: string | null;
  category: string;
  year: number;
  thumb_url: string;
  full_url: string;
  width: number;
  height: number;
  alt_text: string | null;
  is_visible: boolean;
  sort_order: number;
  created_at: string;
  thumb: string;
  full: string;
  alt: string;
}

export interface GalleryPhotoUpdatePayload {
  title?: string;
  caption?: string;
  category?: string;
  year?: number;
  alt_text?: string;
  is_visible?: boolean;
  sort_order?: number;
}

export function useAdminGalleryPhotos(
  csrfToken?: string,
  params?: { category?: string; is_visible?: boolean; search?: string }
) {
  return useQuery<AdminGalleryPhoto[]>({
    queryKey: ["admin", "gallery", params],
    queryFn: () => {
      const searchParams = new URLSearchParams();
      if (params?.category && params.category !== "All") searchParams.set("category", params.category);
      if (params?.is_visible !== undefined) searchParams.set("is_visible", String(params.is_visible));
      if (params?.search) searchParams.set("search", params.search);

      const qs = searchParams.toString();
      const url = `${import.meta.env.VITE_API_URL ?? "http://localhost:8000"}/admin/gallery${qs ? `?${qs}` : ""}`;
      return fetch(url, {
        credentials: "include",
        headers: { "X-CSRF-Token": csrfToken ?? "" },
      }).then(async (res) => {
        if (!res.ok) {
          const body = await res.json().catch(() => ({ detail: res.statusText }));
          throw new HttpError(res.status, body);
        }
        return res.json();
      });
    },
    enabled: !!csrfToken,
  });
}

export function useUploadGalleryPhoto(csrfToken?: string) {
  return useMutation({
    mutationFn: (formData: FormData) =>
      fetch(`${import.meta.env.VITE_API_URL ?? "http://localhost:8000"}/admin/gallery/upload`, {
        method: "POST",
        credentials: "include",
        headers: { "X-CSRF-Token": csrfToken ?? "" },
        body: formData,
      }).then(async (res) => {
        if (!res.ok) {
          const body = await res.json().catch(() => ({ detail: res.statusText }));
          throw new HttpError(res.status, body);
        }
        return res.json() as Promise<AdminGalleryPhoto>;
      }),
  });
}

export function useUpdateGalleryPhoto(csrfToken?: string) {
  return useMutation({
    mutationFn: ({ id, payload }: { id: number; payload: GalleryPhotoUpdatePayload }) =>
      fetch(`${import.meta.env.VITE_API_URL ?? "http://localhost:8000"}/admin/gallery/${id}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "X-CSRF-Token": csrfToken ?? "", "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }).then(async (res) => {
        if (!res.ok) {
          const body = await res.json().catch(() => ({ detail: res.statusText }));
          throw new HttpError(res.status, body);
        }
        return res.json() as Promise<AdminGalleryPhoto>;
      }),
  });
}

export function useDeleteGalleryPhoto(csrfToken?: string) {
  return useMutation({
    mutationFn: (id: number) =>
      fetch(`${import.meta.env.VITE_API_URL ?? "http://localhost:8000"}/admin/gallery/${id}`, {
        method: "DELETE",
        credentials: "include",
        headers: { "X-CSRF-Token": csrfToken ?? "" },
      }).then(async (res) => {
        if (!res.ok) {
          const body = await res.json().catch(() => ({ detail: res.statusText }));
          throw new HttpError(res.status, body);
        }
        return res.json();
      }),
  });
}

// ── Broadcast SMS ────────────────────────────────────────────────────────────

export type BroadcastAudience = "all" | "checked_in" | "not_checked_in";

export interface BroadcastSmsLogItem {
  id: number;
  registration_id: number | null;
  to_phone: string;
  status: string;
  created_at: string;
}

export interface BroadcastSmsSummaryResponse {
  total_all: number;
  total_checked_in: number;
  total_not_checked_in: number;
  recent_logs: BroadcastSmsLogItem[];
}

export interface BroadcastSmsResponse {
  total_recipients: number;
  sent: number;
  failed: number;
  detail: string;
}

export function useBroadcastSmsSummary(csrfToken: string | null) {
  return useQuery<BroadcastSmsSummaryResponse, Error>({
    queryKey: ["admin-broadcast-sms-summary"],
    queryFn: () =>
      fetch(`${import.meta.env.VITE_API_URL ?? "http://localhost:8000"}/admin/sms/broadcast/summary`, {
        credentials: "include",
        headers: { "X-CSRF-Token": csrfToken ?? "" },
      }).then(async (res) => {
        if (!res.ok) {
          const body = await res.json().catch(() => ({ detail: res.statusText }));
          throw new HttpError(res.status, body);
        }
        return res.json();
      }),
    enabled: !!csrfToken,
  });
}

export function useSendBroadcastSms(csrfToken: string) {
  return useMutation<BroadcastSmsResponse, HttpError, { message: string; audience: BroadcastAudience }>({
    mutationFn: (payload) =>
      fetch(`${import.meta.env.VITE_API_URL ?? "http://localhost:8000"}/admin/sms/broadcast`, {
        method: "POST",
        credentials: "include",
        headers: { "X-CSRF-Token": csrfToken, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }).then(async (res) => {
        if (!res.ok) {
          const body = await res.json().catch(() => ({ detail: res.statusText }));
          throw new HttpError(res.status, body);
        }
        return res.json();
      }),
  });
}

