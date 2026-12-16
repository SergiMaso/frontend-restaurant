import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { format, startOfMonth, endOfMonth, eachDayOfInterval, addMonths, subMonths, isSameDay, parseISO } from "date-fns";
import { useLanguage } from "@/contexts/LanguageContext";
import { ChevronLeft, ChevronRight, Eye, Edit, PenLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { getOpeningHoursRange } from "@/services/api";
import { useAppointmentsQuery } from "@/hooks/useAppointmentsQuery";
import { useTenantKey } from "@/hooks/useTenantKey";
import OpeningHoursDialog from "./OpeningHoursDialog";

interface OpeningHoursCalendarProps {
  onViewDay?: (date: Date) => void;
}

const OpeningHoursCalendar = ({ onViewDay }: OpeningHoursCalendarProps) => {
  const [currentMonth, setCurrentMonth] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const { t } = useTranslation("dashboard");
  const { dateLocale } = useLanguage();

  const monthStart = startOfMonth(currentMonth);
  const monthEnd = endOfMonth(currentMonth);
  const daysInMonth = eachDayOfInterval({ start: monthStart, end: monthEnd });

  const firstDayOfMonth = monthStart.getDay();
  const startingDayIndex = firstDayOfMonth === 0 ? 6 : firstDayOfMonth - 1;

  // Obtenir horaris del mes
  const { data: openingHoursData } = useQuery({
    queryKey: useTenantKey(["opening-hours", format(monthStart, "yyyy-MM-dd"), format(monthEnd, "yyyy-MM-dd")]),
    queryFn: () => getOpeningHoursRange(format(monthStart, "yyyy-MM-dd"), format(monthEnd, "yyyy-MM-dd")),
  });

  // Obtenir reserves
  const { data: allAppointments } = useAppointmentsQuery();

  // Crear mapa de dates amb horaris
  const hoursMap = new Map();
  openingHoursData?.forEach((hours) => {
    hoursMap.set(hours.date, hours);
  });

  // Comptar reserves per dia
  const getReservationsForDay = (day: Date) => {
    if (!allAppointments) return 0;
    
    const dayStr = format(day, "yyyy-MM-dd");
    return allAppointments.filter((apt) => {
      if (apt.status !== 'confirmed') return false;
      try {
        const aptDate = parseISO(apt.date);
        const aptDateStr = format(aptDate, "yyyy-MM-dd");
        return aptDateStr === dayStr;
      } catch {
        return false;
      }
    }).length;
  };

  const goToPreviousMonth = () => {
    setCurrentMonth(subMonths(currentMonth, 1));
  };

  const goToNextMonth = () => {
    setCurrentMonth(addMonths(currentMonth, 1));
  };

  const goToToday = () => {
    setCurrentMonth(new Date());
  };

  const handleEditClick = (day: Date, e: React.MouseEvent) => {
    e.stopPropagation();
    setSelectedDate(day);
    setDialogOpen(true);
  };

  const handleViewDayClick = (day: Date, e: React.MouseEvent) => {
    e.stopPropagation();
    if (onViewDay) {
      onViewDay(day);
    }
  };

  const handleDayClick = (day: Date) => {
    setSelectedDate(day);
    setDialogOpen(true);
  };

  const getStatusForDay = (day: Date) => {
    const dayStr = format(day, "yyyy-MM-dd");
    const hours = hoursMap.get(dayStr);
    return hours?.status || "full_day";
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case "closed":
        return "bg-rose-500/10 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 hover:bg-rose-500/20";
      case "lunch_only":
        return "bg-amber-500/10 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 hover:bg-amber-500/20";
      case "dinner_only":
        return "bg-orange-500/10 dark:bg-orange-500/15 text-orange-700 dark:text-orange-300 hover:bg-orange-500/20";
      case "full_day":
        return "bg-emerald-500/10 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-500/20";
      default:
        return "hover:bg-accent/10";
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case "closed":
        return "🔴";
      case "lunch_only":
        return "🍽️";
      case "dinner_only":
        return "🌙";
      case "full_day":
        return "🟢";
      default:
        return "";
    }
  };

  const getHoursForSelectedDay = () => {
    if (!selectedDate) return undefined;
    const dayStr = format(selectedDate, "yyyy-MM-dd");
    return hoursMap.get(dayStr);
  };

  const isToday = (day: Date) => {
    return isSameDay(day, new Date());
  };

  return (
    <div className="space-y-6">
      {/* Header amb navegació */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-lg sm:text-2xl font-bold capitalize">
          {format(currentMonth, "MMMM yyyy", { locale: dateLocale })}
        </h2>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={goToPreviousMonth}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button variant="outline" size="sm" onClick={goToToday}>
            {t("calendar.today")}
          </Button>
          <Button variant="outline" size="sm" onClick={goToNextMonth}>
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* Llegenda */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs sm:text-sm">
        <div className="flex items-center gap-1.5">
          <div className="w-3 h-3 sm:w-3.5 sm:h-3.5 rounded bg-emerald-500" />
          <span>{t("calendar.fullDay")}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <div className="w-3 h-3 sm:w-3.5 sm:h-3.5 rounded bg-amber-400" />
          <span>{t("calendar.lunchOnly")}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <div className="w-3 h-3 sm:w-3.5 sm:h-3.5 rounded bg-orange-500" />
          <span>{t("calendar.dinnerOnly")}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <div className="w-3 h-3 sm:w-3.5 sm:h-3.5 rounded bg-rose-500" />
          <span>{t("calendar.closed")}</span>
        </div>
        <div className="flex items-center gap-1.5 sm:ml-auto sm:pl-4 sm:border-l sm:border-border/60">
          <span className="inline-flex items-center justify-center h-4 w-4 sm:h-5 sm:w-5 rounded-full
                           bg-violet-500 text-white ring-2 ring-violet-500/25 shadow-sm">
            <PenLine className="h-2.5 w-2.5 sm:h-3 sm:w-3" />
          </span>
          <span>{t("calendar.editedDay")}</span>
        </div>
      </div>

      {/* Calendari */}
      <div className="border border-border/60 rounded-xl overflow-hidden bg-card">
        {/* Dies de la setmana */}
        <div className="grid grid-cols-7 border-b border-border/50 bg-muted/50">
          {["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((day) => (
            <div
              key={day}
              className="py-2 sm:p-3 text-center text-xs sm:text-sm font-semibold text-muted-foreground"
            >
              {t(`daysLetter.${day}`, { ns: "common" })}
            </div>
          ))}
        </div>

        {/* Dies del mes */}
        <div className="grid grid-cols-7">
          {/* Espais buits abans del primer dia */}
          {Array.from({ length: startingDayIndex }).map((_, index) => (
            <div key={`empty-${index}`} className="min-h-[54px] md:aspect-square border-r border-b border-border/30 bg-muted/20" />
          ))}

          {/* Dies del mes */}
          {daysInMonth.map((day) => {
            const status = getStatusForDay(day);
            const dayStr = format(day, "yyyy-MM-dd");
            const hours = hoursMap.get(dayStr);
            const reservationsCount = getReservationsForDay(day);
            const today = isToday(day);

            // Anything this date overrides on its own, not just its hours.
            //
            // is_custom covers hours and status; the backend deliberately does NOT set it
            // for a slot cap or a deposit, because doing so would freeze the schedule of
            // every date anyone priced. Those overrides are their own columns, and a day
            // that only carries them is still a day that stops following its weekday —
            // which is the whole point of the mark.
            //
            // Days that inherit have no such keys at all, so absent reads as false.
            const editedParts = [
              hours?.is_custom ? t("calendar.editedHours") : null,
              hours?.slot_config ? t("calendar.editedSlots") : null,
              hours?.payment_config ? t("calendar.editedPayment") : null,
            ].filter(Boolean);
            const isEdited = editedParts.length > 0;

            // Empty in interval mode, where the window itself is what can be booked.
            const lunchSlots = hours?.slot_times?.lunch ?? [];
            const dinnerSlots = hours?.slot_times?.dinner ?? [];
            // In fixed mode the window is NOT bookable, so falling back to it when the
            // sittings are missing would advertise hours a booking is refused at. Show
            // nothing instead — the day dialog still has the truth.
            const booksBySlot = hours?.slot_mode === 'fixed';

            // A month cell is square and small. Six lunch sittings at 10px wrap to two
            // lines, and with dinner underneath the times push past the bottom of the
            // box. Three plus a count keeps the cell scannable — which is the only thing
            // a month view is good at — and the tooltip carries the full list.
            const SHOWN = 3;
            const summarise = (slots: string[]) =>
              slots.length <= SHOWN
                ? slots.join(" ")
                : `${slots.slice(0, SHOWN).join(" ")} +${slots.length - SHOWN}`;

            return (
              <div
                key={day.toISOString()}
                className={`min-h-[54px] md:aspect-square border-r border-b border-border/30 p-1.5 md:p-2 cursor-pointer transition-all relative group ${getStatusColor(
                  status
                )} ${today ? "ring-2 ring-primary ring-inset" : ""}`}
                onClick={() => handleDayClick(day)}
              >
                <div className="flex flex-col h-full">
                  {/* Header del dia */}
                  <div className="flex items-center justify-between md:mb-1">
                    <span className="flex items-center gap-1">
                      <span className={`text-sm md:text-lg font-semibold tabular-nums leading-none ${today ? "text-primary" : ""}`}>
                        {format(day, "d")}
                      </span>
                      {/* This date overrides its weekday. Without it an edited day and an
                          inherited one look the same, so there is no way to tell which
                          days a change to the weekly schedule will actually reach. */}
                      {isEdited && (
                        <>
                          <span
                            className="md:hidden inline-block h-2 w-2 rounded-full bg-violet-500 shrink-0"
                            title={`${t("calendar.editedDay")}: ${editedParts.join(", ")}`}
                            aria-label={`${t("calendar.editedDay")}: ${editedParts.join(", ")}`}
                          />
                          <span
                            className="hidden md:inline-flex items-center justify-center h-5 w-5 rounded-full
                                       bg-violet-500 text-white ring-2 ring-white/70 shadow-sm shrink-0"
                            title={`${t("calendar.editedDay")}: ${editedParts.join(", ")}`}
                            aria-label={`${t("calendar.editedDay")}: ${editedParts.join(", ")}`}
                          >
                            <PenLine className="h-3 w-3" />
                          </span>
                        </>
                      )}
                    </span>
                    <span className="hidden md:inline text-xl">{getStatusIcon(status)}</span>
                  </div>

                  {/* Nombre de reserves — compact number pill on mobile, full label on desktop */}
                  {reservationsCount > 0 && (
                    <div className="mt-auto md:mt-0 md:mb-2">
                      <span className="md:hidden inline-flex items-center justify-center min-w-[20px] h-[18px] px-1 rounded-full bg-background/80 text-foreground text-[10px] font-bold tabular-nums shadow-xs">
                        {reservationsCount}
                      </span>
                      <Badge variant="secondary" className="hidden md:inline-flex text-xs px-1.5 py-0">
                        {reservationsCount} {reservationsCount === 1 ? t("calendar.reservation") : t("calendar.reservations_plural")}
                      </Badge>
                    </div>
                  )}

                  {/* Horaris — desktop only to avoid overlapping inside narrow 48px mobile cells */}
                  {hours && (status === "full_day" || status === "lunch_only" || status === "dinner_only") && (
                    <div className="hidden md:block mt-auto space-y-0.5">
                      {/* In fixed mode the service window is not what can be booked — only
                          the configured sittings are — so showing "13:00-16:00" describes
                          something the booking path will refuse. The times come from the
                          backend, resolved through the same cascade a booking obeys. */}
                      {(status === "full_day" || status === "lunch_only") && (
                        lunchSlots.length > 0 ? (
                          <div className="text-[10px] leading-tight flex items-start gap-1"
                               title={lunchSlots.join(" · ")}>
                            <span className="shrink-0">🍽️</span>
                            <span className="break-words">{summarise(lunchSlots)}</span>
                          </div>
                        ) : booksBySlot ? (
                          <div className="text-[10px] text-muted-foreground italic"
                               title={t("calendar.noSittings")}>
                            {t("calendar.noSittings")}
                          </div>
                        ) : hours.lunch_start && (
                          <div className="text-xs flex items-center gap-1">
                            <span>🍽️</span>
                            <span>{hours.lunch_start}-{hours.lunch_end}</span>
                          </div>
                        )
                      )}
                      {(status === "full_day" || status === "dinner_only") && (
                        dinnerSlots.length > 0 ? (
                          <div className="text-[10px] leading-tight flex items-start gap-1"
                               title={dinnerSlots.join(" · ")}>
                            <span className="shrink-0">🌙</span>
                            <span className="break-words">{summarise(dinnerSlots)}</span>
                          </div>
                        ) : booksBySlot ? (
                          <div className="text-[10px] text-muted-foreground italic"
                               title={t("calendar.noSittings")}>
                            {t("calendar.noSittings")}
                          </div>
                        ) : hours.dinner_start && (
                          <div className="text-xs flex items-center gap-1">
                            <span>🌙</span>
                            <span>{hours.dinner_start}-{hours.dinner_end}</span>
                          </div>
                        )
                      )}
                    </div>
                  )}

                  {/* Notes (desktop only) */}
                  {hours?.notes && (
                    <div className="hidden md:block mt-1">
                      <Badge variant="outline" className="text-xs">
                        {hours.notes.substring(0, 15)}
                        {hours.notes.length > 15 ? "..." : ""}
                      </Badge>
                    </div>
                  )}

                  {/* Botons d'acció (només hover en desktop; en mòbil clicar obre el diàleg) */}
                  <div className="hidden md:flex absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex-col items-center justify-center gap-2 p-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={(e) => handleEditClick(day, e)}
                      className="text-xs w-full"
                    >
                      <Edit className="h-3 w-3 mr-1" />
                      {t("calendar.edit")}
                    </Button>
                    <Button
                      size="sm"
                      variant="default"
                      onClick={(e) => handleViewDayClick(day, e)}
                      className="text-xs w-full"
                    >
                      <Eye className="h-3 w-3 mr-1" />
                      {t("calendar.viewDay")}
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Diàleg d'edició */}
      {selectedDate && (
        <OpeningHoursDialog
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          date={selectedDate}
          initialData={getHoursForSelectedDay()}
          onViewDay={onViewDay}
        />
      )}
    </div>
  );
};

export default OpeningHoursCalendar;
