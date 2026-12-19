/**
 * Admin Staff Users page — /admin/users
 *
 * Allows organizers to:
 *  - Create volunteer & organizer accounts
 *  - Change staff roles (volunteer <-> organizer)
 *  - Reset staff passwords
 *  - Activate / deactivate accounts
 *  - Delete accounts (if they have no check-in history)
 */

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Eye, EyeOff, KeyRound, Shield, Trash2, UserCheck, UserPlus, UserX } from "lucide-react";
import { useAdminAuth } from "../../lib/adminAuth";
import { HttpError } from "../../lib/api";
import {
  useAdminUsers,
  useCreateUser,
  useDeleteUser,
  useUpdateUser,
  type UserAdmin,
} from "../../lib/queries";
import { useToast } from "../../components";

const CARD_STYLE: React.CSSProperties = {
  background: "rgba(255,255,255,0.05)",
  border: "1px solid rgba(103,163,177,0.2)",
  borderRadius: "1.25rem",
};

const INPUT_STYLE: React.CSSProperties = {
  width: "100%",
  background: "#0d2129",
  border: "1px solid rgba(255,255,255,0.18)",
  borderRadius: "0.625rem",
  padding: "0.625rem 0.875rem",
  color: "white",
  fontFamily: "var(--font-sans)",
  fontSize: "0.875rem",
  outline: "none",
};

export function AdminUsersPage() {
  const { user: currentUser, csrfToken } = useAdminAuth();
  const { push: notify } = useToast();
  const queryClient = useQueryClient();
  const { data: users, isLoading, isError } = useAdminUsers(csrfToken);

  const createMutation = useCreateUser(csrfToken);
  const updateMutation = useUpdateUser(csrfToken);
  const deleteMutation = useDeleteUser(csrfToken);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [role, setRole] = useState<"volunteer" | "organizer">("volunteer");
  const [formError, setFormError] = useState("");

  // Inline password reset state
  const [resetUserId, setResetUserId] = useState<number | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);

  // Inline delete confirmation state
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  const organizersCount = users?.filter((u) => u.role === "organizer").length ?? 0;
  const volunteersCount = users?.filter((u) => u.role === "volunteer").length ?? 0;

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setFormError("");

    const trimmedName = name.trim();
    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedName || trimmedName.length < 2) {
      setFormError("Full name is required (minimum 2 characters).");
      return;
    }
    if (!trimmedEmail || !password) {
      setFormError("Email and password are required.");
      return;
    }
    if (password.length < 6) {
      setFormError("Password must be at least 6 characters.");
      return;
    }

    try {
      await createMutation.mutateAsync({ name: trimmedName, email: trimmedEmail, password, role });
      setName("");
      setEmail("");
      setPassword("");
      setShowPassword(false);
      await queryClient.invalidateQueries({ queryKey: ["admin-users"] });
      notify(
        `${role === "organizer" ? "Organizer" : "Volunteer"} account created for ${trimmedName}.`,
        "success"
      );
    } catch (err) {
      const msg = err instanceof HttpError ? err.body.detail : "Failed to create user.";
      setFormError(msg);
      notify(msg, "error");
    }
  }

  async function handleRoleChange(target: UserAdmin, nextRole: "organizer" | "volunteer") {
    if (target.role === nextRole) return;
    try {
      await updateMutation.mutateAsync({ id: target.id, payload: { role: nextRole } });
      await queryClient.invalidateQueries({ queryKey: ["admin-users"] });
      notify(`Updated ${target.email} to ${nextRole}.`, "success");
    } catch (err) {
      const msg = err instanceof HttpError ? err.body.detail : "Failed to update role.";
      notify(msg, "error");
    }
  }

  async function handleToggleActive(target: UserAdmin) {
    try {
      await updateMutation.mutateAsync({
        id: target.id,
        payload: { is_active: !target.is_active },
      });
      await queryClient.invalidateQueries({ queryKey: ["admin-users"] });
      notify(
        `${target.email} ${target.is_active ? "deactivated" : "activated"}.`,
        "success"
      );
    } catch (err) {
      const msg = err instanceof HttpError ? err.body.detail : "Failed to update status.";
      notify(msg, "error");
    }
  }

  async function handleResetPassword(e: React.FormEvent, target: UserAdmin) {
    e.preventDefault();
    if (newPassword.length < 6) {
      notify("New password must be at least 6 characters.", "error");
      return;
    }
    try {
      await updateMutation.mutateAsync({
        id: target.id,
        payload: { password: newPassword },
      });
      setResetUserId(null);
      setNewPassword("");
      setShowNewPassword(false);
      notify(`Password updated for ${target.email}.`, "success");
    } catch (err) {
      const msg = err instanceof HttpError ? err.body.detail : "Failed to reset password.";
      notify(msg, "error");
    }
  }

  async function handleDelete(target: UserAdmin) {
    try {
      await deleteMutation.mutateAsync(target.id);
      setConfirmDeleteId(null);
      await queryClient.invalidateQueries({ queryKey: ["admin-users"] });
      notify(`Deleted account ${target.email}.`, "success");
    } catch (err) {
      const msg = err instanceof HttpError ? err.body.detail : "Failed to delete user.";
      notify(msg, "error");
      setConfirmDeleteId(null);
    }
  }

  return (
    <div style={{ maxWidth: 1080 }}>
      {/* Header */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "flex-end",
          justifyContent: "space-between",
          gap: "1rem",
          marginBottom: "1.5rem",
        }}
      >
        <div>
          <h1
            style={{
              fontFamily: "var(--font-serif)",
              fontSize: "1.75rem",
              color: "var(--color-ice)",
              marginBottom: "0.25rem",
            }}
          >
            Staff Users
          </h1>
          <p
            style={{
              fontFamily: "var(--font-sans)",
              fontSize: "0.875rem",
              color: "rgba(255,255,255,0.5)",
            }}
          >
            Create and manage volunteer check-in accounts and organizer admin accounts.
          </p>
        </div>

        <div style={{ display: "flex", gap: "0.625rem", flexWrap: "wrap" }}>
          <span
            style={{
              padding: "0.35rem 0.75rem",
              borderRadius: 999,
              fontSize: "0.75rem",
              fontWeight: 600,
              background: "rgba(168,85,247,0.16)",
              color: "#d8b4fe",
              border: "1px solid rgba(168,85,247,0.3)",
            }}
          >
            {organizersCount} {organizersCount === 1 ? "Organizer" : "Organizers"}
          </span>
          <span
            style={{
              padding: "0.35rem 0.75rem",
              borderRadius: 999,
              fontSize: "0.75rem",
              fontWeight: 600,
              background: "rgba(59,130,246,0.16)",
              color: "#93c5fd",
              border: "1px solid rgba(59,130,246,0.3)",
            }}
          >
            {volunteersCount} {volunteersCount === 1 ? "Volunteer" : "Volunteers"}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Create Staff Account Card */}
        <div className="lg:col-span-1">
          <div style={{ ...CARD_STYLE, padding: "1.5rem" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "1rem" }}>
              <UserPlus size={18} style={{ color: "var(--color-ice)" }} />
              <h2
                style={{
                  fontFamily: "var(--font-sans)",
                  fontSize: "1.05rem",
                  fontWeight: 600,
                  color: "var(--color-ice)",
                }}
              >
                Create Staff Account
              </h2>
            </div>

            <form onSubmit={handleCreate} style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
              {formError && (
                <div
                  role="alert"
                  style={{
                    padding: "0.625rem 0.875rem",
                    borderRadius: "0.625rem",
                    fontSize: "0.8rem",
                    color: "#fecaca",
                    background: "rgba(239,68,68,0.18)",
                    border: "1px solid rgba(239,68,68,0.35)",
                  }}
                >
                  {formError}
                </div>
              )}

              <div>
                <label
                  htmlFor="staff-name"
                  style={{ display: "block", fontSize: "0.8rem", color: "rgba(255,255,255,0.7)", marginBottom: "0.35rem" }}
                >
                  Full Name *
                </label>
                <input
                  id="staff-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Ama Mensah"
                  minLength={2}
                  maxLength={150}
                  style={INPUT_STYLE}
                  required
                />
              </div>

              <div>
                <label
                  htmlFor="staff-email"
                  style={{ display: "block", fontSize: "0.8rem", color: "rgba(255,255,255,0.7)", marginBottom: "0.35rem" }}
                >
                  Email Address
                </label>
                <input
                  id="staff-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="staff@iyc2026.org"
                  style={INPUT_STYLE}
                  required
                />
              </div>

              <div>
                <label
                  htmlFor="staff-password"
                  style={{ display: "block", fontSize: "0.8rem", color: "rgba(255,255,255,0.7)", marginBottom: "0.35rem" }}
                >
                  Password
                </label>
                <div style={{ position: "relative" }}>
                  <input
                    id="staff-password"
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    minLength={6}
                    style={{ ...INPUT_STYLE, paddingRight: "2.5rem" }}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    style={{
                      position: "absolute",
                      right: "0.625rem",
                      top: "50%",
                      transform: "translateY(-50%)",
                      background: "transparent",
                      border: "none",
                      color: "rgba(255,255,255,0.5)",
                      cursor: "pointer",
                      padding: "0.25rem",
                    }}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="staff-role"
                  style={{ display: "block", fontSize: "0.8rem", color: "rgba(255,255,255,0.7)", marginBottom: "0.35rem" }}
                >
                  Account Role
                </label>
                <select
                  id="staff-role"
                  value={role}
                  onChange={(e) => setRole(e.target.value as "volunteer" | "organizer")}
                  style={INPUT_STYLE}
                >
                  <option value="volunteer">Volunteer (Check-in access only)</option>
                  <option value="organizer">Organizer (Full admin access)</option>
                </select>
                <p style={{ fontSize: "0.72rem", color: "rgba(255,255,255,0.45)", marginTop: "0.35rem" }}>
                  {role === "organizer"
                    ? "Organizers can manage registrations, settings, content, and staff accounts."
                    : "Volunteers can sign in to scan tickets and check in attendees."}
                </p>
              </div>

              <button
                type="submit"
                disabled={createMutation.isPending}
                style={{
                  width: "100%",
                  background: "var(--color-ice)",
                  color: "#0a1a20",
                  padding: "0.65rem 1rem",
                  borderRadius: "0.625rem",
                  fontWeight: 600,
                  fontSize: "0.875rem",
                  border: "none",
                  cursor: createMutation.isPending ? "not-allowed" : "pointer",
                  opacity: createMutation.isPending ? 0.6 : 1,
                }}
              >
                {createMutation.isPending
                  ? "Creating..."
                  : `Create ${role === "organizer" ? "Organizer" : "Volunteer"}`}
              </button>
            </form>
          </div>
        </div>

        {/* Staff Users List */}
        <div className="lg:col-span-2">
          <div style={{ ...CARD_STYLE, overflow: "hidden" }}>
            {isLoading ? (
              <div style={{ padding: "2rem", textAlign: "center", color: "rgba(255,255,255,0.5)" }}>
                Loading staff accounts...
              </div>
            ) : isError ? (
              <div style={{ padding: "2rem", textAlign: "center", color: "#fca5a5" }}>
                Failed to load staff accounts.
              </div>
            ) : !users || users.length === 0 ? (
              <div style={{ padding: "2rem", textAlign: "center", color: "rgba(255,255,255,0.5)" }}>
                No staff accounts found.
              </div>
            ) : (
              <div style={{ overflowX: "auto" }}>
                <table className="w-full text-left" style={{ borderCollapse: "collapse", minWidth: 580 }}>
                  <thead style={{ background: "rgba(255,255,255,0.06)" }}>
                    <tr>
                      <th style={{ padding: "0.875rem 1rem", fontSize: "0.75rem", textTransform: "uppercase", letterSpacing: "0.05em", color: "rgba(255,255,255,0.6)" }}>
                        Account
                      </th>
                      <th style={{ padding: "0.875rem 1rem", fontSize: "0.75rem", textTransform: "uppercase", letterSpacing: "0.05em", color: "rgba(255,255,255,0.6)" }}>
                        Role
                      </th>
                      <th style={{ padding: "0.875rem 1rem", fontSize: "0.75rem", textTransform: "uppercase", letterSpacing: "0.05em", color: "rgba(255,255,255,0.6)" }}>
                        Status
                      </th>
                      <th style={{ padding: "0.875rem 1rem", fontSize: "0.75rem", textTransform: "uppercase", letterSpacing: "0.05em", color: "rgba(255,255,255,0.6)" }}>
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {users.map((u) => {
                      const isSelf = u.id === currentUser.id;
                      const isResetting = resetUserId === u.id;
                      const isConfirmingDelete = confirmDeleteId === u.id;

                      return (
                        <tr
                          key={u.id}
                          style={{ borderTop: "1px solid rgba(255,255,255,0.08)" }}
                        >
                          <td style={{ padding: "0.875rem 1rem", fontSize: "0.875rem" }}>
                            <div style={{ fontWeight: 600, color: "white", display: "flex", alignItems: "center", gap: "0.4rem", flexWrap: "wrap" }}>
                              <span>{u.name || u.email}</span>
                              {isSelf && (
                                <span
                                  style={{
                                    fontSize: "0.65rem",
                                    padding: "0.1rem 0.45rem",
                                    borderRadius: 999,
                                    background: "rgba(216,245,249,0.16)",
                                    color: "var(--color-ice)",
                                  }}
                                >
                                  You
                                </span>
                              )}
                            </div>
                            {u.name && (
                              <div style={{ fontSize: "0.75rem", color: "rgba(255,255,255,0.6)", marginTop: "0.1rem" }}>
                                {u.email}
                              </div>
                            )}
                            <div style={{ fontSize: "0.72rem", color: "rgba(255,255,255,0.4)", marginTop: "0.15rem" }}>
                              Added {new Date(u.created_at).toLocaleDateString()}
                            </div>
                          </td>

                          <td style={{ padding: "0.875rem 1rem" }}>
                            <select
                              aria-label={`Role for ${u.email}`}
                              value={u.role}
                              disabled={isSelf || updateMutation.isPending}
                              onChange={(e) =>
                                void handleRoleChange(u, e.target.value as "organizer" | "volunteer")
                              }
                              style={{
                                background: u.role === "organizer" ? "rgba(168,85,247,0.16)" : "rgba(59,130,246,0.16)",
                                color: u.role === "organizer" ? "#e9d5ff" : "#bfdbfe",
                                border: "1px solid rgba(255,255,255,0.15)",
                                borderRadius: "0.5rem",
                                padding: "0.3rem 0.5rem",
                                fontSize: "0.75rem",
                                fontWeight: 600,
                                cursor: isSelf ? "not-allowed" : "pointer",
                                opacity: isSelf ? 0.75 : 1,
                              }}
                            >
                              <option value="volunteer" style={{ background: "#0d2129", color: "white" }}>
                                Volunteer
                              </option>
                              <option value="organizer" style={{ background: "#0d2129", color: "white" }}>
                                Organizer
                              </option>
                            </select>
                          </td>

                          <td style={{ padding: "0.875rem 1rem" }}>
                            <span
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: "0.3rem",
                                padding: "0.25rem 0.6rem",
                                borderRadius: 999,
                                fontSize: "0.72rem",
                                fontWeight: 600,
                                background: u.is_active ? "rgba(34,197,94,0.16)" : "rgba(239,68,68,0.16)",
                                color: u.is_active ? "#86efac" : "#fca5a5",
                              }}
                            >
                              {u.is_active ? <UserCheck size={12} /> : <UserX size={12} />}
                              {u.is_active ? "Active" : "Deactivated"}
                            </span>
                          </td>

                          <td style={{ padding: "0.875rem 1rem" }}>
                            <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
                              <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem" }}>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setResetUserId(isResetting ? null : u.id);
                                    setNewPassword("");
                                    setShowNewPassword(false);
                                  }}
                                  title="Reset password"
                                  style={{
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: "0.3rem",
                                    padding: "0.35rem 0.6rem",
                                    borderRadius: "0.45rem",
                                    fontSize: "0.75rem",
                                    background: "rgba(255,255,255,0.08)",
                                    color: "rgba(255,255,255,0.85)",
                                    border: "1px solid rgba(255,255,255,0.12)",
                                    cursor: "pointer",
                                  }}
                                >
                                  <KeyRound size={13} /> Password
                                </button>

                                {!isSelf && (
                                  <>
                                    <button
                                      type="button"
                                      disabled={updateMutation.isPending}
                                      onClick={() => void handleToggleActive(u)}
                                      style={{
                                        display: "inline-flex",
                                        alignItems: "center",
                                        gap: "0.3rem",
                                        padding: "0.35rem 0.6rem",
                                        borderRadius: "0.45rem",
                                        fontSize: "0.75rem",
                                        background: "rgba(255,255,255,0.08)",
                                        color: "rgba(255,255,255,0.85)",
                                        border: "1px solid rgba(255,255,255,0.12)",
                                        cursor: "pointer",
                                      }}
                                    >
                                      <Shield size={13} />
                                      {u.is_active ? "Deactivate" : "Activate"}
                                    </button>

                                    {isConfirmingDelete ? (
                                      <div style={{ display: "inline-flex", gap: "0.3rem" }}>
                                        <button
                                          type="button"
                                          disabled={deleteMutation.isPending}
                                          onClick={() => void handleDelete(u)}
                                          style={{
                                            padding: "0.35rem 0.6rem",
                                            borderRadius: "0.45rem",
                                            fontSize: "0.75rem",
                                            fontWeight: 600,
                                            background: "rgba(239,68,68,0.3)",
                                            color: "#fecaca",
                                            border: "1px solid rgba(239,68,68,0.5)",
                                            cursor: "pointer",
                                          }}
                                        >
                                          Confirm
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setConfirmDeleteId(null)}
                                          style={{
                                            padding: "0.35rem 0.6rem",
                                            borderRadius: "0.45rem",
                                            fontSize: "0.75rem",
                                            background: "rgba(255,255,255,0.08)",
                                            color: "rgba(255,255,255,0.7)",
                                            border: "1px solid rgba(255,255,255,0.12)",
                                            cursor: "pointer",
                                          }}
                                        >
                                          Cancel
                                        </button>
                                      </div>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteId(u.id)}
                                        style={{
                                          display: "inline-flex",
                                          alignItems: "center",
                                          gap: "0.3rem",
                                          padding: "0.35rem 0.6rem",
                                          borderRadius: "0.45rem",
                                          fontSize: "0.75rem",
                                          background: "rgba(239,68,68,0.14)",
                                          color: "#fca5a5",
                                          border: "1px solid rgba(239,68,68,0.25)",
                                          cursor: "pointer",
                                        }}
                                      >
                                        <Trash2 size={13} /> Delete
                                      </button>
                                    )}
                                  </>
                                )}
                              </div>

                              {isResetting && (
                                <form
                                  onSubmit={(e) => void handleResetPassword(e, u)}
                                  style={{ display: "flex", gap: "0.4rem", alignItems: "center", marginTop: "0.25rem" }}
                                >
                                  <div style={{ position: "relative", flex: 1 }}>
                                    <input
                                      type={showNewPassword ? "text" : "password"}
                                      value={newPassword}
                                      onChange={(e) => setNewPassword(e.target.value)}
                                      placeholder="New password (min 6)"
                                      minLength={6}
                                      required
                                      style={{
                                        ...INPUT_STYLE,
                                        padding: "0.35rem 2rem 0.35rem 0.6rem",
                                        fontSize: "0.75rem",
                                      }}
                                    />
                                    <button
                                      type="button"
                                      onClick={() => setShowNewPassword((v) => !v)}
                                      aria-label={showNewPassword ? "Hide password" : "Show password"}
                                      style={{
                                        position: "absolute",
                                        right: "0.4rem",
                                        top: "50%",
                                        transform: "translateY(-50%)",
                                        background: "transparent",
                                        border: "none",
                                        color: "rgba(255,255,255,0.5)",
                                        cursor: "pointer",
                                        padding: 0,
                                      }}
                                    >
                                      {showNewPassword ? <EyeOff size={13} /> : <Eye size={13} />}
                                    </button>
                                  </div>
                                  <button
                                    type="submit"
                                    disabled={updateMutation.isPending}
                                    style={{
                                      padding: "0.35rem 0.65rem",
                                      borderRadius: "0.45rem",
                                      fontSize: "0.75rem",
                                      fontWeight: 600,
                                      background: "var(--color-ice)",
                                      color: "#0a1a20",
                                      border: "none",
                                      cursor: "pointer",
                                    }}
                                  >
                                    Save
                                  </button>
                                </form>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
