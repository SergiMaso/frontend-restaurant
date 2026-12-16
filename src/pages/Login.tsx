import { useEffect, useRef, useState } from "react";
import { useNavigate, useLocation, useSearchParams, Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import AuthBrandLogo from "@/components/AuthBrandLogo";
import { Loader2 } from "lucide-react";

const DEMO_EMAIL = import.meta.env.VITE_DEMO_EMAIL || "test@ndxai.eu";
const DEMO_PASSWORD = import.meta.env.VITE_DEMO_PASSWORD || "test123456";

interface LoginProps {
  autoDemo?: boolean;
}

const Login = ({ autoDemo = false }: LoginProps) => {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const { login, user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { t } = useTranslation("auth");
  const demoTriggeredRef = useRef(false);

  const isDemoMode = autoDemo || searchParams.get("demo") === "1" || searchParams.get("demo") === "true";

  // Redirigir a la página original después del login
  const from = (location.state as any)?.from?.pathname || "/";

  useEffect(() => {
    if (!isDemoMode || authLoading || demoTriggeredRef.current) return;

    if (user) {
      navigate("/", { replace: true });
      return;
    }

    demoTriggeredRef.current = true;
    setLoading(true);

    login(DEMO_EMAIL, DEMO_PASSWORD)
      .then(() => {
        navigate("/", { replace: true });
      })
      .catch(() => {
        setLoading(false);
      });
  }, [isDemoMode, authLoading, user, login, navigate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    try {
      await login(email, password);
      navigate(from, { replace: true });
    } catch (error) {
      // Error gestionado por AuthContext (toast)
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-background via-muted/30 to-background flex items-center justify-center p-4">
      <Card className="w-full max-w-md">
        <CardHeader className="space-y-1">
          <AuthBrandLogo />
          <CardTitle className="text-2xl text-center">{t("login.title")}</CardTitle>
          <CardDescription className="text-center">
            {t("login.subtitle")}
          </CardDescription>
        </CardHeader>
        <form onSubmit={handleSubmit}>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="email">{t("login.email")}</Label>
              <Input
                id="email"
                type="email"
                placeholder={t("login.emailPlaceholder")}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                disabled={loading}
              />
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="password">{t("login.password")}</Label>
                <Link
                  to="/forgot-password"
                  className="text-sm text-muted-foreground hover:text-primary transition-colors"
                >
                  {t("login.forgotPassword")}
                </Link>
              </div>
              <Input
                id="password"
                type="password"
                placeholder={t("login.passwordPlaceholder")}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                disabled={loading}
              />
            </div>
          </CardContent>
          <CardFooter className="flex flex-col space-y-4">
            <Button
              type="submit"
              className="w-full"
              disabled={loading}
            >
              {loading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  {t("login.loading")}
                </>
              ) : (
                t("login.submit")
              )}
            </Button>
            <div className="text-sm text-center text-muted-foreground">
              {t("login.registerPrompt")}{" "}
              <Link to="/register" className="text-primary hover:underline">
                {t("login.registerLink")}
              </Link>
            </div>
          </CardFooter>
        </form>
      </Card>
    </div>
  );
};

export default Login;
