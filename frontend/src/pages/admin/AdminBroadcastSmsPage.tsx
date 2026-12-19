/**
 * Admin Broadcast SMS page — /admin/broadcast-sms
 *
 * Allows organizers to compose and send personalized broadcast SMS messages
 * to registrants (all, checked-in only, or not-yet-checked-in).
 * Every message automatically includes the registrant's first name.
 */

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, MessageSquareText, Send, Sparkles, Users } from "lucide-react";
import { useAdminAuth } from "../../lib/adminAuth";
import { HttpError } from "../../lib/api";
import {
  useBroadcastSmsSummary,
  useSendBroadcastSms,
  type BroadcastAudience,
  type BroadcastSmsResponse,
} from "../../lib/queries";
import { useToast } from "../../components";

const CARD_STYLE: React.CSSProperties = {
  background: "rgba(255,255,255,0.05)",
  border: "1px solid rgba(103,163,177,0.2)",
  borderRadius: "1.25rem",
};

function formatPreview(template: string, sampleName = "Kofi"): string {
  const trimmed = template.trim();
  if (!trimmed) return `Hi ${sampleName},\n(Your message will appear here…)`;
  if (trimmed.includes("{first_name}")) {
    return trimmed.replaceAll("{first_name}", sampleName);
  }
  return `Hi ${sampleName},\n${trimmed}`;
}

export function AdminBroadcastSmsPage() {
  const { csrfToken } = useAdminAuth();
  const { push: notify } = useToast();
  const queryClient = useQueryClient();

  const { data: summary, isLoading } = useBroadcastSmsSummary(csrfToken);
  const sendMutation = useSendBroadcastSms(csrfToken);

  const [audience, setAudience] = useState<BroadcastAudience>("all");
  const [message, setMessage] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [lastResult, setLastResult] = useState<BroadcastSmsResponse | null>(null);

  const recipientCount =
    audience === "all"
      ? summary?.total_all ?? 0
      : audience === "checked_in"
      ? summary?.total_checked_in ?? 0
      : summary?.total_not_checked_in ?? 0;

  const previewText = formatPreview(message);
  const charCount = previewText.length;

  function insertPlaceholder() {
    setMessage((prev) => {
      if (prev.includes("{first_name}")) return prev;
      return prev ? `${prev} {first_name}` : "Hi {first_name}, ";
    });
  }

  async function handleConfirmSend() {
    if (!message.trim()) return;
    try {
      const res = await sendMutation.mutateAsync({
        message: message.trim(),
        audience,
      });
      setLastResult(res);
      setConfirmOpen(false);
      setMessage("");
      await queryClient.invalidateQueries({ queryKey: ["admin-broadcast-sms-summary"] });
      notify(res.detail, res.failed > 0 ? "info" : "success");
    } catch (err) {
      const msg = err instanceof HttpError ? err.body.detail : "Failed to send broadcast SMS.";
      notify(msg, "error");
      setConfirmOpen(false);
    }
  }

  const audienceOptions: { value: BroadcastAudience; label: string; count: number; desc: string }[] = [
    {
      value: "all",
      label: "All Registrants",
      count: summary?.total_all ?? 0,
      desc: "Every active registrant with a valid phone number",
    },
    {
      value: "checked_in",
      label: "Checked-in Only",
      count: summary?.total_checked_in ?? 0,
      desc: "Attendees who have already checked in at the venue",
    },
    {
      value: "not_checked_in",
      label: "Not Checked-in Yet",
      count: summary?.total_not_checked_in ?? 0,
      desc: "Registered attendees who haven't checked in yet",
    },
  ];

  return (
    <div style={{ maxWidth: 960 }}>
      <div style={{ marginBottom: "1.5rem" }}>
        <h1
          style={{
            fontFamily: "var(--font-serif)",
            fontSize: "1.75rem",
            color: "var(--color-ice)",
            marginBottom: "0.25rem",
          }}
        >
          Broadcast SMS
        </h1>
        <p style={{ fontSize: "0.875rem", color: "rgba(255,255,255,0.5)" }}>
          Send an SMS announcement to registrants. Every message is personalized with the registrant&apos;s first name.
        </p>
      </div>

      {lastResult && (
        <div
          style={{
            marginBottom: "1.25rem",
            padding: "1rem 1.25rem",
            borderRadius: "1rem",
            background: "rgba(34,197,94,0.12)",
            border: "1px solid rgba(34,197,94,0.35)",
            color: "#86efac",
            display: "flex",
            alignItems: "center",
            gap: "0.75rem",
            fontSize: "0.9rem",
          }}
        >
          <CheckCircle2 size={20} style={{ flexShrink: 0 }} />
          <div>
            <strong>{lastResult.detail}</strong> (Total recipients: {lastResult.total_recipients})
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Composer */}
        <div className="lg:col-span-2">
          <div style={{ ...CARD_STYLE }} className="p-4 sm:p-6 flex flex-col gap-5">
            {/* Audience selector */}
            <div>
              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "0.4rem",
                  fontSize: "0.82rem",
                  fontWeight: 600,
                  color: "var(--color-ice)",
                  marginBottom: "0.625rem",
                }}
              >
                <Users size={15} /> Target Audience
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {audienceOptions.map((opt) => {
                  const selected = audience === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        setAudience(opt.value);
                        setConfirmOpen(false);
                      }}
                      style={{
                        textAlign: "left",
                        padding: "0.75rem",
                        borderRadius: "0.75rem",
                        border: selected
                          ? "1px solid var(--color-ice)"
                          : "1px solid rgba(255,255,255,0.14)",
                        background: selected ? "rgba(216,245,249,0.12)" : "rgba(255,255,255,0.03)",
                        color: "white",
                        cursor: "pointer",
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
                        <span style={{ fontWeight: 600, fontSize: "0.85rem", color: selected ? "var(--color-ice)" : "white" }}>
                          {opt.label}
                        </span>
                        <span
                          style={{
                            fontSize: "0.72rem",
                            fontWeight: 700,
                            padding: "0.1rem 0.45rem",
                            borderRadius: 999,
                            background: "rgba(255,255,255,0.1)",
                            color: "var(--color-ice)",
                          }}
                        >
                          {isLoading ? "…" : opt.count}
                        </span>
                      </div>
                      <p style={{ fontSize: "0.72rem", color: "rgba(255,255,255,0.45)", marginTop: "0.3rem" }}>
                        {opt.desc}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Message Input */}
            <div>
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "0.5rem",
                  marginBottom: "0.5rem",
                }}
              >
                <label
                  htmlFor="broadcast-message"
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "0.4rem",
                    fontSize: "0.82rem",
                    fontWeight: 600,
                    color: "var(--color-ice)",
                  }}
                >
                  <MessageSquareText size={15} /> Message
                </label>

                <button
                  type="button"
                  onClick={insertPlaceholder}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "0.35rem",
                    padding: "0.3rem 0.65rem",
                    borderRadius: "0.5rem",
                    fontSize: "0.75rem",
                    background: "rgba(216,245,249,0.12)",
                    border: "1px solid rgba(216,245,249,0.28)",
                    color: "var(--color-ice)",
                    cursor: "pointer",
                  }}
                >
                  <Sparkles size={13} /> Insert {"{first_name}"}
                </button>
              </div>

              <textarea
                id="broadcast-message"
                rows={5}
                maxLength={480}
                value={message}
                onChange={(e) => {
                  setMessage(e.target.value);
                  setConfirmOpen(false);
                }}
                placeholder="e.g. Evening session starts at 6:00 PM in the main auditorium. Please be seated on time."
                style={{
                  width: "100%",
                  background: "#0d2129",
                  border: "1px solid rgba(255,255,255,0.18)",
                  borderRadius: "0.75rem",
                  padding: "0.75rem 0.875rem",
                  color: "white",
                  fontFamily: "var(--font-sans)",
                  fontSize: "0.9rem",
                  outline: "none",
                  resize: "vertical",
                }}
              />

              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  justifyContent: "space-between",
                  gap: "0.5rem",
                  marginTop: "0.4rem",
                  fontSize: "0.72rem",
                  color: "rgba(255,255,255,0.45)",
                }}
              >
                <span>
                  Use <code style={{ color: "var(--color-ice)" }}>{"{first_name}"}</code> anywhere, or leave it out to prepend{" "}
                  <code style={{ color: "var(--color-ice)" }}>Hi {"{first_name}"},</code> automatically.
                </span>
                <span>{message.length}/480 chars (preview: {charCount})</span>
              </div>
            </div>

            {/* Action / Confirmation */}
            {confirmOpen ? (
              <div
                style={{
                  padding: "1rem",
                  borderRadius: "0.875rem",
                  background: "rgba(216,245,249,0.08)",
                  border: "1px solid rgba(216,245,249,0.3)",
                  display: "flex",
                  flexDirection: "column",
                  gap: "0.75rem",
                }}
              >
                <p style={{ fontSize: "0.875rem", color: "white" }}>
                  Send this personalized SMS to <strong>{recipientCount}</strong>{" "}
                  {recipientCount === 1 ? "registrant" : "registrants"}?
                </p>
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <button
                    type="button"
                    disabled={sendMutation.isPending}
                    onClick={() => void handleConfirmSend()}
                    style={{
                      background: "var(--color-ice)",
                      color: "#0a1a20",
                      border: "none",
                      cursor: sendMutation.isPending ? "not-allowed" : "pointer",
                      opacity: sendMutation.isPending ? 0.6 : 1,
                    }}
                    className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg font-bold text-sm min-h-[42px]"
                  >
                    <Send size={15} />
                    {sendMutation.isPending ? "Sending…" : "Confirm & Send Broadcast"}
                  </button>
                  <button
                    type="button"
                    disabled={sendMutation.isPending}
                    onClick={() => setConfirmOpen(false)}
                    style={{
                      background: "transparent",
                      color: "rgba(255,255,255,0.75)",
                      border: "1px solid rgba(255,255,255,0.2)",
                      cursor: "pointer",
                    }}
                    className="px-4 py-2.5 rounded-lg text-sm min-h-[42px]"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                disabled={!message.trim() || recipientCount === 0 || sendMutation.isPending}
                onClick={() => setConfirmOpen(true)}
                style={{
                  background: "var(--color-ice)",
                  color: "#0a1a20",
                  border: "none",
                  cursor: !message.trim() || recipientCount === 0 ? "not-allowed" : "pointer",
                  opacity: !message.trim() || recipientCount === 0 ? 0.5 : 1,
                }}
                className="w-full sm:w-auto self-start inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl font-bold text-sm min-h-[44px]"
              >
                <Send size={16} /> Send to {recipientCount} {recipientCount === 1 ? "Registrant" : "Registrants"}
              </button>
            )}
          </div>
        </div>

        {/* Live Preview & Recent History */}
        <div className="lg:col-span-1 flex flex-col gap-5">
          <div style={{ ...CARD_STYLE }} className="p-4 sm:p-5">
            <h2 style={{ fontSize: "0.95rem", fontWeight: 600, color: "var(--color-ice)", marginBottom: "0.75rem" }}>
              Sample SMS Preview
            </h2>
            <div
              style={{
                background: "#0d2129",
                border: "1px solid rgba(255,255,255,0.12)",
                borderRadius: "0.875rem",
                padding: "0.875rem",
                fontSize: "0.85rem",
                color: "rgba(255,255,255,0.9)",
                whiteSpace: "pre-wrap",
                lineHeight: 1.5,
                wordBreak: "break-word",
              }}
            >
              {previewText}
            </div>
            <p style={{ fontSize: "0.72rem", color: "rgba(255,255,255,0.4)", marginTop: "0.5rem" }}>
              Example shown for a registrant named <strong>Kofi</strong>.
            </p>
          </div>

          <div style={{ ...CARD_STYLE }} className="p-4 sm:p-5">
            <h2 style={{ fontSize: "0.95rem", fontWeight: 600, color: "var(--color-ice)", marginBottom: "0.75rem" }}>
              Recent Broadcast Logs
            </h2>
            {!summary?.recent_logs.length ? (
              <p style={{ fontSize: "0.8rem", color: "rgba(255,255,255,0.45)" }}>
                No broadcast SMS sent yet.
              </p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem", maxHeight: 280, overflowY: "auto" }}>
                {summary.recent_logs.map((log) => (
                  <div
                    key={log.id}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "0.5rem",
                      padding: "0.5rem 0.65rem",
                      borderRadius: "0.625rem",
                      background: "rgba(255,255,255,0.03)",
                      border: "1px solid rgba(255,255,255,0.07)",
                      fontSize: "0.75rem",
                    }}
                  >
                    <div>
                      <div style={{ color: "white", fontWeight: 500 }}>{log.to_phone}</div>
                      <div style={{ color: "rgba(255,255,255,0.4)", fontSize: "0.68rem" }}>
                        {new Date(log.created_at).toLocaleString()}
                      </div>
                    </div>
                    <span
                      style={{
                        padding: "0.15rem 0.5rem",
                        borderRadius: 999,
                        fontSize: "0.68rem",
                        fontWeight: 600,
                        background: log.status === "sent" ? "rgba(34,197,94,0.16)" : "rgba(239,68,68,0.16)",
                        color: log.status === "sent" ? "#86efac" : "#fca5a5",
                      }}
                    >
                      {log.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
