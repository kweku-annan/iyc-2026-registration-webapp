/**
 * Event Door Management (Check-in & Walk-in Registration) — /check-in
 *
 * Accessible to both 'volunteer' and 'organizer' roles.
 * Supports:
 *  - Camera QR code scanning (using jsQR)
 *  - Ticket code lookup (raw 8-char, XXXX-XXXX, or /c/CODE URLs)
 *  - Name / phone search
 *  - Walk-in registration (immediately checked in)
 */

import { useState, useEffect, useRef, useCallback } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import jsQR from "jsqr";
import PhoneInput, { isValidPhoneNumber } from "react-phone-number-input";
import "react-phone-number-input/style.css";
import {
  ArrowLeft,
  Camera,
  CheckCircle,
  CheckCircle2,
  LogOut,
  QrCode,
  RotateCcw,
  Search,
  User as UserIcon,
  UserPlus,
  X,
} from "lucide-react";
import { useAdminAuth } from "../lib/adminAuth";
import { HttpError } from "../lib/api";
import {
  useCheckinConfirm,
  useCheckinLookup,
  useCheckinSearch,
  useUncheckIn,
  useWalkInRegistration,
} from "../lib/queries";
import { FormField, Input, useToast } from "../components";

const DARK = "#0a1a20";
const CARD_BG = "rgba(255,255,255,0.05)";
const BORDER = "rgba(103,163,177,0.2)";

const INPUT_STYLE: React.CSSProperties = {
  width: "100%",
  background: "#0d2129",
  border: "1px solid rgba(255,255,255,0.18)",
  borderRadius: "0.625rem",
  padding: "0.7rem 0.875rem",
  color: "white",
  fontFamily: "var(--font-sans)",
  fontSize: "0.9rem",
  outline: "none",
};

const walkInSchema = z.object({
  first_name: z
    .string()
    .min(2, "First name must be at least 2 characters")
    .max(150, "First name is too long"),
  last_name: z
    .string()
    .min(2, "Last name must be at least 2 characters")
    .max(150, "Last name is too long"),
  other_names: z.string().max(150).optional(),
  dob_day: z
    .string()
    .min(1, "Day is required")
    .refine((v) => {
      const n = parseInt(v, 10);
      return !isNaN(n) && n >= 1 && n <= 31;
    }, "Day must be between 1 and 31"),
  dob_month: z
    .string()
    .min(1, "Month is required")
    .refine((v) => {
      const n = parseInt(v, 10);
      return !isNaN(n) && n >= 1 && n <= 12;
    }, "Month must be between 1 and 12"),
  dob_year: z
    .string()
    .optional()
    .refine((v) => {
      if (!v || v.trim() === "") return true;
      const n = parseInt(v, 10);
      return !isNaN(n) && n >= 1900 && n <= new Date().getFullYear();
    }, "Please enter a valid year"),
  profession: z.string().min(2, "Profession must be at least 2 characters").max(150),
  student_status: z.enum(["yes", "no"], { required_error: "Please select an option" }),
  school_name: z.string().max(150).optional(),
  location: z.string().min(2, "Location is required").max(150),
  accommodation_preference: z.enum(["camp_site", "hotel", "hostel"], {
    required_error: "Please select an accommodation preference",
  }),
  invitation_by_someone: z.enum(["yes", "no"], { required_error: "Please select an option" }),
  invitation_by_who: z.string().max(150).optional(),
  church: z
    .string()
    .min(2, "Church name must be at least 2 characters")
    .max(150, "Church name is too long"),
  attended_before: z.enum(["yes", "no"], {
    required_error: "Please select an option",
  }),
  email: z
    .string()
    .email("Please enter a valid email address")
    .optional()
    .or(z.literal("")),
});

type WalkInForm = z.infer<typeof walkInSchema>;

/** Extract an 8-character ticket code from a raw code, hyphenated code (XXXX-XXXX), or /c/CODE QR URL. */
function extractTicketCode(raw: string): string | null {
  const trimmed = raw.trim();
  const urlMatch = trimmed.match(/\/c\/([A-Za-z0-9-]+)/i);
  const candidate = (urlMatch ? urlMatch[1] : trimmed).replace(/-/g, "").toUpperCase();
  return /^[A-Z0-9]{8}$/.test(candidate) ? candidate : null;
}

function formatTicketCode(raw: string): string {
  const cleaned = raw.replace(/-/g, "").toUpperCase();
  return cleaned.length === 8 ? `${cleaned.slice(0, 4)}-${cleaned.slice(4)}` : cleaned;
}

function QrScannerModal({
  onDetected,
  onClose,
}: {
  onDetected: (rawValue: string) => void;
  onClose: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [cameraError, setCameraError] = useState("");

  useEffect(() => {
    let stream: MediaStream | null = null;
    let rafId = 0;
    let active = true;

    async function startCamera() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          setCameraError("Camera access is not supported in this browser. Please enter the ticket code manually.");
          return;
        }
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment" },
          audio: false,
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
          rafId = requestAnimationFrame(scanFrame);
        }
      } catch {
        setCameraError("Unable to access camera. Please allow camera permission or enter the ticket code manually.");
      }
    }

    function scanFrame() {
      if (!active) return;
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (video && canvas && video.readyState === video.HAVE_ENOUGH_DATA) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const result = jsQR(imageData.data, imageData.width, imageData.height, {
            inversionAttempts: "dontInvert",
          });
          if (result?.data) {
            onDetected(result.data);
            return;
          }
        }
      }
      rafId = requestAnimationFrame(scanFrame);
    }

    void startCamera();

    return () => {
      active = false;
      if (rafId) cancelAnimationFrame(rafId);
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
    };
  }, [onDetected]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Scan Ticket QR Code"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 60,
        background: "rgba(0,0,0,0.8)",
        backdropFilter: "blur(4px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "1rem",
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: 420,
          background: "#0d2129",
          border: `1px solid ${BORDER}`,
          borderRadius: "1.25rem",
          padding: "1.25rem",
          display: "flex",
          flexDirection: "column",
          gap: "1rem",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", color: "var(--color-ice)", fontWeight: 600 }}>
            <QrCode size={18} /> Scan Attendee QR Code
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close scanner"
            style={{
              background: "rgba(255,255,255,0.08)",
              border: "none",
              color: "white",
              borderRadius: "0.5rem",
              padding: "0.35rem",
              cursor: "pointer",
            }}
          >
            <X size={18} />
          </button>
        </div>

        {cameraError ? (
          <div
            style={{
              padding: "1rem",
              borderRadius: "0.75rem",
              background: "rgba(239,68,68,0.14)",
              border: "1px solid rgba(239,68,68,0.35)",
              color: "#fecaca",
              fontSize: "0.875rem",
            }}
          >
            {cameraError}
          </div>
        ) : (
          <div
            style={{
              position: "relative",
              borderRadius: "0.875rem",
              overflow: "hidden",
              background: "#000",
              aspectRatio: "4 / 3",
            }}
          >
            <video
              ref={videoRef}
              playsInline
              muted
              style={{ width: "100%", height: "100%", objectFit: "cover" }}
            />
            <canvas ref={canvasRef} style={{ display: "none" }} />
            <div
              aria-hidden="true"
              style={{
                position: "absolute",
                inset: "18%",
                border: "2px solid var(--color-ice)",
                borderRadius: "0.75rem",
                boxShadow: "0 0 0 9999px rgba(0,0,0,0.35)",
                pointerEvents: "none",
              }}
            />
          </div>
        )}

        <p style={{ fontSize: "0.8rem", color: "rgba(255,255,255,0.55)", textAlign: "center" }}>
          Point the camera at the QR code on the attendee&apos;s ticket.
        </p>
      </div>
    </div>
  );
}

export function CheckinPage() {
  const { user, csrfToken, logout } = useAdminAuth();
  const { push: notify } = useToast();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialCode = searchParams.get("code") || "";
  const [searchQuery, setSearchQuery] = useState(initialCode);
  const [debouncedQuery, setDebouncedQuery] = useState(initialCode);
  const [scannerOpen, setScannerOpen] = useState(false);

  const [activeTab, setActiveTab] = useState<"search" | "walkin">("search");

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedQuery(searchQuery);
    }, 350);
    return () => clearTimeout(handler);
  }, [searchQuery]);

  const extractedCode = extractTicketCode(debouncedQuery);

  const { data: lookupData, isLoading: isLookupLoading } = useCheckinLookup(
    csrfToken,
    extractedCode ?? ""
  );
  const { data: searchData, isLoading: isSearchLoading } = useCheckinSearch(
    csrfToken,
    !extractedCode && debouncedQuery.trim().length >= 3 ? debouncedQuery.trim() : ""
  );

  const confirmMutation = useCheckinConfirm(csrfToken);
  const uncheckMutation = useUncheckIn(csrfToken);
  const walkInMutation = useWalkInRegistration(csrfToken);
  const [confirmUncheckCode, setConfirmUncheckCode] = useState<string | null>(null);

  // Walk-in form state (mirrors RegisterPage.tsx)
  const [walkinPhone, setWalkinPhone] = useState("");
  const [walkinPhoneError, setWalkinPhoneError] = useState("");
  const [walkinError, setWalkinError] = useState("");

  const {
    register: registerWalkIn,
    handleSubmit: handleWalkInSubmit,
    watch: watchWalkIn,
    reset: resetWalkInForm,
    formState: { errors: walkInErrors, isSubmitting: isWalkInSubmitting },
  } = useForm<WalkInForm>({
    resolver: zodResolver(walkInSchema),
  });

  const walkinStudentStatus = watchWalkIn("student_status");
  const walkinInvitationBySomeone = watchWalkIn("invitation_by_someone");
  const walkinAttendedBefore = watchWalkIn("attended_before");
  const walkinAccommodationPreference = watchWalkIn("accommodation_preference");

  const handleQrDetected = useCallback(
    (rawValue: string) => {
      setScannerOpen(false);
      const code = extractTicketCode(rawValue);
      if (code) {
        setSearchQuery(code);
        setDebouncedQuery(code);
        setSearchParams({ code });
        notify(`QR scanned: ${formatTicketCode(code)}`, "info");
      } else {
        setSearchQuery(rawValue);
        setDebouncedQuery(rawValue);
        notify("QR code scanned, searching…", "info");
      }
    },
    [notify, setSearchParams]
  );

  async function handleConfirm(code: string) {
    try {
      await confirmMutation.mutateAsync(code);
      await queryClient.invalidateQueries({ queryKey: ["checkin-lookup"] });
      await queryClient.invalidateQueries({ queryKey: ["checkin-search"] });
      notify(`Check-in confirmed for ${formatTicketCode(code)}.`, "success");
    } catch (err) {
      const msg = err instanceof HttpError ? err.body.detail : "Failed to confirm check-in.";
      notify(msg, "error");
    }
  }

  async function handleUncheck(code: string) {
    try {
      await uncheckMutation.mutateAsync(code);
      setConfirmUncheckCode(null);
      await queryClient.invalidateQueries({ queryKey: ["checkin-lookup"] });
      await queryClient.invalidateQueries({ queryKey: ["checkin-search"] });
      notify(`Check-in undone for ${formatTicketCode(code)}.`, "info");
    } catch (err) {
      const msg = err instanceof HttpError ? err.body.detail : "Failed to undo check-in.";
      notify(msg, "error");
      setConfirmUncheckCode(null);
    }
  }

  async function handleWalkIn(data: WalkInForm) {
    setWalkinError("");
    setWalkinPhoneError("");

    if (!walkinPhone || !isValidPhoneNumber(walkinPhone)) {
      setWalkinPhoneError("Please enter a valid phone number");
      return;
    }

    const paddedDay = data.dob_day.padStart(2, "0");
    const paddedMonth = data.dob_month.padStart(2, "0");
    const dateOfBirth =
      data.dob_year && data.dob_year.trim() !== ""
        ? `${data.dob_year.trim()}-${paddedMonth}-${paddedDay}`
        : `${paddedMonth}-${paddedDay}`;

    try {
      const res = await walkInMutation.mutateAsync({
        first_name: data.first_name.trim(),
        last_name: data.last_name.trim(),
        other_names: data.other_names?.trim() || null,
        date_of_birth: dateOfBirth,
        profession: data.profession.trim(),
        student_status: data.student_status === "yes",
        school_name: data.school_name?.trim() || null,
        location: data.location.trim(),
        accommodation_preference: data.accommodation_preference,
        invitation_by_someone: data.invitation_by_someone === "yes",
        invitation_by_who: data.invitation_by_who?.trim() || null,
        phone: walkinPhone,
        email: data.email?.trim() || null,
        church: data.church.trim(),
        attended_before: data.attended_before === "yes",
      });

      notify(
        `Walk-in registered & checked in! Ticket: ${formatTicketCode(res.ticket_code)}`,
        "success"
      );

      resetWalkInForm();
      setWalkinPhone("");
      setSearchQuery(res.ticket_code);
      setDebouncedQuery(res.ticket_code);
      setActiveTab("search");
    } catch (err) {
      const msg = err instanceof HttpError ? err.body.detail : "Failed to register walk-in.";
      setWalkinError(msg);
      notify(msg, "error");
    }
  }

  const results = extractedCode && lookupData ? [lookupData] : searchData || [];

  return (
    <div style={{ minHeight: "100dvh", background: DARK, color: "white", fontFamily: "var(--font-sans)" }}>
      <meta name="robots" content="noindex, nofollow" />

      {scannerOpen && (
        <QrScannerModal
          onDetected={handleQrDetected}
          onClose={() => setScannerOpen(false)}
        />
      )}

      {/* Top Staff Bar */}
      <header
        style={{
          background: "#0d2129",
          borderBottom: "1px solid rgba(103,163,177,0.15)",
          padding: "0.875rem 1.25rem",
        }}
      >
        <div
          style={{
            maxWidth: 760,
            margin: "0 auto",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "0.75rem",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
            {user.role === "organizer" && (
              <Link
                to="/admin/dashboard"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "0.35rem",
                  padding: "0.4rem 0.7rem",
                  borderRadius: "0.5rem",
                  background: "rgba(255,255,255,0.06)",
                  border: "1px solid rgba(255,255,255,0.12)",
                  color: "var(--color-ice)",
                  fontSize: "0.8rem",
                  textDecoration: "none",
                }}
              >
                <ArrowLeft size={14} /> Admin
              </Link>
            )}
            <div>
              <div style={{ fontWeight: 600, fontSize: "0.95rem", color: "white" }}>
                IYC-2026 Door Check-in
              </div>
              <div style={{ fontSize: "0.75rem", color: "rgba(255,255,255,0.65)" }}>
                Welcome, <strong style={{ color: "var(--color-ice)" }}>{user.name || user.email}</strong>
                {user.name ? ` (${user.email})` : ""} •{" "}
                <span style={{ textTransform: "uppercase", color: "var(--color-highlight)" }}>
                  {user.role}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void logout()}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "0.4rem",
              padding: "0.45rem 0.75rem",
              borderRadius: "0.5rem",
              background: "transparent",
              border: "1px solid rgba(255,255,255,0.15)",
              color: "rgba(255,255,255,0.7)",
              fontSize: "0.8rem",
              cursor: "pointer",
            }}
          >
            <LogOut size={14} /> Sign Out
          </button>
        </div>
      </header>

      <main style={{ maxWidth: 760, margin: "0 auto", padding: "1.5rem 1rem 3rem" }}>
        <h1
          style={{
            fontFamily: "var(--font-serif)",
            fontSize: "1.9rem",
            color: "var(--color-ice)",
            textAlign: "center",
            marginBottom: "1.25rem",
          }}
        >
          Event Door Management
        </h1>

        {/* Tabs */}
        <div
          style={{
            background: CARD_BG,
            border: `1px solid ${BORDER}`,
            padding: "0.35rem",
            borderRadius: "0.875rem",
            marginBottom: "1.5rem",
          }}
          className="flex flex-col sm:flex-row gap-1.5"
        >
          <button
            type="button"
            onClick={() => setActiveTab("search")}
            style={{
              border: "none",
              cursor: "pointer",
              background: activeTab === "search" ? "var(--color-ice)" : "transparent",
              color: activeTab === "search" ? DARK : "rgba(255,255,255,0.75)",
            }}
            className="flex-1 flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg font-semibold text-sm min-h-[44px]"
          >
            <Search size={16} /> Check-in (QR / Code / Name)
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("walkin")}
            style={{
              border: "none",
              cursor: "pointer",
              background: activeTab === "walkin" ? "var(--color-ice)" : "transparent",
              color: activeTab === "walkin" ? DARK : "rgba(255,255,255,0.75)",
            }}
            className="flex-1 flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg font-semibold text-sm min-h-[44px]"
          >
            <UserPlus size={16} /> Walk-in Registration
          </button>
        </div>

        {/* Search & QR Scan Tab */}
        {activeTab === "search" && (
          <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
            <div style={{ display: "flex", gap: "0.625rem", flexWrap: "wrap" }}>
              <div style={{ position: "relative", flex: "1 1 260px" }}>
                <input
                  type="text"
                  placeholder="Enter ticket code (e.g. ABCD-1234), name, or phone..."
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    if (!e.target.value) setSearchParams({});
                  }}
                  style={{
                    ...INPUT_STYLE,
                    padding: "0.875rem 2.5rem 0.875rem 1rem",
                    fontSize: "1rem",
                  }}
                  autoFocus
                />
                {searchQuery && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => {
                      setSearchQuery("");
                      setDebouncedQuery("");
                      setSearchParams({});
                    }}
                    style={{
                      position: "absolute",
                      right: "0.75rem",
                      top: "50%",
                      transform: "translateY(-50%)",
                      background: "transparent",
                      border: "none",
                      color: "rgba(255,255,255,0.5)",
                      cursor: "pointer",
                    }}
                  >
                    <X size={16} />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => setScannerOpen(true)}
                style={{
                  background: "var(--color-ice)",
                  color: DARK,
                  border: "none",
                  cursor: "pointer",
                }}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 font-semibold text-sm px-5 py-3.5 rounded-[0.625rem] whitespace-nowrap min-h-[48px]"
              >
                <Camera size={18} /> Scan QR Code
              </button>
            </div>

            {debouncedQuery.trim().length > 0 && debouncedQuery.trim().length < 3 && !extractedCode && (
              <p style={{ color: "rgba(255,255,255,0.5)", fontSize: "0.85rem" }}>
                Type at least 3 characters to search, or enter an 8-character ticket code.
              </p>
            )}

            {(isLookupLoading || isSearchLoading) && (
              <div style={{ textAlign: "center", padding: "2rem", color: "rgba(255,255,255,0.5)" }}>
                Searching…
              </div>
            )}

            {!isLookupLoading &&
              !isSearchLoading &&
              (extractedCode || debouncedQuery.trim().length >= 3) &&
              results.length === 0 && (
                <div
                  style={{
                    textAlign: "center",
                    padding: "2rem",
                    color: "rgba(255,255,255,0.55)",
                    background: CARD_BG,
                    border: `1px solid ${BORDER}`,
                    borderRadius: "1rem",
                  }}
                >
                  No attendee found for &ldquo;{debouncedQuery}&rdquo;.
                </div>
              )}

            <div style={{ display: "flex", flexDirection: "column", gap: "0.875rem" }}>
              {results.map((reg) => (
                <div
                  key={reg.id}
                  style={{
                    background: CARD_BG,
                    border: `1px solid ${reg.checked_in_at ? "rgba(34,197,94,0.35)" : BORDER}`,
                    borderRadius: "1rem",
                    padding: "1.25rem",
                    display: "flex",
                    flexWrap: "wrap",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "1rem",
                  }}
                >
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                      <h3 style={{ fontSize: "1.15rem", fontWeight: 600, color: "var(--color-ice)" }}>
                        {[reg.first_name, reg.other_names, reg.last_name].filter(Boolean).join(" ")}
                      </h3>
                      {reg.source === "walk_in" && (
                        <span
                          style={{
                            padding: "0.15rem 0.5rem",
                            borderRadius: 999,
                            fontSize: "0.7rem",
                            fontWeight: 600,
                            background: "rgba(168,85,247,0.2)",
                            color: "#d8b4fe",
                          }}
                        >
                          Walk-in
                        </span>
                      )}
                    </div>
                    <p style={{ color: "rgba(255,255,255,0.75)", fontSize: "0.9rem", marginTop: "0.2rem" }}>
                      {reg.church} • {reg.location}
                    </p>
                    <p style={{ color: "rgba(255,255,255,0.5)", fontSize: "0.8rem", marginTop: "0.2rem" }}>
                      {reg.phone_e164} • Ticket:{" "}
                      <strong style={{ color: "white", letterSpacing: "0.05em" }}>
                        {formatTicketCode(reg.ticket_code)}
                      </strong>
                    </p>
                  </div>

                  <div className="w-full sm:w-auto flex flex-col gap-2">
                    {reg.checked_in_at ? (
                      <>
                        <div
                          style={{
                            background: "rgba(34,197,94,0.16)",
                            border: "1px solid rgba(34,197,94,0.4)",
                            color: "#86efac",
                          }}
                          className="w-full sm:w-auto inline-flex items-center justify-center sm:justify-start gap-2 px-4 py-2.5 rounded-xl"
                        >
                          <CheckCircle2 size={18} />
                          <div>
                            <div style={{ fontWeight: 600, fontSize: "0.85rem" }}>Checked In</div>
                            <div style={{ fontSize: "0.72rem", opacity: 0.85 }}>
                              {new Date(reg.checked_in_at).toLocaleTimeString()}
                            </div>
                          </div>
                        </div>

                        {confirmUncheckCode === reg.ticket_code ? (
                          <div className="flex gap-2">
                            <button
                              type="button"
                              disabled={uncheckMutation.isPending}
                              onClick={() => void handleUncheck(reg.ticket_code)}
                              style={{
                                background: "rgba(239,68,68,0.28)",
                                border: "1px solid rgba(239,68,68,0.5)",
                                color: "#fecaca",
                                cursor: uncheckMutation.isPending ? "not-allowed" : "pointer",
                              }}
                              className="flex-1 text-xs font-semibold px-3 py-2 rounded-lg min-h-[36px]"
                            >
                              {uncheckMutation.isPending ? "Undoing…" : "Confirm Undo"}
                            </button>
                            <button
                              type="button"
                              disabled={uncheckMutation.isPending}
                              onClick={() => setConfirmUncheckCode(null)}
                              style={{
                                background: "rgba(255,255,255,0.08)",
                                border: "1px solid rgba(255,255,255,0.15)",
                                color: "rgba(255,255,255,0.75)",
                                cursor: "pointer",
                              }}
                              className="flex-1 text-xs px-3 py-2 rounded-lg min-h-[36px]"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmUncheckCode(reg.ticket_code)}
                            style={{
                              background: "rgba(255,255,255,0.06)",
                              border: "1px solid rgba(255,255,255,0.16)",
                              color: "rgba(255,255,255,0.75)",
                              cursor: "pointer",
                            }}
                            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 text-xs font-medium px-3 py-2 rounded-lg min-h-[36px]"
                          >
                            <RotateCcw size={13} /> Undo Check-in
                          </button>
                        )}
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleConfirm(reg.ticket_code)}
                        disabled={confirmMutation.isPending}
                        style={{
                          background: "var(--color-ice)",
                          color: DARK,
                          border: "none",
                          cursor: confirmMutation.isPending ? "not-allowed" : "pointer",
                          opacity: confirmMutation.isPending ? 0.6 : 1,
                        }}
                        className="w-full sm:w-auto font-bold text-sm px-5 py-3 rounded-xl min-h-[44px]"
                      >
                        {confirmMutation.isPending ? "Confirming…" : "Confirm Check-in"}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Walk-in Registration Tab (mirrors online RegisterPage.tsx) */}
        {activeTab === "walkin" && (
          <div style={{ background: CARD_BG, border: `1px solid ${BORDER}`, borderRadius: "1.25rem" }} className="p-4 sm:p-6">
            <div style={{ marginBottom: "1.25rem" }}>
              <h2
                style={{
                  fontFamily: "var(--font-serif)",
                  fontSize: "1.5rem",
                  color: "var(--color-ice)",
                  marginBottom: "0.25rem",
                }}
              >
                Attendee details
              </h2>
              <p style={{ fontSize: "0.875rem", color: "rgba(255,255,255,0.6)" }}>
                Fill in the details below to complete walk-in registration and check-in.
              </p>
            </div>

            <form
              onSubmit={handleWalkInSubmit(handleWalkIn)}
              className="flex flex-col gap-5"
              noValidate
            >
              {walkinError && (
                <div
                  role="alert"
                  style={{
                    padding: "0.75rem 1rem",
                    borderRadius: "0.75rem",
                    background: "rgba(239,68,68,0.16)",
                    border: "1px solid rgba(239,68,68,0.4)",
                    color: "#fecaca",
                    fontSize: "0.875rem",
                  }}
                >
                  {walkinError}
                </div>
              )}

              {/* ── Contact Info ── */}
              <FormField label="Phone Number" htmlFor="walkin-phone-input" required error={walkinPhoneError}>
                <div
                  className="flex items-center gap-2 rounded-xl px-4 py-3 transition-all duration-200"
                  style={{
                    background: "rgba(255,255,255,0.1)",
                    border: `1px solid ${walkinPhoneError ? "rgba(239,68,68,0.6)" : "rgba(103,163,177,0.4)"}`,
                  }}
                >
                  <PhoneInput
                    id="walkin-phone-input"
                    international
                    defaultCountry="GH"
                    value={walkinPhone}
                    onChange={(v) => {
                      setWalkinPhone(v ?? "");
                      if (walkinPhoneError) setWalkinPhoneError("");
                    }}
                    placeholder="024 000 0000"
                    aria-label="Phone number"
                  />
                </div>
              </FormField>

              <FormField
                label="Email Address"
                htmlFor="walkin-email"
                error={walkInErrors.email?.message}
              >
                <Input
                  id="walkin-email"
                  type="email"
                  placeholder="Optional — e.g. kofi@example.com"
                  autoComplete="email"
                  error={!!walkInErrors.email}
                  {...registerWalkIn("email")}
                />
              </FormField>

              {/* ── Personal Info ── */}
              <FormField label="First Name" htmlFor="walkin-first-name" required error={walkInErrors.first_name?.message}>
                <Input
                  id="walkin-first-name"
                  type="text"
                  placeholder="e.g. Kofi"
                  autoComplete="given-name"
                  error={!!walkInErrors.first_name}
                  {...registerWalkIn("first_name")}
                />
              </FormField>

              <FormField label="Last Name" htmlFor="walkin-last-name" required error={walkInErrors.last_name?.message}>
                <Input
                  id="walkin-last-name"
                  type="text"
                  placeholder="e.g. Mensah"
                  autoComplete="family-name"
                  error={!!walkInErrors.last_name}
                  {...registerWalkIn("last_name")}
                />
              </FormField>

              <FormField label="Other Names" htmlFor="walkin-other-names" error={walkInErrors.other_names?.message}>
                <Input
                  id="walkin-other-names"
                  type="text"
                  placeholder="Optional"
                  error={!!walkInErrors.other_names}
                  {...registerWalkIn("other_names")}
                />
              </FormField>

              <FormField
                label="Date of Birth"
                htmlFor="walkin-dob-day"
                required
                error={
                  walkInErrors.dob_day?.message ||
                  walkInErrors.dob_month?.message ||
                  walkInErrors.dob_year?.message
                }
              >
                <p className="text-xs mb-3" style={{ color: "rgba(255,255,255,0.7)" }}>
                  Day and month are required. Year is optional.
                </p>
                <div className="grid grid-cols-3 gap-2">
                  <div className="min-w-0">
                    <Input
                      id="walkin-dob-day"
                      type="number"
                      placeholder="Day"
                      min={1}
                      max={31}
                      className="px-2.5 sm:px-4"
                      error={!!walkInErrors.dob_day}
                      {...registerWalkIn("dob_day")}
                    />
                    <span className="block text-xs mt-1 text-center" style={{ color: "rgba(255,255,255,0.5)" }}>Day *</span>
                  </div>
                  <div className="min-w-0">
                    <Input
                      id="walkin-dob-month"
                      type="number"
                      placeholder="Month"
                      min={1}
                      max={12}
                      className="px-2.5 sm:px-4"
                      error={!!walkInErrors.dob_month}
                      {...registerWalkIn("dob_month")}
                    />
                    <span className="block text-xs mt-1 text-center" style={{ color: "rgba(255,255,255,0.5)" }}>Month *</span>
                  </div>
                  <div className="min-w-0">
                    <Input
                      id="walkin-dob-year"
                      type="number"
                      placeholder="Year"
                      min={1900}
                      max={new Date().getFullYear()}
                      className="px-2.5 sm:px-4"
                      error={!!walkInErrors.dob_year}
                      {...registerWalkIn("dob_year")}
                    />
                    <span className="block text-xs mt-1 text-center" style={{ color: "rgba(255,255,255,0.5)" }}>Year (opt.)</span>
                  </div>
                </div>
              </FormField>

              <FormField label="Profession" htmlFor="walkin-profession" required error={walkInErrors.profession?.message}>
                <Input
                  id="walkin-profession"
                  type="text"
                  placeholder="e.g. Teacher"
                  error={!!walkInErrors.profession}
                  {...registerWalkIn("profession")}
                />
              </FormField>

              <FormField label="Location / City" htmlFor="walkin-location" required error={walkInErrors.location?.message}>
                <Input
                  id="walkin-location"
                  type="text"
                  placeholder="e.g. Accra"
                  error={!!walkInErrors.location}
                  {...registerWalkIn("location")}
                />
              </FormField>

              <FormField
                label="Accommodation Preference"
                htmlFor="walkin-accommodation-camp_site"
                required
                error={walkInErrors.accommodation_preference?.message}
              >
                <p className="text-xs mb-3" style={{ color: "rgba(255,255,255,0.7)" }}>
                  Limited Accommodation is provided at the camp site. For hotel or hostel reservation, you will be contacted by the Organizers.
                </p>
                <div className="flex flex-col sm:flex-row gap-3">
                  {(["camp_site", "hotel", "hostel"] as const).map((val) => {
                    const isSelected = walkinAccommodationPreference === val;
                    const displayLabel = val === "camp_site" ? "Camp Site" : val === "hotel" ? "Hotel" : "Hostel";
                    return (
                      <label
                        key={val}
                        className="flex-1 flex items-center justify-center gap-2 rounded-xl py-3 cursor-pointer font-sans text-sm font-medium transition-all duration-200 text-center"
                        style={{
                          border: isSelected ? "1px solid var(--color-ice)" : "1px solid rgba(103,163,177,0.4)",
                          background: isSelected ? "var(--color-ice)" : "rgba(255,255,255,0.05)",
                          color: isSelected ? "var(--color-primary)" : "rgba(255,255,255,0.8)",
                        }}
                      >
                        <input
                          type="radio"
                          id={`walkin-accommodation-${val}`}
                          value={val}
                          className="sr-only"
                          {...registerWalkIn("accommodation_preference")}
                        />
                        {displayLabel}
                      </label>
                    );
                  })}
                </div>
              </FormField>

              <FormField label="Are you a student?" htmlFor="walkin-student-status-yes" required error={walkInErrors.student_status?.message}>
                <div className="flex gap-3">
                  {(["yes", "no"] as const).map((val) => {
                    const isSelected = walkinStudentStatus === val;
                    return (
                      <label
                        key={val}
                        className="flex-1 flex items-center justify-center gap-2 rounded-xl py-3 cursor-pointer font-sans text-sm font-medium transition-all duration-200"
                        style={{
                          border: isSelected ? "1px solid var(--color-ice)" : "1px solid rgba(103,163,177,0.4)",
                          background: isSelected ? "var(--color-ice)" : "rgba(255,255,255,0.05)",
                          color: isSelected ? "var(--color-primary)" : "rgba(255,255,255,0.8)",
                        }}
                      >
                        <input
                          type="radio"
                          id={`walkin-student-status-${val}`}
                          value={val}
                          className="sr-only"
                          {...registerWalkIn("student_status")}
                        />
                        {val === "yes" ? "Yes" : "No"}
                      </label>
                    );
                  })}
                </div>
              </FormField>

              <FormField label="School Name" htmlFor="walkin-school-name" error={walkInErrors.school_name?.message}>
                <Input
                  id="walkin-school-name"
                  type="text"
                  placeholder="Optional"
                  error={!!walkInErrors.school_name}
                  {...registerWalkIn("school_name")}
                />
              </FormField>

              <FormField label="Were you invited by someone?" htmlFor="walkin-invitation-yes" required error={walkInErrors.invitation_by_someone?.message}>
                <div className="flex gap-3">
                  {(["yes", "no"] as const).map((val) => {
                    const isSelected = walkinInvitationBySomeone === val;
                    return (
                      <label
                        key={val}
                        className="flex-1 flex items-center justify-center gap-2 rounded-xl py-3 cursor-pointer font-sans text-sm font-medium transition-all duration-200"
                        style={{
                          border: isSelected ? "1px solid var(--color-ice)" : "1px solid rgba(103,163,177,0.4)",
                          background: isSelected ? "var(--color-ice)" : "rgba(255,255,255,0.05)",
                          color: isSelected ? "var(--color-primary)" : "rgba(255,255,255,0.8)",
                        }}
                      >
                        <input
                          type="radio"
                          id={`walkin-invitation-${val}`}
                          value={val}
                          className="sr-only"
                          {...registerWalkIn("invitation_by_someone")}
                        />
                        {val === "yes" ? "Yes" : "No"}
                      </label>
                    );
                  })}
                </div>
              </FormField>

              <FormField label="Invited By (Name)" htmlFor="walkin-invitation-by-who" error={walkInErrors.invitation_by_who?.message}>
                <Input
                  id="walkin-invitation-by-who"
                  type="text"
                  placeholder="Optional"
                  error={!!walkInErrors.invitation_by_who}
                  {...registerWalkIn("invitation_by_who")}
                />
              </FormField>

              <FormField
                label="Church / Home Assembly"
                htmlFor="walkin-church"
                required
                error={walkInErrors.church?.message}
              >
                <Input
                  id="walkin-church"
                  type="text"
                  placeholder="e.g. Grace Community Church"
                  error={!!walkInErrors.church}
                  {...registerWalkIn("church")}
                />
              </FormField>

              <FormField
                label="Have you attended IYC before?"
                htmlFor="walkin-attended-before-yes"
                required
                error={walkInErrors.attended_before?.message}
              >
                <div className="flex gap-3">
                  {(["yes", "no"] as const).map((val) => {
                    const isSelected = walkinAttendedBefore === val;
                    return (
                      <label
                        key={val}
                        className="flex-1 flex items-center justify-center gap-2 rounded-xl py-3 cursor-pointer font-sans text-sm font-medium transition-all duration-200"
                        style={{
                          border: isSelected ? "1px solid var(--color-ice)" : "1px solid rgba(103,163,177,0.4)",
                          background: isSelected ? "var(--color-ice)" : "rgba(255,255,255,0.05)",
                          color: isSelected ? "var(--color-primary)" : "rgba(255,255,255,0.8)",
                        }}
                      >
                        <input
                          type="radio"
                          id={`walkin-attended-before-${val}`}
                          value={val}
                          className="sr-only"
                          {...registerWalkIn("attended_before")}
                        />
                        {val === "yes" ? (
                          <span className="flex items-center gap-1.5"><CheckCircle size={16} /> Yes</span>
                        ) : (
                          <span className="flex items-center gap-1.5"><UserIcon size={16} /> No, first time</span>
                        )}
                      </label>
                    );
                  })}
                </div>
              </FormField>

              <button
                type="submit"
                disabled={isWalkInSubmitting || walkInMutation.isPending}
                style={{
                  width: "100%",
                  background: "var(--color-ice)",
                  color: DARK,
                  padding: "0.875rem 1.25rem",
                  borderRadius: "0.75rem",
                  fontWeight: 700,
                  fontSize: "0.95rem",
                  border: "none",
                  cursor: isWalkInSubmitting || walkInMutation.isPending ? "not-allowed" : "pointer",
                  opacity: isWalkInSubmitting || walkInMutation.isPending ? 0.6 : 1,
                  marginTop: "0.5rem",
                }}
              >
                {isWalkInSubmitting || walkInMutation.isPending ? "Processing…" : "Register & Check In"}
              </button>
            </form>
          </div>
        )}
      </main>
    </div>
  );
}
