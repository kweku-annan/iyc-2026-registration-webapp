import { useEffect } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useAdminAuth } from "../lib/adminAuth";

export function CheckinRedirectPage() {
  const { code } = useParams();
  const navigate = useNavigate();
  const { user } = useAdminAuth();

  useEffect(() => {
    if (!user) return;
    const normalized = (code ?? "").replace(/-/g, "").trim().toUpperCase();
    navigate(normalized ? `/check-in?code=${encodeURIComponent(normalized)}` : "/check-in", {
      replace: true,
    });
  }, [user, navigate, code]);

  return (
    <div
      style={{
        minHeight: "100dvh",
        background: "#0a1a20",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        color: "rgba(255,255,255,0.6)",
      }}
    >
      Redirecting to check-in…
    </div>
  );
}
