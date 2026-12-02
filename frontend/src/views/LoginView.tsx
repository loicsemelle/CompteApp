import * as React from "react";
import { Lock, ShieldCheck, Wallet } from "lucide-react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/Button";
import { Card, CardContent } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";

export function LoginView({
  totpEnabled,
  onSuccess,
}: {
  totpEnabled: boolean;
  onSuccess: () => void;
}) {
  const [password, setPassword] = React.useState("");
  const [totpCode, setTotpCode] = React.useState("");

  const loginMutation = useMutation({
    mutationFn: () => api.login(password, totpCode),
    onSuccess: () => {
      toast.success("Connexion réussie");
      onSuccess();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <Card className="w-full max-w-sm shadow-lg">
        <CardContent className="space-y-6 p-6">
          <div className="flex flex-col items-center text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm">
              <Wallet className="h-5 w-5" />
            </div>
            <h1 className="mt-3 text-lg font-semibold text-slate-900">CompteApp</h1>
            <p className="mt-1 text-xs text-slate-500">
              Accès protégé à vos finances personnelles
            </p>
          </div>

          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              loginMutation.mutate();
            }}
          >
            <div>
              <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-slate-700">
                <Lock className="h-3.5 w-3.5 text-slate-400" />
                <span>Mot de passe</span>
              </label>
              <Input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoFocus
                required
              />
            </div>

            {totpEnabled && (
              <div>
                <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-slate-700">
                  <ShieldCheck className="h-3.5 w-3.5 text-slate-400" />
                  <span>Code 2FA (6 chiffres)</span>
                </label>
                <Input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  placeholder="123456"
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                  className="font-mono tracking-widest"
                  required
                />
              </div>
            )}

            <Button type="submit" className="w-full" disabled={loginMutation.isPending}>
              {loginMutation.isPending ? "Connexion…" : "Se connecter"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
