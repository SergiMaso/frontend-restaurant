import { useState, useCallback, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { format } from "date-fns";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Loader2, RotateCcw, ChevronLeft, ChevronRight, Search } from "lucide-react";
import { getPayments, refundAppointmentPayment, type PaymentRecord } from "@/services/api";
import { useTenantKey } from "@/hooks/useTenantKey";

const STATUS_COLORS: Record<string, string> = {
  pending:   "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30",
  completed: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30",
  refunded:  "bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30",
  failed:    "bg-destructive/15 text-destructive border-destructive/30",
  expired:   "bg-muted text-muted-foreground border-border",
};

const PaymentsPage = () => {
  const { t } = useTranslation("dashboard");
  const { t: tCommon } = useTranslation("common");
  const queryClient = useQueryClient();

  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [searchInput, setSearchInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [refundingPayment, setRefundingPayment] = useState<PaymentRecord | null>(null);

  // Debounce search: apply after 400ms of no typing
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handleSearchChange = useCallback((value: string) => {
    setSearchInput(value);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      setSearchQuery(value);
      setPage(1);
    }, 400);
  }, []);

  const paymentsKey = useTenantKey(["payments"]);
  const paymentsListKey = useTenantKey(["payments", page, statusFilter, searchQuery]);

  const { data, isLoading } = useQuery({
    queryKey: paymentsListKey,
    queryFn: () => getPayments(page, statusFilter === "all" ? undefined : statusFilter, searchQuery || undefined),
  });

  const refundMutation = useMutation({
    mutationFn: (appointmentId: number) => refundAppointmentPayment(appointmentId),
    onSuccess: () => {
      toast.success(t("payments.refundSuccess"));
      queryClient.invalidateQueries({ queryKey: paymentsKey });
      setRefundingPayment(null);
    },
    onError: (error: Error) => {
      toast.error(t("payments.refundError") + ": " + error.message);
    },
  });

  const formatDate = (isoString: string) => {
    try {
      return format(new Date(isoString.split("T")[0]), "dd/MM/yyyy");
    } catch {
      return isoString;
    }
  };

  const formatTime = (isoString: string) => {
    try {
      const without = isoString.split("+")[0].split("Z")[0];
      return new Date(without).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    } catch {
      return "";
    }
  };

  return (
    <div className="space-y-4">
      {/* Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3">
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <Select value={statusFilter} onValueChange={(v) => { setStatusFilter(v); setPage(1); }}>
            <SelectTrigger className="w-full sm:w-44 h-10 rounded-xl">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("payments.filterAll")}</SelectItem>
              <SelectItem value="completed">{t("payments.status.completed")}</SelectItem>
              <SelectItem value="refunded">{t("payments.status.refunded")}</SelectItem>
              <SelectItem value="pending">{t("payments.status.pending")}</SelectItem>
              <SelectItem value="expired">{t("payments.status.expired")}</SelectItem>
              <SelectItem value="failed">{t("payments.status.failed")}</SelectItem>
              <SelectItem value="bypassed">{t("payments.status.bypassed")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="relative flex-1 sm:flex-initial">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            className="pl-9 w-full sm:w-56 h-10 rounded-xl"
            placeholder={t("payments.searchPlaceholder")}
            value={searchInput}
            onChange={(e) => handleSearchChange(e.target.value)}
          />
        </div>
        {data && (
          <span className="text-xs sm:text-sm text-muted-foreground tabular-nums">
            {data.total} {t("payments.totalRecords")}
          </span>
        )}
      </div>

      {/* Table / Mobile Cards */}
      {isLoading ? (
        <div className="flex justify-center py-12">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <>
          {/* MOBILE CARDS (< md) */}
          <div className="md:hidden space-y-3">
            {data?.payments.length === 0 ? (
              <div className="rounded-xl border border-border/60 py-10 text-center text-sm text-muted-foreground">
                {t("payments.noPayments")}
              </div>
            ) : (
              data?.payments.map((payment) => (
                <div
                  key={payment.id}
                  className="rounded-2xl border border-border/70 bg-card p-3.5 shadow-sm space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-sm truncate">
                        {payment.appointment.customer_name || "—"}
                      </p>
                      <p className="text-xs text-muted-foreground truncate">
                        {payment.appointment.phone}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-display font-bold text-base tabular-nums">
                        {payment.amount} {payment.currency}
                      </p>
                      <Badge variant="outline" className={`mt-1 text-[11px] ${STATUS_COLORS[payment.status] || ""}`}>
                        {t(`payments.status.${payment.status}`)}
                      </Badge>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border/50 text-xs text-muted-foreground">
                    <span className="tabular-nums">
                      {formatDate(payment.appointment.date)} · {formatTime(payment.appointment.start_time)} · {payment.appointment.num_people} {t("tables.people")}
                    </span>
                    <span>
                      {tCommon(`reservationStatus.${payment.appointment.status}`, payment.appointment.status)}
                    </span>
                  </div>

                  {payment.refund_eligible && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="w-full h-10 rounded-xl"
                      onClick={() => setRefundingPayment(payment)}
                    >
                      <RotateCcw className="h-3.5 w-3.5 mr-1.5" />
                      {t("payments.refund")}
                    </Button>
                  )}
                </div>
              ))
            )}
          </div>

          {/* DESKTOP TABLE (>= md) */}
          <div className="hidden md:block rounded-xl border border-border/60 overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40">
                  <TableHead>{t("payments.customer")}</TableHead>
                  <TableHead>{t("payments.reservation")}</TableHead>
                  <TableHead>{t("payments.amount")}</TableHead>
                  <TableHead>{t("payments.status.label")}</TableHead>
                  <TableHead>{t("payments.reservationStatus")}</TableHead>
                  <TableHead>{t("payments.paidOn")}</TableHead>
                  <TableHead></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data?.payments.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={7} className="text-center py-10 text-muted-foreground">
                      {t("payments.noPayments")}
                    </TableCell>
                  </TableRow>
                )}
                {data?.payments.map((payment) => (
                  <TableRow key={payment.id} className="hover:bg-muted/30">
                    <TableCell>
                      <div className="font-medium">
                        {payment.appointment.customer_name || "—"}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {payment.appointment.phone}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="tabular-nums">{formatDate(payment.appointment.date)}</div>
                      <div className="text-xs text-muted-foreground tabular-nums">
                        {formatTime(payment.appointment.start_time)} · {payment.appointment.num_people} {t("tables.people")}
                      </div>
                    </TableCell>
                    <TableCell className="font-medium tabular-nums">
                      {payment.amount} {payment.currency}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className={STATUS_COLORS[payment.status] || ""}>
                        {t(`payments.status.${payment.status}`)}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <span className="text-sm text-muted-foreground">
                        {tCommon(`reservationStatus.${payment.appointment.status}`, payment.appointment.status)}
                      </span>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground tabular-nums">
                      {formatDate(payment.created_at)}
                    </TableCell>
                    <TableCell>
                      {payment.refund_eligible && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setRefundingPayment(payment)}
                        >
                          <RotateCcw className="h-3 w-3 mr-1" />
                          {t("payments.refund")}
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}

      {/* Pagination */}
      {data && data.pages > 1 && (
        <div className="flex items-center justify-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page === 1}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="text-sm text-muted-foreground">
            {page} / {data.pages}
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setPage((p) => Math.min(data.pages, p + 1))}
            disabled={page === data.pages}
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      )}

      {/* Refund confirmation dialog */}
      <Dialog open={!!refundingPayment} onOpenChange={(v) => !v && setRefundingPayment(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{t("payments.refundConfirmTitle")}</DialogTitle>
            <DialogDescription>
              {t("payments.refundConfirmDesc", {
                amount: refundingPayment?.amount,
                currency: refundingPayment?.currency,
                name: refundingPayment?.appointment.customer_name || refundingPayment?.appointment.phone,
              })}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2 pt-2">
            <Button
              onClick={() => refundingPayment && refundMutation.mutate(refundingPayment.appointment_id)}
              disabled={refundMutation.isPending}
            >
              {refundMutation.isPending ? (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              ) : (
                <RotateCcw className="h-4 w-4 mr-2" />
              )}
              {t("payments.confirmRefund")}
            </Button>
            <Button
              variant="outline"
              onClick={() => setRefundingPayment(null)}
              disabled={refundMutation.isPending}
            >
              {tCommon("cancel")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default PaymentsPage;
