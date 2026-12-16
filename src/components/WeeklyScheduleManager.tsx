import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Clock, Save, AlertCircle, X, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { toast } from "sonner";
import { getWeeklyDefaults, updateWeeklyDefault, type WeeklyDefault } from "@/services/api";
import { useRestaurantConfig } from "@/hooks/useRestaurantConfig";
import { useRestaurant } from "@/contexts/RestaurantContext";
import { useAuth } from "@/contexts/AuthContext";
import DayRulesEditor, { type DayRulesValue } from "@/components/DayRulesEditor";
import { useTenantKey, DAY_RULE_DERIVED_KEYS } from "@/hooks/useTenantKey";

const WeeklyScheduleManager = () => {
  const queryClient = useQueryClient();
  const [selectedDay, setSelectedDay] = useState<WeeklyDefault | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  // Bumped on every open, so the dialog is rebuilt from the saved day each time.
  const [openCount, setOpenCount] = useState(0);
  const { t } = useTranslation("dashboard");
  const { t: tCommon } = useTranslation("common");

// Two sittings then a count. These weekday buttons are narrower than a month cell, and a
// restaurant with six lunch sittings would push the times outside the button.
const slotSummary = (slots?: string[]) => {
  if (!slots || slots.length === 0) return "";
  const SHOWN = 2;
  return slots.length <= SHOWN
    ? slots.join(" ")
    : `${slots.slice(0, SHOWN).join(" ")} +${slots.length - SHOWN}`;
};

  // Map day_of_week (0=Monday, 6=Sunday) to translation keys
  const getDayName = (dayOfWeek: number) => {
    const dayKeys = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
    return tCommon(`days.${dayKeys[dayOfWeek]}`);
  };

  const weeklyDefaultsKey = useTenantKey(["weekly-defaults"]);
  const openingHoursKey = useTenantKey(["opening-hours"]);

  // Carregar configuració setmanal
  const { data: weeklyDefaults, isLoading } = useQuery({
    queryKey: weeklyDefaultsKey,
    queryFn: getWeeklyDefaults,
  });

  const mutation = useMutation({
    mutationFn: ({ dayOfWeek, data }: { dayOfWeek: number; data: any }) =>
      updateWeeklyDefault(dayOfWeek, data),
    onSuccess: (response) => {
      queryClient.invalidateQueries({ queryKey: weeklyDefaultsKey });
      queryClient.invalidateQueries({ queryKey: openingHoursKey });
      DAY_RULE_DERIVED_KEYS.forEach((k) => queryClient.invalidateQueries({ queryKey: [k] }));
      toast.success(`✅ ${t("weeklySchedule.configUpdated")}! ${response.days_updated || 0} ${t("weeklySchedule.daysAffected")}.`);
      setDialogOpen(false);
    },
    onError: (error: Error) => {
      toast.error(tCommon("error") + ": " + error.message);
    },
  });

  const handleDayClick = (day: WeeklyDefault) => {
    setSelectedDay(day);
    setOpenCount((n) => n + 1);
    setDialogOpen(true);
  };

  const getDayColor = (status: string) => {
    switch (status) {
      case "closed":
        return "bg-rose-500/10 hover:bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/25";
      case "lunch_only":
        return "bg-amber-500/10 hover:bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30";
      case "dinner_only":
        return "bg-orange-500/10 hover:bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-500/30";
      case "full_day":
        return "bg-emerald-500/10 hover:bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-500/25";
      default:
        return "bg-muted/50 hover:bg-muted border-border";
    }
  };

  const getStatusDot = (status: string) => {
    switch (status) {
      case "closed": return "bg-rose-500";
      case "lunch_only": return "bg-amber-400";
      case "dinner_only": return "bg-orange-500";
      case "full_day": return "bg-emerald-500";
      default: return "bg-muted-foreground";
    }
  };

  const renderHoursLines = (day: WeeklyDefault, compact = false) => {
    if (day.status === "closed") {
      return (
        <span className="text-[11px] opacity-80 font-medium">
          {t("calendar.closed")}
        </span>
      );
    }
    const lunchText =
      day.status === "full_day" || day.status === "lunch_only"
        ? slotSummary(day.slot_times?.lunch)
          ? slotSummary(day.slot_times?.lunch)
          : day.slot_mode === "fixed"
            ? t("calendar.noSittings")
            : day.lunch_start
              ? `${day.lunch_start?.slice(0, 5)}–${day.lunch_end?.slice(0, 5)}`
              : ""
        : "";

    const dinnerText =
      day.status === "full_day" || day.status === "dinner_only"
        ? slotSummary(day.slot_times?.dinner)
          ? slotSummary(day.slot_times?.dinner)
          : day.slot_mode === "fixed"
            ? t("calendar.noSittings")
            : day.dinner_start
              ? `${day.dinner_start?.slice(0, 5)}–${day.dinner_end?.slice(0, 5)}`
              : ""
        : "";

    if (compact) {
      return (
        <div className="flex flex-wrap items-center justify-end gap-x-2.5 gap-y-0.5 text-[11px] opacity-85 tabular-nums">
          {lunchText && <span>{lunchText}</span>}
          {lunchText && dinnerText && <span className="opacity-40">·</span>}
          {dinnerText && <span>{dinnerText}</span>}
        </div>
      );
    }

    return (
      <div className="flex flex-col items-center text-[10px] opacity-85 tabular-nums leading-tight gap-0.5">
        {lunchText && (
          <span title={day.slot_times?.lunch?.join(" · ")}>{lunchText}</span>
        )}
        {dinnerText && (
          <span title={day.slot_times?.dinner?.join(" · ")}>{dinnerText}</span>
        )}
      </div>
    );
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center p-8">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
      </div>
    );
  }

  if (!weeklyDefaults || weeklyDefaults.length === 0) {
    return (
      <div className="space-y-4">
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>
            <strong>⚠️ {tCommon("error")}:</strong> {t("weeklySchedule.loadError")}
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Mobile compact list (< md) */}
      <div className="md:hidden space-y-1.5">
        {weeklyDefaults?.map((day) => (
          <button
            key={day.day_of_week}
            type="button"
            onClick={() => handleDayClick(day)}
            className={`w-full flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left transition-all active:scale-[0.99] ${getDayColor(day.status)}`}
          >
            <div className="flex items-center gap-2.5 min-w-0 shrink-0">
              <span className={`h-2.5 w-2.5 rounded-full shrink-0 ${getStatusDot(day.status)}`} />
              <span className="font-semibold text-sm">{getDayName(day.day_of_week)}</span>
            </div>
            <div className="flex items-center gap-1.5 min-w-0">
              {renderHoursLines(day, true)}
              <ChevronRight className="h-4 w-4 opacity-50 shrink-0" />
            </div>
          </button>
        ))}
      </div>

      {/* Desktop 7-column grid (>= md) */}
      <div className="hidden md:grid md:grid-cols-4 lg:grid-cols-7 gap-2">
        {weeklyDefaults?.map((day) => (
          <Button
            key={day.day_of_week}
            onClick={() => handleDayClick(day)}
            variant="outline"
            className={`h-auto min-h-[84px] rounded-xl flex flex-col items-center justify-center gap-1.5 transition-all text-xs p-2.5 ${getDayColor(day.status)}`}
          >
            <span className={`h-2.5 w-2.5 rounded-full ${getStatusDot(day.status)}`} />
            <span className="font-semibold text-xs">{getDayName(day.day_of_week)}</span>
            {renderHoursLines(day, false)}
          </Button>
        ))}
      </div>

      {/* Modal d'edició */}
      {selectedDay && (
        <DayEditorDialog
          /* Remount per weekday. selectedDay changes without this component ever
             unmounting — it is never set back to null — so its useState initial
             values stay frozen at whichever weekday was opened FIRST. Clicking
             Monday, closing, then clicking Tuesday showed Monday's hours and
             Monday's slot caps, and saving wrote them onto Tuesday.

             Pre-existing for the hour fields; adding slot and deposit state made it
             a great deal more destructive.

             And per OPENING, not only per weekday: reopening the same day after
             Cancel kept the discarded edits, and a later save of just the hours
             wrote them too. */
          key={`${selectedDay.day_of_week}-${openCount}`}
          day={selectedDay}
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          onSave={(data) => mutation.mutate({ dayOfWeek: selectedDay.day_of_week, data })}
          isLoading={mutation.isPending}
        />
      )}
    </div>
  );
};

interface DayEditorDialogProps {
  day: WeeklyDefault;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (data: any) => void;
  isLoading: boolean;
}

const DayEditorDialog = ({ day, open, onOpenChange, onSave, isLoading }: DayEditorDialogProps) => {
  const [status, setStatus] = useState(day.status);
  const [lunchStart, setLunchStart] = useState(day.lunch_start || "12:00");
  const [lunchEnd, setLunchEnd] = useState(day.lunch_end || "15:00");
  const [dinnerStart, setDinnerStart] = useState(day.dinner_start || "19:00");
  const [dinnerEnd, setDinnerEnd] = useState(day.dinner_end || "22:30");
  // Slot caps and deposits for this weekday. Undefined stays undefined: sending a key
  // the user never touched would record this level as overriding it.
  const [dayRules, setDayRules] = useState<DayRulesValue>({
    slot_config: day.slot_config ?? null,
    payment_config: day.payment_config ?? null,
  });
  const { t } = useTranslation("dashboard");
  const { t: tCommon } = useTranslation("common");
  const {
    timeSlotsMode, fixedTimeSlotsLunch, fixedTimeSlotsDinner,
    paymentEnabled, getConfigNumber, getConfigValue,
  } = useRestaurantConfig();
  const { selectedRestaurant } = useRestaurant();
  const { isOwner } = useAuth();

  // Map day_of_week (0=Monday, 6=Sunday) to translation keys
  const getDayName = (dayOfWeek: number) => {
    const dayKeys = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
    return tCommon(`days.${dayKeys[dayOfWeek]}`);
  };

  const handleSave = () => {
    // SEMPRE enviar TOTES les hores, independentment de l'estat
    const data: any = {
      status,
      lunch_start: lunchStart,
      lunch_end: lunchEnd,
      dinner_start: dinnerStart,
      dinner_end: dinnerEnd,
      // null clears the override so this weekday inherits global again — that is what
      // the reset control produces, and the backend treats null and {} differently.
      slot_config: dayRules.slot_config ?? null,
      payment_config: dayRules.payment_config ?? null,
    };

    onSave(data);
  };

  const getStatusLabel = (value: string) => {
    switch (value) {
      case "closed": return "🔴 " + t("weeklySchedule.statusClosed");
      case "lunch_only": return "🟡 " + t("weeklySchedule.statusLunchOnly");
      case "dinner_only": return "🟡 " + t("weeklySchedule.statusDinnerOnly");
      case "full_day": return "🟢 " + t("weeklySchedule.statusFullDay");
      default: return value;
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Bounded and scrollable, matching OpeningHoursDialog. Expanding the slot
          list made this taller than the viewport, and with no limit the save and
          close buttons simply went off the bottom of the screen with no way to
          reach them. */}
      <DialogContent className="w-[calc(100vw-1.5rem)] max-w-md max-h-[88dvh] overflow-y-auto rounded-2xl p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Clock className="h-5 w-5" />
            {t("weeklySchedule.configureAll", { day: getDayName(day.day_of_week).toLowerCase() })}
          </DialogTitle>
          <DialogDescription>
            {t("weeklySchedule.defaultScheduleDescription")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-4">
          {/* Status */}
          <div className="space-y-2">
            <Label htmlFor="status">{t("weeklySchedule.restaurantStatus")}</Label>
            <Select value={status} onValueChange={(value: any) => setStatus(value)}>
              <SelectTrigger id="status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="full_day">{getStatusLabel("full_day")}</SelectItem>
                <SelectItem value="lunch_only">{getStatusLabel("lunch_only")}</SelectItem>
                <SelectItem value="dinner_only">{getStatusLabel("dinner_only")}</SelectItem>
                <SelectItem value="closed">{getStatusLabel("closed")}</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Horaris de dinar */}
          {(status === "full_day" || status === "lunch_only") && (
            <div className="space-y-2 rounded-xl border border-border/60 bg-muted/20 p-3">
              <Label className="text-sm font-semibold">{t("weeklySchedule.lunchSchedule")}</Label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5 min-w-0">
                  <Label htmlFor="lunch-start" className="text-xs text-muted-foreground">{t("weeklySchedule.openTime")}</Label>
                  <Input
                    id="lunch-start"
                    type="time"
                    value={lunchStart}
                    onChange={(e) => setLunchStart(e.target.value)}
                    className="w-full min-w-0 h-10 rounded-xl"
                  />
                </div>
                <div className="space-y-1.5 min-w-0">
                  <Label htmlFor="lunch-end" className="text-xs text-muted-foreground">{t("weeklySchedule.closeTime")}</Label>
                  <Input
                    id="lunch-end"
                    type="time"
                    value={lunchEnd}
                    onChange={(e) => setLunchEnd(e.target.value)}
                    className="w-full min-w-0 h-10 rounded-xl"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Horaris de sopar */}
          {(status === "full_day" || status === "dinner_only") && (
            <div className="space-y-2 rounded-xl border border-border/60 bg-muted/20 p-3">
              <Label className="text-sm font-semibold">{t("weeklySchedule.dinnerSchedule")}</Label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5 min-w-0">
                  <Label htmlFor="dinner-start" className="text-xs text-muted-foreground">{t("weeklySchedule.openTime")}</Label>
                  <Input
                    id="dinner-start"
                    type="time"
                    value={dinnerStart}
                    onChange={(e) => setDinnerStart(e.target.value)}
                    className="w-full min-w-0 h-10 rounded-xl"
                  />
                </div>
                <div className="space-y-1.5 min-w-0">
                  <Label htmlFor="dinner-end" className="text-xs text-muted-foreground">{t("weeklySchedule.closeTime")}</Label>
                  <Input
                    id="dinner-end"
                    type="time"
                    value={dinnerEnd}
                    onChange={(e) => setDinnerEnd(e.target.value)}
                    className="w-full min-w-0 h-10 rounded-xl"
                  />
                </div>
              </div>
            </div>
          )}
          {/* Slot caps and deposits for every Monday. Collapsed by default so someone
              who only came to change the hours never has to look at it. */}
          {status !== "closed" && (
            <DayRulesEditor
              value={dayRules}
              onChange={setDayRules}
              timeSlotsMode={timeSlotsMode}
              inheritedSlots={{
                lunch: fixedTimeSlotsLunch.split(",").map((x) => x.trim()).filter(Boolean),
                dinner: fixedTimeSlotsDinner.split(",").map((x) => x.trim()).filter(Boolean),
              }}
              /* Global config has a single deposit for the whole restaurant, so both
                 services legitimately inherit the same figure here. The per-service
                 shape matters one level down, where a weekday CAN differ. */
              // A weekday inherits the restaurant-wide caps.
              inheritedSlotCaps={{
                lunch: selectedRestaurant?.slot_config?.lunch ?? {},
                dinner: selectedRestaurant?.slot_config?.dinner ?? {},
              }}
              inheritedPayment={(() => {
                const global = {
                  amount: getConfigNumber("payment_deposit_amount", 0),
                  minPeople: getConfigNumber("payment_min_people", 1),
                  currency: getConfigValue("payment_currency", "EUR"),
                };
                return { lunch: global, dinner: global };
              })()}
              paymentsAvailable={paymentEnabled}
              canEditDeposits={isOwner}
              openServices={
                status === "lunch_only" ? ["lunch"]
                  : status === "dinner_only" ? ["dinner"]
                  : ["lunch", "dinner"]
              }
            />
          )}
        </div>

        {/* Botons */}
        <div className="flex flex-col-reverse sm:flex-row gap-2 sm:justify-end pt-2">
          <Button
            variant="outline"
            className="w-full sm:w-auto h-10 rounded-xl"
            onClick={() => onOpenChange(false)}
            disabled={isLoading}
          >
            <X className="h-4 w-4 mr-2" />
            {tCommon("cancel")}
          </Button>
          <Button className="w-full sm:w-auto h-10 rounded-xl" onClick={handleSave} disabled={isLoading}>
            <Save className="h-4 w-4 mr-2" />
            {isLoading ? tCommon("saving") : tCommon("save")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default WeeklyScheduleManager;
