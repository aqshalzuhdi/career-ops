"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertCircle } from "lucide-react";
import { CoMark } from "@/components/co-mark";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/cn";

export default function LoginPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = searchParams.get("next") || "/";

  const [mode, setMode] = useState<"login" | "register">("login");
  const [allowRegistration, setAllowRegistration] = useState(false);
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetch("/api/auth/me")
      .then(async (r) => {
        const data = await r.json().catch(() => ({}));
        setAllowRegistration(Boolean(data.allowRegistration));
        if (r.ok && data.user) {
          router.replace(nextPath);
        }
      })
      .catch(() => {});
  }, [nextPath, router]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const endpoint = mode === "login" ? "/api/auth/login" : "/api/auth/register";
      const payload =
        mode === "login"
          ? { username, password }
          : { username, displayName: displayName || username, password };
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Autentikasi gagal.");
        setLoading(false);
        return;
      }
      router.replace(nextPath);
      router.refresh();
    } catch {
      setError("Gagal terhubung ke server.");
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-12">
      <Card className="w-full max-w-md p-6 sm:p-8">
        <CardHeader className="flex flex-row items-center gap-3">
          <CoMark size={40} />
          <div className="flex flex-col gap-1">
            <CardTitle className="text-lg leading-tight">
              Career
              <br />
              Asal.My.ID
            </CardTitle>
            <CardDescription>Automated Career Pipeline &amp; Smart Job Discovery</CardDescription>
          </div>
        </CardHeader>

        <CardContent className="flex flex-col gap-5 pt-6">
          {allowRegistration && (
            <div className="grid grid-cols-2 gap-1.5 rounded-md border border-border bg-background p-1">
              <button
                type="button"
                onClick={() => {
                  setMode("login");
                  setError(null);
                }}
                className={cn(
                  "rounded-sm py-1.5 text-sm font-medium transition-colors",
                  mode === "login"
                    ? "border border-border bg-card text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                Masuk
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("register");
                  setError(null);
                }}
                className={cn(
                  "rounded-sm py-1.5 text-sm font-medium transition-colors",
                  mode === "register"
                    ? "border border-border bg-card text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                Daftar
              </button>
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <FieldGroup>
              <Field data-invalid={error ? true : undefined}>
                <FieldLabel htmlFor="login-username">Username</FieldLabel>
                <Input
                  id="login-username"
                  type="text"
                  required
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="contoh: aqshal"
                  aria-invalid={error ? true : undefined}
                />
              </Field>

              {mode === "register" && (
                <Field>
                  <FieldLabel htmlFor="login-display-name">Nama Tampilan</FieldLabel>
                  <Input
                    id="login-display-name"
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Nama lengkap"
                  />
                </Field>
              )}

              <Field data-invalid={error ? true : undefined}>
                <FieldLabel htmlFor="login-password">Password</FieldLabel>
                <Input
                  id="login-password"
                  type="password"
                  required
                  autoComplete={mode === "login" ? "current-password" : "new-password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Masukkan password"
                  aria-invalid={error ? true : undefined}
                />
              </Field>
            </FieldGroup>

            {error && (
              <Alert variant="destructive">
                <AlertCircle />
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}

            <Button type="submit" disabled={loading} className="w-full">
              {loading && <Spinner data-icon="inline-start" />}
              {loading ? "Memproses..." : mode === "login" ? "Masuk ke Workspace" : "Buat Akun"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
