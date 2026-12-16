import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Pencil,
  Trash2,
  Users,
  Clock,
  Search,
  User,
  UserCheck,
  UtensilsCrossed,
  CreditCard,
  FileText,
} from "lucide-react";
import { CustomerIdentifier } from "@/components/CustomerIdentifier";
import { toast } from "sonner";
import { useMemo, useState } from "react";
import { format } from "date-fns";
import ReservationDialog from "./ReservationDialog";
import DeleteReservationDialog from "./DeleteReservationDialog";
import {
  deleteAppointment,
  markAppointmentSeated,
  markAppointmentLeft,
  type Appointment,
} from "@/services/api";
import { getAppointmentsQueryKey, useAppointmentsQuery } from "@/hooks/useAppointmentsQuery";
import { useRestaurant } from "@/contexts/RestaurantContext";
import { useRestaurantConfig } from "@/hooks/useRestaurantConfig";

interface ReservationsListProps {
  selectedDate: Date;
  onEdit?: (reservation: any) => void;
}

type StatusFilter = "all" | "pending" | "seated" | "completed";

const ReservationsList = ({ selectedDate, onEdit }: ReservationsListProps) => {
  const queryClient = useQueryClient();
  const [editingReservation, setEditingReservation] = useState<any>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deletingReservation, setDeletingReservation] = useState<Appointment | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");

  const { t, i18n } = useTranslation("dashboard");
  const { t: tCommon } = useTranslation("common");
  const allLabel = (() => {
    const lang = (i18n.language || "ca").slice(0, 2);
    if (lang === "es") return "Todas";
    if (lang === "en") return "All";
    if (lang === "it") return "Tutte";
    return "Totes";
  })();
  const { paymentEnabled } = useRestaurantConfig();
  const { selectedRestaurant } = useRestaurant();
  const appointmentsKey = getAppointmentsQueryKey(selectedRestaurant?.id);

  const { data: reservations, isLoading } = useAppointmentsQuery({
    refetchInterval: 300000,
  });

  const dayReservations = useMemo(() => {
    const targetDay = format(selectedDate, "yyyy-MM-dd");
    return (reservations || [])
      .filter((r) => {
        if (r.status === "cancelled" || r.no_show) return false;
        const reservationDate = new Date(r.date);
        return format(reservationDate, "yyyy-MM-dd") === targetDay;
      })
      .sort((a, b) => String(a.start_time).localeCompare(String(b.start_time)));
  }, [reservations, selectedDate]);

  const counts = useMemo(() => {
    const seated = dayReservations.filter((r) => r.seated_at && r.status !== "completed").length;
    const completed = dayReservations.filter((r) => r.status === "completed").length;
    const pending = dayReservations.filter((r) => !r.seated_at && r.status !== "completed").length;
    return { all: dayReservations.length, pending, seated, completed };
  }, [dayReservations]);

  const filteredReservations = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return dayReservations.filter((r) => {
      if (statusFilter === "seated" && !(r.seated_at && r.status !== "completed")) return false;
      if (statusFilter === "completed" && r.status !== "completed") return false;
      if (statusFilter === "pending" && (r.seated_at || r.status === "completed")) return false;
      if (!q) return true;
      return (
        r.client_name?.toLowerCase().includes(q) ||
        r.phone?.toLowerCase().includes(q) ||
        String(r.table_numbers || r.table_number || "").toLowerCase().includes(q)
      );
    });
  }, [dayReservations, searchQuery, statusFilter]);

  const deleteMutation = useMutation({
    mutationFn: ({ id, refund }: { id: number; refund: boolean }) =>
      deleteAppointment(id, refund),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: appointmentsKey });
      toast.success(t("reservations.deleteSuccess"));
      setDeleteDialogOpen(false);
      setDeletingReservation(null);
    },
    onError: (error: Error) => {
      toast.error(t("reservations.deleteError") + ": " + error.message);
    },
  });

  const seatedMutation = useMutation({
    mutationFn: (id: number) => markAppointmentSeated(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: appointmentsKey });
      toast.success(t("calendar.seatedSuccess"));
    },
    onError: (error: Error) => {
      toast.error(error.message);
    },
  });

  const leftMutation = useMutation({
    mutationFn: (id: number) => markAppointmentLeft(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: appointmentsKey });
      toast.success(t("calendar.leftSuccess"));
    },
    onError: (error: Error) => {
      toast.error(error.message);
    },
  });

  const handleEdit = (reservation: any) => {
    if (onEdit) {
      onEdit(reservation);
    } else {
      setEditingReservation(reservation);
      setDialogOpen(true);
    }
  };

  const handleDelete = (reservation: Appointment) => {
    setDeletingReservation(reservation);
    setDeleteDialogOpen(true);
  };

  const handleDeleteConfirm = (refund: boolean) => {
    if (deletingReservation) {
      deleteMutation.mutate({ id: deletingReservation.id, refund });
    }
  };

  const handleDialogClose = () => {
    setDialogOpen(false);
    setEditingReservation(null);
  };

  const getStatusBadge = (r: Appointment) => {
    if (r.status === "completed") {
      return (
        <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30">
          {tCommon("reservationStatus.completed")}
        </Badge>
      );
    }
    if (r.seated_at) {
      return (
        <Badge className="bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30">
          {t("calendar.seated")}
        </Badge>
      );
    }
    if (paymentEnabled && r.status === "pending_payment") {
      return (
        <Badge className="bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30 gap-1">
          <CreditCard className="h-3 w-3" />
          {tCommon("reservationStatus.pending_payment")}
        </Badge>
      );
    }
    return (
      <Badge className="bg-primary/10 text-primary border-primary/25">
        {tCommon(`reservationStatus.${r.status}`) || r.status}
      </Badge>
    );
  };

  const formatTime = (isoString: string) => {
    try {
      const withoutTz = isoString.split("+")[0].split("Z")[0];
      const date = new Date(withoutTz);
      return date.toLocaleTimeString("ca-ES", { hour: "2-digit", minute: "2-digit" });
    } catch {
      return isoString;
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-3">
        {[1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-32 w-full rounded-2xl" />
        ))}
      </div>
    );
  }

  return (
    <>
      <div className="space-y-4">
        {/* Search + Filter pills */}
        <div className="flex flex-col sm:flex-row gap-2.5 sm:items-center sm:justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t("customers.searchPlaceholder")}
              className="pl-9 h-10 rounded-xl"
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-hide pb-0.5">
            {(
              [
                { id: "all", label: `${allLabel} (${counts.all})` },
                { id: "pending", label: `${tCommon("reservationStatus.confirmed")} (${counts.pending})` },
                { id: "seated", label: `${t("calendar.seated")} (${counts.seated})` },
                { id: "completed", label: `${tCommon("reservationStatus.completed")} (${counts.completed})` },
              ] as { id: StatusFilter; label: string }[]
            ).map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => setStatusFilter(pill.id)}
                className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium transition-colors tabular-nums ${
                  statusFilter === pill.id
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "bg-muted/70 text-muted-foreground hover:text-foreground"
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>
        </div>

        {/* Reservation Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {filteredReservations.map((reservation) => {
            const isSeated = Boolean(reservation.seated_at) && reservation.status !== "completed";
            const isCompleted = reservation.status === "completed";
            const isMultiTable = reservation.table_ids && reservation.table_ids.length > 1;

            return (
              <div
                key={reservation.id}
                className={`p-4 rounded-2xl border bg-card transition-all duration-200 hover:shadow-md flex flex-col justify-between gap-3 ${
                  isSeated
                    ? "border-rose-400/60 dark:border-rose-500/40"
                    : isCompleted
                      ? "border-border/60 opacity-80"
                      : "border-border/80 hover:border-primary/40"
                }`}
              >
                <div className="space-y-3">
                  {/* Top row: Time pill + Name + Status */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="shrink-0 rounded-xl bg-primary/10 text-primary px-2.5 py-2 text-center min-w-[58px]">
                        <span className="block font-display font-bold text-sm tabular-nums leading-none">
                          {formatTime(reservation.start_time)}
                        </span>
                        <span className="mt-1 inline-flex items-center gap-0.5 text-[11px] font-medium tabular-nums">
                          <Users className="h-3 w-3" />
                          {reservation.num_people}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <h3 className="font-display font-bold text-base truncate">
                          {reservation.client_name}
                        </h3>
                        <div className="mt-0.5 text-xs text-muted-foreground">
                          <CustomerIdentifier
                            phone={reservation.phone}
                            bsuid={(reservation as any).bsuid}
                          />
                        </div>
                      </div>
                    </div>
                    <div className="shrink-0">{getStatusBadge(reservation)}</div>
                  </div>

                  {/* Table + Notes */}
                  <div className="flex items-center gap-2 flex-wrap text-xs">
                    <Badge variant="outline" className="rounded-lg gap-1 font-medium">
                      <UtensilsCrossed className="h-3 w-3 text-primary" />
                      {isMultiTable
                        ? `${t("reservations.tables")} ${reservation.table_numbers || reservation.table_ids.join("+")}`
                        : `${t("reservations.table")} ${reservation.table_numbers || reservation.table_number || "N/A"}`}
                    </Badge>
                    {reservation.table_capacity > 0 && (
                      <span className="text-muted-foreground tabular-nums">
                        {t("reservations.tableCapacity")}: {reservation.table_capacity}
                      </span>
                    )}
                  </div>

                  {reservation.notes && (
                    <div className="rounded-xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200/70 dark:border-blue-800/60 px-3 py-2 text-xs text-foreground/90 flex items-start gap-2">
                      <FileText className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                      <span className="line-clamp-2">{reservation.notes}</span>
                    </div>
                  )}
                </div>

                {/* Action bar: 1-tap floor status + Edit/Delete */}
                <div className="flex items-center gap-2 pt-2 border-t border-border/60">
                  {!isCompleted && !isSeated && (
                    <Button
                      size="sm"
                      className="flex-1 h-9 rounded-xl"
                      onClick={() => seatedMutation.mutate(reservation.id)}
                      disabled={seatedMutation.isPending}
                    >
                      <User className="h-3.5 w-3.5 mr-1.5" />
                      {t("calendar.seated")}
                    </Button>
                  )}
                  {isSeated && (
                    <Button
                      size="sm"
                      className="flex-1 h-9 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white"
                      onClick={() => leftMutation.mutate(reservation.id)}
                      disabled={leftMutation.isPending}
                    >
                      <UserCheck className="h-3.5 w-3.5 mr-1.5" />
                      {t("calendar.left")}
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleEdit(reservation)}
                    className={`h-9 rounded-xl ${isCompleted ? "flex-1" : "px-3"}`}
                  >
                    <Pencil className="h-3.5 w-3.5 sm:mr-1" />
                    <span className={isCompleted ? "" : "hidden sm:inline"}>{tCommon("edit")}</span>
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => handleDelete(reservation)}
                    aria-label={tCommon("delete")}
                    className="h-9 w-9 rounded-xl text-destructive hover:bg-destructive/10 hover:text-destructive shrink-0"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>

        {filteredReservations.length === 0 && (
          <div className="text-center py-12 rounded-2xl border border-dashed border-border text-muted-foreground">
            <Clock className="h-8 w-8 mx-auto mb-2 opacity-40" />
            <p className="text-sm">{t("calendar.noReservations")}</p>
          </div>
        )}
      </div>

      {!onEdit && (
        <ReservationDialog
          open={dialogOpen}
          onOpenChange={handleDialogClose}
          reservation={editingReservation}
        />
      )}

      <DeleteReservationDialog
        open={deleteDialogOpen}
        appointmentId={deletingReservation?.id ?? null}
        appointmentName={deletingReservation?.client_name}
        appointmentDate={deletingReservation?.date}
        appointmentTime={deletingReservation?.start_time}
        paymentEnabled={paymentEnabled}
        onConfirm={handleDeleteConfirm}
        onCancel={() => {
          setDeleteDialogOpen(false);
          setDeletingReservation(null);
        }}
        isDeleting={deleteMutation.isPending}
      />
    </>
  );
};

export default ReservationsList;
