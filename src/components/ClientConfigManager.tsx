import VoiceCallCosts from './VoiceCallCosts';
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { getClientConfigs, updateClientConfig, createStripeConnectAccount, getStripeConnectStatus, exportFutureAppointments } from "@/services/api";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

/**
 * How much the WhatsApp bot thinks before answering.
 *
 * low/medium/high send the call through OpenAI's Responses API with reasoning on;
 * none (or empty, which is what restaurants created before this setting have)
 * keeps the old Chat Completions call with no reasoning. Chat Completions refuses
 * reasoning together with the booking tools, which is why it is not simply a
 * parameter on the old call.
 *
 * Must match AI_REASONING_EFFORTS in the backend's app.py and the column's CHECK
 * constraint: anything else is refused with a 400. test_frontend_contracts.py
 * keeps the three in step.
 */
const REASONING_EFFORT_OPTIONS = [
  { value: 'none', label: 'none — no reasoning' },
  { value: 'low', label: 'low' },
  { value: 'medium', label: 'medium (recommended)' },
  { value: 'high', label: 'high' },
];

/**
 * GPT-Live's backend (luna): the same four efforts. Unset, the backend reasons at its
 * own default, which it reports as medium.
 */
const GPT_LIVE_REASONING_OPTIONS = [
  { value: 'none', label: 'none — no reasoning' },
  { value: 'low', label: 'low' },
  { value: 'medium', label: 'medium' },
  { value: 'high', label: 'high' },
];

/**
 * Gemini Live's thinkingLevel. No 'none' and no 'minimal': the extended-thinking model
 * refuses minimal, and gemini-3.8-live takes no level at all (the backend leaves it
 * out for that model whatever is chosen here).
 */
const GOOGLE_THINKING_LEVEL_OPTIONS = [
  { value: 'low', label: 'low' },
  { value: 'medium', label: 'medium' },
  { value: 'high', label: 'high' },
];

/**
 * Every reasoning setting, picked from a list: the API refuses anything else with a
 * 400. test_frontend_contracts.py checks each list against app.REASONING_LEVELS.
 */
const REASONING_PICKERS: Record<string, { options: { value: string; label: string }[]; placeholder: string }> = {
  ai_reasoning_effort: { options: REASONING_EFFORT_OPTIONS, placeholder: 'none — no reasoning' },
  gpt_live_reasoning_effort: { options: GPT_LIVE_REASONING_OPTIONS, placeholder: "model's default (medium)" },
  google_live_thinking_level: { options: GOOGLE_THINKING_LEVEL_OPTIONS, placeholder: 'not sent' },
};

/**
 * The voice providers the backend knows how to connect to.
 *
 * `openai` is the Realtime API: one model hears, thinks and speaks. `openai_live`
 * is GPT-Live, which splits those — the voice model talks and a separate backend
 * model reasons and books, configured under gpt_live_backend_model. `google` is
 * Gemini Live.
 *
 * Kept in step with the branches in app.py's voice_incoming: a value that is not
 * one of these reaches `Unknown voice_provider` and the caller hears the error
 * message instead of the assistant.
 */
const VOICE_PROVIDER_OPTIONS = [
  { value: 'openai', label: 'OpenAI Realtime' },
  { value: 'openai_live', label: 'OpenAI GPT-Live' },
  { value: 'google', label: 'Google Gemini Live' },
  { value: 'elevenlabs', label: 'ElevenLabs · WhatsApp booking engine' },
];

// IANA timezones we explicitly support. Anything else can be typed in via
// the manual override at the bottom of the dropdown.
const TIMEZONE_OPTIONS = [
  "Europe/Madrid",
  "Europe/Lisbon",
  "Europe/London",
  "Europe/Paris",
  "Europe/Rome",
  "Europe/Berlin",
  "Europe/Amsterdam",
  "Europe/Brussels",
  "Europe/Zurich",
  "Atlantic/Canary",
  "America/New_York",
  "America/Los_Angeles",
  "America/Mexico_City",
  "America/Argentina/Buenos_Aires",
];
import { useToast } from "@/hooks/use-toast";
import { Switch } from "@/components/ui/switch";
import { Settings, Save, Pencil, ExternalLink, CheckCircle, AlertCircle, Copy, Check, Download } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/contexts/AuthContext";
import { useRestaurantConfig } from "@/hooks/useRestaurantConfig";
import { useRestaurant } from "@/contexts/RestaurantContext";
import { useTenantKey } from "@/hooks/useTenantKey";

const ClientConfigManager = () => {
  const { t } = useTranslation("dashboard");
  const { t: tCommon } = useTranslation("common");
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { user, isSuperadmin } = useAuth();
  const { paymentEnabled, restaurantName } = useRestaurantConfig();
  const { selectedRestaurant , refreshRestaurants } = useRestaurant();
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [connectingStripe, setConnectingStripe] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [snippetCopied, setSnippetCopied] = useState<'js'|'iframe'|null>(null);
  const [snippetTab, setSnippetTab] = useState<'js'|'iframe'>('js');

  const { data: configs = [], isLoading, refetch } = useQuery({
    queryKey: useTenantKey(["client-configs"]),
    queryFn: getClientConfigs,
    staleTime: 0,  // Always consider data stale
    refetchOnMount: 'always',  // Always refetch when component mounts
  });

  const { data: stripeStatus } = useQuery({
    queryKey: useTenantKey(["stripe-connect-status"]),
    queryFn: getStripeConnectStatus,
    enabled: paymentEnabled,
    staleTime: 30000,
  });

  const updateMutation = useMutation({
    mutationFn: ({ key, value }: { key: string; value: string }) =>
      updateClientConfig(key, value),
    onSuccess: (_data, variables) => {
      toast({
        title: t("config.updateSuccess"),
        description: t("config.updateSuccessDesc"),
      });
      // Force immediate refetch instead of just invalidating
      refetch();
      // tables_enabled also lives on the restaurant row, which is where the tables tab
      // and the day schedule read it from — /api/config is admin-only, so they cannot.
      // Without this the mode would look changed here and stale everywhere else until
      // the next page load.
      if (variables.key === 'tables_enabled') {
        refreshRestaurants();
      }
      setEditingKey(null);
    },
    onError: (error: Error) => {
      toast({
        variant: "destructive",
        title: tCommon("error"),
        description: error.message,
      });
    },
  });

  const handleEdit = (key: string, currentValue: string) => {
    setEditingKey(key);
    setEditValue(currentValue);
  };

  const handleSave = (key: string) => {
    updateMutation.mutate({ key, value: editValue });
  };

  const handleCancel = () => {
    setEditingKey(null);
    setEditValue("");
  };

  const handleStripeConnect = async () => {
    if (!user?.email) return;
    setConnectingStripe(true);
    try {
      const result = await createStripeConnectAccount({
        restaurant_name: restaurantName,
        email: user.email,
      });
      toast({ title: t("payments.stripeConnect.connectSuccess") });
      window.location.href = result.onboarding_url;
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: t("payments.stripeConnect.connectError"),
        description: error.message,
      });
      setConnectingStripe(false);
    }
  };

  // Agrupar configuracions per categoria.
  // Superadmin-only: the widget category, and tables_enabled — that one decides whether
  // the restaurant seats by table at all, and the backend refuses it from anyone else, so
  // showing an admin a control that always 403s would be worse than not showing it.
  const SUPERADMIN_ONLY_KEYS = ['tables_enabled'];
  const visibleConfigs = isSuperadmin
    ? configs
    : configs.filter(c => c.category !== 'widget' && !SUPERADMIN_ONLY_KEYS.includes(c.key));
  const groupedConfigs = visibleConfigs.reduce((acc, config) => {
    if (!acc[config.category]) {
      acc[config.category] = [];
    }
    acc[config.category].push(config);
    return acc;
  }, {} as Record<string, typeof configs>);

  const categoryNames: Record<string, string> = {
    restaurant: `🏢 ${t("config.categoryRestaurant")}`,
    booking: `📅 ${t("config.categoryBooking")}`,
    maintenance: `🔧 ${t("config.categoryMaintenance")}`,
    conversations: `💬 ${t("config.categoryConversations")}`,
    features: `⚡ ${t("config.categoryFeatures")}`,
    twilio: `📱 ${t("config.categoryTwilio")}`,
    api_keys: `🔑 ${t("config.categoryApiKeys")}`,
    ai: `🤖 ${t("config.categoryAi")}`,
    payment: `💳 ${t("config.categories.payment")}`,
    widget: `🌐 ${t("config.categories.widget", "Widget de reservas")}`,
  };

  // Get translated description, fall back to DB description if not found
  const getConfigDescription = (key: string, dbDescription: string) => {
    // Try the key as-is first
    const translationKey = `config.keys.${key}`;
    const translated = t(translationKey);
    if (translated !== translationKey) {
      return translated;
    }
    // Try lowercase version
    const lowerKey = `config.keys.${key.toLowerCase()}`;
    const lowerTranslated = t(lowerKey);
    if (lowerTranslated !== lowerKey) {
      return lowerTranslated;
    }
    // Try snake_case version (convert from camelCase or kebab-case)
    const snakeKey = `config.keys.${key.replace(/-/g, '_').replace(/([A-Z])/g, '_$1').toLowerCase()}`;
    const snakeTranslated = t(snakeKey);
    if (snakeTranslated !== snakeKey) {
      return snakeTranslated;
    }
    // Fall back to DB description
    return dbDescription;
  };

  if (isLoading) {
    return (
      <Card>
        <CardContent className="pt-6">
          <div className="flex items-center justify-center py-8">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <Card className="border-border/50 shadow-card">
        <CardHeader>
          <div className="flex items-center gap-3">
            <div className="p-2 bg-primary/10 rounded-lg">
              <Settings className="h-5 w-5 text-primary" />
            </div>
            <div>
              <CardTitle>{t("config.title")}</CardTitle>
              <CardDescription>
                {t("config.subtitle")}
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="space-y-8">
            {Object.entries(groupedConfigs).map(
              ([category, categoryConfigs]) => (
                <div key={category} className="space-y-3">
                  <div className="flex items-center gap-2">
                    <Badge variant="outline" className="text-sm font-medium">
                      {categoryNames[category] || category}
                    </Badge>
                    <div className="flex-1 h-px bg-border"></div>
                  </div>

                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-[30%]">{t("config.key")}</TableHead>
                        <TableHead className="w-[20%]">{t("config.value")}</TableHead>
                        <TableHead className="w-[35%]">{t("config.description")}</TableHead>
                        <TableHead className="text-right w-[15%]">
                          {t("config.actions")}
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {categoryConfigs.map((config) => (
                        <TableRow
                          key={config.key}
                          className="hover:bg-muted/30"
                        >
                          <TableCell className="font-mono text-sm text-muted-foreground">
                            {config.key}
                          </TableCell>
                          <TableCell>
                            {editingKey === config.key ? (
                              // A boolean is a switch, not a text box. The backend coerces
                              // whatever it receives with `value.lower() in ('true','1','yes')`,
                              // so typing "activat" or "Activado" — the obvious thing to
                              // write next to a description in your own language — saved
                              // False and silently turned the setting off.
                              config.value_type === 'bool' ? (
                                <div className="flex items-center gap-2">
                                  <Switch
                                    // Stored as Python's 'True'/'False', typed as
                                    // 'true'/'false' by this switch — compare loosely so
                                    // the toggle does not start in the wrong position.
                                    checked={String(editValue).toLowerCase() === 'true'}
                                    onCheckedChange={(checked) => setEditValue(checked ? 'true' : 'false')}
                                  />
                                  <span className="text-sm text-muted-foreground">
                                    {String(editValue).toLowerCase() === 'true' ? 'true' : 'false'}
                                  </span>
                                </div>
                              ) : config.key === 'voice_provider' ? (
                                // A typed free-text value here silently breaks voice:
                                // the backend raises "Unknown voice_provider" and the
                                // call falls through to the error TwiML, so a typo is
                                // only discovered by someone phoning the restaurant.
                                <Select value={editValue} onValueChange={setEditValue}>
                                  <SelectTrigger className="max-w-[220px]">
                                    <SelectValue placeholder="Select provider" />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {VOICE_PROVIDER_OPTIONS.map((option) => (
                                      <SelectItem key={option.value} value={option.value}>
                                        {option.label}
                                      </SelectItem>
                                    ))}
                                    {editValue
                                      && !VOICE_PROVIDER_OPTIONS.some(o => o.value === editValue) && (
                                      // Never hide what is actually stored, even if it is
                                      // a value this build does not know about.
                                      <SelectItem value={editValue}>{editValue} (current)</SelectItem>
                                    )}
                                  </SelectContent>
                                </Select>
                              ) : ['elevenlabs_reasoning_effort', 'elevenlabs_service_tier'].includes(config.key) ? (
                                <Select value={editValue} onValueChange={setEditValue}>
                                  <SelectTrigger><SelectValue /></SelectTrigger>
                                  <SelectContent>
                                    {(config.key === 'elevenlabs_reasoning_effort' ? ['none', 'low'] : ['default', 'fast']).map(value => (
                                      <SelectItem key={value} value={value}>{value}</SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              ) : config.key === 'elevenlabs_rates' ? (
                                <textarea aria-label="ElevenLabs rates JSON" className="w-full min-h-32 border rounded p-2 font-mono text-xs"
                                  value={editValue} onChange={event => setEditValue(event.target.value)} />
                              ) : config.key in REASONING_PICKERS ? (
                                // A list, not free text: the API refuses anything
                                // outside these values with a 400.
                                <Select value={editValue} onValueChange={setEditValue}>
                                  <SelectTrigger className="max-w-[220px]">
                                    <SelectValue placeholder={REASONING_PICKERS[config.key].placeholder} />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {REASONING_PICKERS[config.key].options.map((option) => (
                                      <SelectItem key={option.value} value={option.value}>
                                        {option.label}
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              ) : config.key === 'timezone' ? (
                                <Select value={editValue} onValueChange={setEditValue}>
                                  <SelectTrigger className="max-w-[220px]">
                                    <SelectValue placeholder="Select timezone" />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {TIMEZONE_OPTIONS.map((tz) => (
                                      <SelectItem key={tz} value={tz}>{tz}</SelectItem>
                                    ))}
                                    {editValue && !TIMEZONE_OPTIONS.includes(editValue) && (
                                      <SelectItem value={editValue}>{editValue} (current)</SelectItem>
                                    )}
                                  </SelectContent>
                                </Select>
                              ) : (
                                <Input
                                  value={editValue}
                                  onChange={(e) => setEditValue(e.target.value)}
                                  className="max-w-[150px]"
                                  autoFocus
                                  {...(config.key === 'payment_expiry_minutes' ? { type: 'number', min: 30 } : {})}
                                />
                              )
                            ) : (
                              <span className="font-medium">{config.value}</span>
                            )}
                          </TableCell>
                          <TableCell className="text-sm text-muted-foreground">
                            {getConfigDescription(config.key, config.description)}
                          </TableCell>
                          <TableCell className="text-right">
                            {editingKey === config.key ? (
                              <div className="flex gap-2 justify-end">
                                <Button
                                  size="sm"
                                  onClick={() => handleSave(config.key)}
                                  disabled={updateMutation.isPending}
                                >
                                  <Save className="h-4 w-4 mr-1" />
                                  {tCommon("save")}
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={handleCancel}
                                  disabled={updateMutation.isPending}
                                >
                                  {tCommon("cancel")}
                                </Button>
                              </div>
                            ) : ['stripe_account_id', 'stripe_onboarding_complete'].includes(config.key) ? (
                              <span className="text-xs text-muted-foreground">—</span>
                            ) : (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() =>
                                  handleEdit(config.key, config.value)
                                }
                              >
                                <Pencil className="h-4 w-4 mr-1" />
                                {tCommon("edit")}
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>

                  {category === "widget" && isSuperadmin && (() => {
                    const widgetEnabled = categoryConfigs.find(c => c.key === "widget_enabled")?.value === "true";
                    const apiUrl = (import.meta.env.VITE_API_URL || "https://api.ndxai.eu").replace(/\/$/, "");
                    const widgetUrl = `${apiUrl}/widget/${selectedRestaurant?.id}`;
                    const jsSnippet = `<script src="${apiUrl}/widget/${selectedRestaurant?.id}/embed.js"></script>`;
                    const iframeSnippet = `<iframe\n  src="${widgetUrl}"\n  style="width:100%;height:720px;border:none;border-radius:12px;"\n  allow="payment"\n  loading="lazy">\n</iframe>`;
                    const activeSnippet = snippetTab === 'js' ? jsSnippet : iframeSnippet;
                    const handleCopy = (type: 'js'|'iframe') => {
                      navigator.clipboard.writeText(type === 'js' ? jsSnippet : iframeSnippet);
                      setSnippetCopied(type);
                      setTimeout(() => setSnippetCopied(null), 2000);
                    };
                    return (
                      <div className="mt-4 p-4 rounded-lg border border-border bg-muted/30 space-y-3">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-medium">🌐 {t("config.widget.embedTitle", "Código de inserción")}</span>
                            {!widgetEnabled && (
                              <span className="text-xs text-yellow-600 bg-yellow-100 px-2 py-0.5 rounded-full">
                                {t("config.widget.disabled", "Widget desactivado")}
                              </span>
                            )}
                          </div>
                          <a
                            href={widgetUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs text-primary flex items-center gap-1 hover:underline"
                          >
                            <ExternalLink className="h-3 w-3" />
                            {t("config.widget.preview", "Vista previa")}
                          </a>
                        </div>

                        {/* Tab selector */}
                        <div className="flex gap-1 bg-muted rounded-md p-1 w-fit">
                          <button
                            onClick={() => setSnippetTab('js')}
                            className={`text-xs px-3 py-1 rounded transition-colors ${snippetTab === 'js' ? 'bg-background shadow-sm font-medium' : 'text-muted-foreground hover:text-foreground'}`}
                          >
                            JS <span className="text-green-600 font-semibold">✓</span> recomendado
                          </button>
                          <button
                            onClick={() => setSnippetTab('iframe')}
                            className={`text-xs px-3 py-1 rounded transition-colors ${snippetTab === 'iframe' ? 'bg-background shadow-sm font-medium' : 'text-muted-foreground hover:text-foreground'}`}
                          >
                            iframe
                          </button>
                        </div>

                        <p className="text-xs text-muted-foreground">
                          {snippetTab === 'js'
                            ? t("config.widget.jsDescription", "Una línea. Se inserta automáticamente y se redimensiona al contenido. Compatible con WordPress, Webflow y cualquier HTML.")
                            : t("config.widget.iframeDescription", "Alternativa si tu CMS no permite scripts. Altura fija — ajústala según necesites.")}
                        </p>

                        <div className="relative">
                          <pre className="text-xs bg-background border border-border rounded-md p-3 pr-24 overflow-x-auto font-mono text-foreground whitespace-pre">
                            {activeSnippet}
                          </pre>
                          <Button
                            size="sm"
                            variant="outline"
                            className="absolute top-1/2 -translate-y-1/2 right-2"
                            onClick={() => handleCopy(snippetTab)}
                          >
                            {snippetCopied === snippetTab ? (
                              <><Check className="h-3 w-3 mr-1 text-green-600" />{t("config.widget.copied", "Copiado")}</>
                            ) : (
                              <><Copy className="h-3 w-3 mr-1" />{t("config.widget.copy", "Copiar")}</>
                            )}
                          </Button>
                        </div>
                      </div>
                    );
                  })()}

                  {category === "payment" && paymentEnabled && (
                    <div className="mt-4 p-4 rounded-lg border border-border bg-muted/30 space-y-3">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium">
                          {t("payments.stripeConnect.title")}
                        </span>
                        <span className="text-xs text-muted-foreground">—</span>
                        <span className="text-xs text-muted-foreground">
                          {t("payments.stripeConnect.description")}
                        </span>
                      </div>

                      {stripeStatus?.connected && stripeStatus?.details_submitted ? (
                        <div className="flex items-center gap-3">
                          <CheckCircle className="h-4 w-4 text-green-600" />
                          <Badge className="bg-green-100 text-green-800 border-green-300">
                            {t("payments.stripeConnect.connected")}
                          </Badge>
                          {stripeStatus.account_id && (
                            <span className="text-xs text-muted-foreground font-mono">
                              {t("payments.stripeConnect.accountId")}: {stripeStatus.account_id}
                            </span>
                          )}
                        </div>
                      ) : stripeStatus?.connected && !stripeStatus?.details_submitted ? (
                        <div className="flex items-center gap-3">
                          <AlertCircle className="h-4 w-4 text-yellow-600" />
                          <Badge className="bg-yellow-100 text-yellow-800 border-yellow-300">
                            {t("payments.stripeConnect.onboardingIncomplete")}
                          </Badge>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={handleStripeConnect}
                            disabled={connectingStripe}
                          >
                            <ExternalLink className="h-4 w-4 mr-1" />
                            {connectingStripe
                              ? t("payments.stripeConnect.connecting")
                              : t("payments.stripeConnect.continueOnboarding")}
                          </Button>
                        </div>
                      ) : (
                        <Button
                          size="sm"
                          onClick={handleStripeConnect}
                          disabled={connectingStripe}
                          className="bg-[#635BFF] hover:bg-[#5851E5] text-white"
                        >
                          <ExternalLink className="h-4 w-4 mr-1" />
                          {connectingStripe
                            ? t("payments.stripeConnect.connecting")
                            : t("payments.stripeConnect.connectButton")}
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              )
            )}
          </div>
        </CardContent>
      </Card>

      <Card className="border-primary/20 bg-primary/5">
        <CardContent className="pt-6">
          <div className="flex items-start gap-3">
            <div className="text-primary mt-0.5">ℹ️</div>
            <div className="text-sm text-muted-foreground space-y-1">
              <p className="font-medium text-foreground">{t("config.info")}:</p>
              <ul className="list-disc list-inside space-y-1">
                <li>
                  {t("config.infoInstant")}
                </li>
                <li>
                  {t("config.infoTabs")}
                </li>
                <li>{t("config.infoNumbers")}</li>
              </ul>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Superadmin only: this file leaves the system carrying customer names and phone
          numbers, and it is trivially forwardable once downloaded. */}
      {isSuperadmin && (
        <Card className="border-border/50 shadow-card">
          <CardHeader>
            <div className="flex items-center gap-3">
              <div className="p-2 bg-primary/10 rounded-lg">
                <Download className="h-5 w-5 text-primary" />
              </div>
              <div>
                <CardTitle>{t("config.exportTitle")}</CardTitle>
                <CardDescription>{t("config.exportSubtitle")}</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-muted-foreground">{t("config.exportWarning")}</p>
            <Button
              variant="outline"
              disabled={exporting}
              onClick={async () => {
                setExporting(true);
                try {
                  await exportFutureAppointments();
                } catch (error) {
                  toast({
                    title: t("config.exportError"),
                    description: (error as Error).message,
                    variant: "destructive",
                  });
                } finally {
                  setExporting(false);
                }
              }}
            >
              <Download className="h-4 w-4 mr-2" />
              {t("config.exportButton")}
            </Button>
          </CardContent>
        </Card>
      )}
      {isSuperadmin && <VoiceCallCosts />}
    </div>
  );
};

export default ClientConfigManager;
