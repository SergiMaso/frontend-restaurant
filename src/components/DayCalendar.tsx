import { useState, useRef, useEffect, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { useTranslation } from "react-i18next";
import { useLanguage } from "@/contexts/LanguageContext";
import { useRestaurant } from "@/contexts/RestaurantContext";
import { getAppointmentsQueryKey, useAppointmentsQuery } from "@/hooks/useAppointmentsQuery";
import { useTenantKey } from "@/hooks/useTenantKey";
import {
  Pencil,
  Trash2,
  User,
  UserCheck,
  XCircle,
  Phone,
  Users,
  Calendar as CalendarIcon,
  Clock,
  UtensilsCrossed,
  FileText,
  CreditCard,
  CheckCircle2,
  LogOut as LeaveIcon,
} from "lucide-react";
import { useIsMobile } from "@/hooks/use-mobile";
import { CustomerIdentifier } from "@/components/CustomerIdentifier";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { deleteAppointment, getTables, markAppointmentSeated, markAppointmentLeft, markAppointmentNoShow, markAppointmentPaid, getAppointmentPayment, type Appointment, type Table } from "@/services/api";
import { useRestaurantConfig } from "@/hooks/useRestaurantConfig";
import { toast } from "sonner";
import DeleteReservationDialog from "@/components/DeleteReservationDialog";

interface DayCalendarProps {
  selectedDate: Date;
  onDateChange: (date: Date) => void;
  onEdit?: (reservation: any) => void;
  isFullscreen?: boolean;
  // tableId is absent in capacity mode, where columns are areas rather than tables.
  onSlotClick?: (time: string, tableId?: number) => void;
}

const timeSlots = Array.from({ length: 49 }, (_, i) => {
  const totalMinutes = 12 * 60 + i * 15;
  const hour = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  if (hour === 24 && minutes === 0) {
    return "24:00";
  }

  return `${hour.toString().padStart(2, "0")}:${minutes.toString().padStart(2, "0")}`;
});

const MIN_MAJOR_ROW_HEIGHT_FULLSCREEN_PX = 12;
const MIN_MAJOR_ROW_HEIGHT_COMPACT_PX = 8;
const DEFAULT_MAJOR_ROW_HEIGHT_PX = 17;
const DEFAULT_TABLE_COLUMN_MIN_WIDTH_PX = 44.1;
const DENSE_TABLE_COLUMN_MIN_WIDTH_PX = 58.5;

const parseAsLocalTime = (timestamp: string): Date => {
  const withoutTz = timestamp.split('+')[0].split('Z')[0];
  return new Date(withoutTz);
};

const shouldShowTimeLabel = (time: string): boolean => {
  const [, minutes] = time.split(":");
  return minutes === "00" || minutes === "30";
};

const normalizeTableArea = (area?: Table["area"]): "inside" | "terrace" =>
  area === "terrace" ? "terrace" : "inside";

export const getCapacityScheduleAreas = (
  tables: Pick<Table, "area" | "capacity">[]
): ("inside" | "terrace")[] => {
  const capacities = { inside: 0, terrace: 0 };
  tables.forEach((table) => {
    capacities[normalizeTableArea(table.area)] += table.capacity || 0;
  });
  return (["inside", "terrace"] as const).filter((area) => capacities[area] > 0);
};

const getTableColumnMinWidthPx = (tableCount: number): number =>
  tableCount > 15 ? DENSE_TABLE_COLUMN_MIN_WIDTH_PX : DEFAULT_TABLE_COLUMN_MIN_WIDTH_PX;

// Pack time ranges into the fewest lanes that keep overlapping ones apart.
//
// Used by the capacity-mode schedule, where columns are areas rather than tables: five
// bookings at 13:00 in the dining room must sit side by side, not stacked on top of each
// other in a single column. Each booking takes the first lane whose previous booking has
// already finished, so the lane count is the busiest moment's concurrency and no more.
//
// Exported for its tests: this is ordinary interval scheduling and its edge — a booking
// starting exactly when another ends shares the lane rather than opening a new one — is
// worth pinning down.
export const packIntoLanes = (
  items: { id: number; startIndex: number; endIndex: number }[]
): Set<number>[] => {
  const lanes: { end: number; ids: Set<number> }[] = [];
  [...items]
    .sort((a, b) => a.startIndex - b.startIndex || a.endIndex - b.endIndex)
    .forEach((item) => {
      let lane = lanes.find((l) => l.end <= item.startIndex);
      if (!lane) {
        lane = { end: 0, ids: new Set<number>() };
        lanes.push(lane);
      }
      lane.ids.add(item.id);
      lane.end = item.endIndex;
    });
  return lanes.map((l) => l.ids);
};

// Keep the schedule grouped by area first, then cluster combinable tables together inside each area.
const orderTablesForSchedule = (tables: Table[]): Table[] => {
  const sortByTableNumber = (a: Table, b: Table) => a.table_number - b.table_number;
  const tablesByNumber = new Map(tables.map((table) => [table.table_number, table]));

  const orderAreaTables = (area: "inside" | "terrace"): Table[] => {
    const areaTables = tables
      .filter((table) => normalizeTableArea(table.area) === area)
      .sort(sortByTableNumber);

    const areaTableNumbers = new Set(areaTables.map((table) => table.table_number));
    const adjacency = new Map<number, Set<number>>();

    areaTables.forEach((table) => {
      adjacency.set(table.table_number, new Set<number>());
    });

    areaTables.forEach((table) => {
      (table.pairing || []).forEach((pairedTableNumber) => {
        if (!areaTableNumbers.has(pairedTableNumber)) return;

        adjacency.get(table.table_number)?.add(pairedTableNumber);
        adjacency.get(pairedTableNumber)?.add(table.table_number);
      });
    });

    const visited = new Set<number>();
    const orderedTables: Table[] = [];

    areaTables.forEach((table) => {
      if (visited.has(table.table_number)) return;

      const componentNumbers: number[] = [];
      const queue = [table.table_number];
      visited.add(table.table_number);

      while (queue.length > 0) {
        const currentTableNumber = queue.shift();
        if (currentTableNumber === undefined) continue;

        componentNumbers.push(currentTableNumber);

        const neighbors = Array.from(adjacency.get(currentTableNumber) || []).sort((a, b) => a - b);
        neighbors.forEach((neighborTableNumber) => {
          if (visited.has(neighborTableNumber)) return;
          visited.add(neighborTableNumber);
          queue.push(neighborTableNumber);
        });
      }

      componentNumbers
        .sort((a, b) => a - b)
        .forEach((tableNumber) => {
          const groupedTable = tablesByNumber.get(tableNumber);
          if (groupedTable) {
            orderedTables.push(groupedTable);
          }
        });
    });

    return orderedTables;
  };

  return [...orderAreaTables("inside"), ...orderAreaTables("terrace")];
};

const DayCalendar = ({ selectedDate, onDateChange, onEdit, isFullscreen = false, onSlotClick }: DayCalendarProps) => {
  const [selectedReservation, setSelectedReservation] = useState<any>(null);
  const [detailsDialogOpen, setDetailsDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [reopenDetailsAfterDeleteCancel, setReopenDetailsAfterDeleteCancel] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const hasAutoScrolledRef = useRef(false);
  const [isDragging, setIsDragging] = useState(false);
  const [startY, setStartY] = useState(0);
  const [scrollTop, setScrollTop] = useState(0);
  // Total body height. Rows are derived from this so the body fills the
  // visible area exactly — no leftover pixels at the bottom.
  const [bodyHeight, setBodyHeight] = useState(DEFAULT_MAJOR_ROW_HEIGHT_PX * 49);
  const [areaFilter, setAreaFilter] = useState<"all" | "inside" | "terrace">("all");
  const [occupiedOnly, setOccupiedOnly] = useState(false);
  const queryClient = useQueryClient();
  const { selectedRestaurant } = useRestaurant();
  const { t, i18n } = useTranslation("dashboard");
  const { t: tCommon } = useTranslation("common");
  const { dateLocale } = useLanguage();
  const appointmentsQueryKey = getAppointmentsQueryKey(selectedRestaurant?.id);

  const filterLabels = useMemo(() => {
    const lang = (i18n.language || "ca").slice(0, 2);
    if (lang === "es") {
      return { allAreas: "Todas", occupiedOnly: "Solo con reserva", noFilteredTables: "No hay reservas en este filtro.", resetFilters: "Mostrar todas las mesas" };
    }
    if (lang === "en") {
      return { allAreas: "All", occupiedOnly: "Booked only", noFilteredTables: "No reservations match this filter.", resetFilters: "Show all tables" };
    }
    if (lang === "it") {
      return { allAreas: "Tutte", occupiedOnly: "Solo prenotati", noFilteredTables: "Nessuna prenotazione con questo filtro.", resetFilters: "Mostra tutti i tavoli" };
    }
    return { allAreas: "Totes", occupiedOnly: "Només ocupades", noFilteredTables: "No hi ha reserves amb aquest filtre.", resetFilters: "Mostrar totes les taules" };
  }, [i18n.language]);

  // Drag-to-scroll functionality
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    const handleMouseDown = (e: MouseEvent) => {
      // Only start drag if not clicking on a reservation or other interactive element
      const target = e.target as HTMLElement;
      if (target.closest('.cursor-pointer') || target.closest('button')) return;

      setIsDragging(true);
      setStartY(e.pageY - container.offsetTop);
      setScrollTop(container.scrollTop);
      container.style.cursor = 'grabbing';
    };

    const handleMouseMove = (e: MouseEvent) => {
      if (!isDragging) return;
      e.preventDefault();
      const y = e.pageY - container.offsetTop;
      const walk = (y - startY) * 1.5; // Scroll speed multiplier
      container.scrollTop = scrollTop - walk;
    };

    const handleMouseUp = () => {
      setIsDragging(false);
      container.style.cursor = 'grab';
    };

    const handleMouseLeave = () => {
      setIsDragging(false);
      container.style.cursor = 'grab';
    };

    container.addEventListener('mousedown', handleMouseDown);
    container.addEventListener('mousemove', handleMouseMove);
    container.addEventListener('mouseup', handleMouseUp);
    container.addEventListener('mouseleave', handleMouseLeave);

    // Set initial cursor
    container.style.cursor = 'grab';

    return () => {
      container.removeEventListener('mousedown', handleMouseDown);
      container.removeEventListener('mousemove', handleMouseMove);
      container.removeEventListener('mouseup', handleMouseUp);
      container.removeEventListener('mouseleave', handleMouseLeave);
    };
  }, [isDragging, startY, scrollTop]);

  const tablesKey = useTenantKey(["tables"]);
  const customersKey = useTenantKey(["customers"]);
  const globalStatsKey = useTenantKey(["globalStats"]);
  const appointmentPaymentKey = useTenantKey(["appointment-payment", selectedReservation?.id]);

  const { data: tables, isLoading: tablesLoading } = useQuery({
    queryKey: tablesKey,
    queryFn: getTables,
  });

  const { data: allAppointments, isLoading: appointmentsLoading } = useAppointmentsQuery({
    refetchInterval: 30000,
  });

  const seatedMutation = useMutation({
    mutationFn: markAppointmentSeated,
    onSuccess: async (data) => {
      await queryClient.invalidateQueries({ queryKey: appointmentsQueryKey });
      await queryClient.refetchQueries({ queryKey: appointmentsQueryKey, exact: true });

      const delayMsg = data.delay_minutes
        ? ` (${data.delay_minutes > 0 ? '+' : ''}${data.delay_minutes} min)`
        : '';
      toast.success(`✅ ${t("calendar.seated")}${delayMsg}`);

      const appointments = queryClient.getQueryData<Appointment[]>(appointmentsQueryKey) || [];
      const updated = appointments.find((apt) => apt.id === selectedReservation?.id);
      if (updated) {
        setSelectedReservation(updated);
      }
    },
    onError: () => {
      toast.error(`❌ ${tCommon("error")}`);
    },
  });

  const leftMutation = useMutation({
    mutationFn: markAppointmentLeft,
    onSuccess: async (data) => {
      await queryClient.invalidateQueries({ queryKey: appointmentsQueryKey });
      await queryClient.refetchQueries({ queryKey: appointmentsQueryKey, exact: true });

      toast.success(`👋 ${t("calendar.left")} ${data.duration_minutes} min`);

      const appointments = queryClient.getQueryData<Appointment[]>(appointmentsQueryKey) || [];
      const updated = appointments.find((apt) => apt.id === selectedReservation?.id);
      if (updated) {
        setSelectedReservation(updated);
      }
    },
    onError: () => {
      toast.error(`❌ ${tCommon("error")}`);
    },
  });

  const noShowMutation = useMutation({
    mutationFn: markAppointmentNoShow,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: appointmentsQueryKey });
      queryClient.invalidateQueries({ queryKey: customersKey });
      queryClient.invalidateQueries({ queryKey: globalStatsKey });
      toast.success(`❌ ${t("calendar.noShowRegistered")}`);
      setDetailsDialogOpen(false);
    },
    onError: () => {
      toast.error(`❌ ${tCommon("error")}`);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: ({ id, refund }: { id: number; refund: boolean }) => deleteAppointment(id, refund),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: appointmentsQueryKey });
      await queryClient.refetchQueries({ queryKey: appointmentsQueryKey, exact: true });
      await queryClient.invalidateQueries({ queryKey: customersKey });
      await queryClient.invalidateQueries({ queryKey: globalStatsKey });
      toast.success(t("reservations.deleteSuccess"));
      setDeleteDialogOpen(false);
      setDetailsDialogOpen(false);
      setReopenDetailsAfterDeleteCancel(false);
      setSelectedReservation(null);
    },
    onError: (error: Error) => {
      toast.error(t("reservations.deleteError") + ": " + error.message);
    },
  });

  const handleSeated = () => {
    if (selectedReservation) {
      seatedMutation.mutate(selectedReservation.id);
    }
  };

  const handleLeft = () => {
    if (selectedReservation) {
      leftMutation.mutate(selectedReservation.id);
    }
  };

  const handleNoShow = () => {
    if (selectedReservation && window.confirm(t("calendar.confirmNoShow"))) {
      noShowMutation.mutate(selectedReservation.id);
    }
  };

  const { paymentEnabled } = useRestaurantConfig();
  // Same source as TablesList: the restaurant row, not /api/config. See the note
  // there — one source for the value, and no dependency on the admin-only endpoint.
  // selectedRestaurant is already in scope above.
  const tablesEnabled = selectedRestaurant?.tables_enabled ?? true;

  const { data: selectedPayment } = useQuery({
    queryKey: appointmentPaymentKey,
    queryFn: () => getAppointmentPayment(selectedReservation!.id),
    enabled: detailsDialogOpen && !!selectedReservation && paymentEnabled,
  });

  const markPaidMutation = useMutation({
    mutationFn: markAppointmentPaid,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: appointmentsQueryKey });
      toast.success(`✅ ${t("payments.markedAsPaid")}`);
      setDetailsDialogOpen(false);
    },
    // The backend's reason matters here: a 409 already_paid_online means the guest
    // paid by card while staff were taking the deposit in person — a double payment
    // staff have to refund. A bare "Error" hid that.
    onError: (error: Error) => {
      toast.error(`❌ ${error.message || tCommon("error")}`);
    },
  });

  const reservations = allAppointments?.filter((r) => {
    if (r.status !== 'confirmed' && r.status !== 'completed' && r.status !== 'pending_payment') return false;

    try {
      const reservationDate = parseISO(r.date);
      const selectedDateStr = format(selectedDate, "yyyy-MM-dd");
      const reservationDateStr = format(reservationDate, "yyyy-MM-dd");

      return reservationDateStr === selectedDateStr;
    } catch (e) {
      console.error("Error parsing date:", r.date, e);
      return false;
    }
  });

  const isLoading = tablesLoading || appointmentsLoading;
  // Skipped entirely in capacity mode: the clustering walks the pairing graph, and
  // there every seat pairs with every other one in its area — a hundred seats would be
  // ten thousand edges traversed on every render for columns that are never drawn.
  const orderedTables = tablesEnabled ? orderTablesForSchedule(tables || []) : [];

  // Adaptive grid density: attempt full-day fit while preserving readability.
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    const recomputeRowHeight = () => {
      // Skip recompute while the tab is hidden — clientHeight can be 0 or stale.
      if (typeof document !== "undefined" && document.hidden) return;
      const containerHeight = container.clientHeight;
      if (!containerHeight || containerHeight < 200) return;

      const headerHeight = headerRef.current?.getBoundingClientRect().height ?? 36;
      const availableHeight = containerHeight - headerHeight - 8;
      if (availableHeight <= 0) return;

      // Body fills the visible area exactly. No floor-based row size — slot
      // offsets are computed by distributing pixels evenly across all 49 slots,
      // so the body height matches the container down to the pixel.
      const minPerRow = isFullscreen ? MIN_MAJOR_ROW_HEIGHT_FULLSCREEN_PX : MIN_MAJOR_ROW_HEIGHT_COMPACT_PX;
      const minBody = timeSlots.length * minPerRow;
      setBodyHeight(Math.max(minBody, availableHeight));
    };

    recomputeRowHeight();

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(recomputeRowHeight);
      resizeObserver.observe(container);
      if (headerRef.current) {
        resizeObserver.observe(headerRef.current);
      }
    }

    window.addEventListener("resize", recomputeRowHeight);
    document.addEventListener("visibilitychange", recomputeRowHeight);

    return () => {
      window.removeEventListener("resize", recomputeRowHeight);
      document.removeEventListener("visibilitychange", recomputeRowHeight);
      resizeObserver?.disconnect();
    };
  }, [isFullscreen]);

  // Reset auto-scroll latch whenever the user picks a different date.
  useEffect(() => {
    hasAutoScrolledRef.current = false;
  }, [selectedDate]);

  const handleReservationClick = (reservation: any) => {
    setSelectedReservation(reservation);
    setDetailsDialogOpen(true);
  };

  const handleEdit = () => {
    setDetailsDialogOpen(false);
    if (onEdit && selectedReservation) {
      onEdit(selectedReservation);
    }
  };

  const handleDeleteClick = () => {
    if (!selectedReservation) return;
    setReopenDetailsAfterDeleteCancel(true);
    setDetailsDialogOpen(false);
    setDeleteDialogOpen(true);
  };

  const handleDeleteConfirm = (refund: boolean) => {
    if (!selectedReservation) return;
    deleteMutation.mutate({ id: selectedReservation.id, refund });
  };

  const handleDeleteCancel = () => {
    setDeleteDialogOpen(false);

    if (reopenDetailsAfterDeleteCancel && selectedReservation) {
      setDetailsDialogOpen(true);
    }

    setReopenDetailsAfterDeleteCancel(false);
  };

  const getStatusColor = (status: string, hasNotes: boolean = false, isSeated: boolean = false) => {
    if (status === "completed") {
      return "bg-green-500/90 hover:bg-green-600 border-green-400/20 text-white";
    }

    if (isSeated) {
      return "bg-red-500/90 hover:bg-red-600 border-red-400/20 text-white";
    }

    if (hasNotes) {
      return "bg-blue-400/90 hover:bg-blue-500 border-blue-300/20 text-white";
    }

    switch (status) {
      case "confirmed":
        return "bg-orange-500/90 hover:bg-orange-600 border-orange-400/20 text-white";
      case "pending_payment":
        return "bg-gray-300/90 hover:bg-gray-400 border-gray-200/20 text-gray-700";
      case "cancelled":
        return "bg-destructive/90 hover:bg-destructive border-destructive/20 text-destructive-foreground";
      default:
        return "bg-muted hover:bg-muted/80 border-border text-foreground";
    }
  };

  const getReservationRowSpan = (reservation: any) => {
    try {
      const start = parseAsLocalTime(reservation.start_time);
      const end = parseAsLocalTime(reservation.end_time);
      const durationMinutes = (end.getTime() - start.getTime()) / 60000;
      const durationSlots = Math.ceil(durationMinutes / 15);
      return durationSlots;
    } catch (e) {
      console.error("Error calculating rowspan:", reservation.start_time, reservation.end_time, e);
      return 4;
    }
  };

  // Single source of truth: slotOffsets[i] is the cumulative top px of slot i.
  // Pixels are distributed evenly across all 49 slots so slotOffsets[49] === bodyHeight,
  // i.e. the body fills the visible area exactly with no leftover white space.
  const slotOffsets = useMemo(() => {
    const offsets: number[] = [];
    for (let i = 0; i <= timeSlots.length; i++) {
      offsets.push(Math.round((bodyHeight * i) / timeSlots.length));
    }
    return offsets;
  }, [bodyHeight]);

  const totalBodyHeight = slotOffsets[timeSlots.length];

  // Scroll to current time once the schedule is laid out (today only).
  useEffect(() => {
    if (hasAutoScrolledRef.current) return;
    const container = scrollContainerRef.current;
    if (!container) return;
    const now = new Date();
    const todayStr = format(now, "yyyy-MM-dd");
    const selectedDateStr = format(selectedDate, "yyyy-MM-dd");
    if (todayStr !== selectedDateStr) return;
    const hour = now.getHours();
    if (hour < 12 || hour >= 24) return;
    const slotIndex = (hour - 12) * 4 + Math.floor(now.getMinutes() / 15);
    if (slotIndex < 0 || slotIndex >= slotOffsets.length) return;
    const targetTop = Math.max(0, slotOffsets[slotIndex] - 100);
    container.scrollTo({ top: targetTop, behavior: "auto" });
    hasAutoScrolledRef.current = true;
  }, [selectedDate, slotOffsets]);

  const getReservationSlotRange = (reservation: any): { startIndex: number; endIndex: number } | null => {
    try {
      // Round start time to the nearest 15-min slot (matches the previous
      // isReservationStart behavior — a reservation at 19:07 still shows at 19:00).
      const start = parseAsLocalTime(reservation.start_time);
      const startMinutesFromNoon = (start.getHours() - 12) * 60 + start.getMinutes();
      const startIndex = Math.round(startMinutesFromNoon / 15);
      const rowSpan = getReservationRowSpan(reservation);
      if (startIndex < 0 || startIndex >= timeSlots.length || rowSpan <= 0) return null;
      const endIndex = Math.min(startIndex + rowSpan, timeSlots.length);
      return { startIndex, endIndex };
    } catch (e) {
      console.error("Error computing reservation slot range:", reservation, e);
      return null;
    }
  };

  const getReservationTopPx = (reservation: any): number => {
    const range = getReservationSlotRange(reservation);
    return range ? slotOffsets[range.startIndex] : 0;
  };

  const getReservationHeightPx = (reservation: any): number => {
    const range = getReservationSlotRange(reservation);
    if (!range) {
      const perRow = bodyHeight / timeSlots.length;
      return getReservationRowSpan(reservation) * perRow;
    }
    return slotOffsets[range.endIndex] - slotOffsets[range.startIndex];
  };

  const getCurrentTimePosition = () => {
    const now = new Date();
    const selectedDateStr = format(selectedDate, "yyyy-MM-dd");
    const todayStr = format(now, "yyyy-MM-dd");

    if (selectedDateStr !== todayStr) return null;

    const currentHour = now.getHours();
    const currentMinute = now.getMinutes();

    if (currentHour < 12 || currentHour >= 24) return null;

    const slotIndex = (currentHour - 12) * 4 + Math.floor(currentMinute / 15);
    const minuteOffset = (currentMinute % 15) / 15;

    return slotIndex + minuteOffset;
  };

  const currentTimePosition = getCurrentTimePosition();

  const currentTimeTopPx = (() => {
    if (currentTimePosition === null) return null;
    const baseIndex = Math.floor(currentTimePosition);
    if (baseIndex < 0 || baseIndex >= timeSlots.length) return null;
    const fraction = currentTimePosition - baseIndex;
    const slotHeight = slotOffsets[baseIndex + 1] - slotOffsets[baseIndex];
    return slotOffsets[baseIndex] + fraction * slotHeight;
  })();

  const getReservationColorClass = (reservation: any) => {
    const isMultiTable = !!(reservation.table_ids && reservation.table_ids.length > 1);
    const hasNotes = !!reservation.notes;
    const isSeated = !!reservation.seated_at;
    if (isMultiTable) {
      if (reservation.status === 'completed') return 'bg-emerald-600/90 hover:bg-emerald-700 border-emerald-500/20 text-white';
      if (isSeated) return 'bg-red-700/90 hover:bg-red-800 border-red-600/20 text-white';
      if (reservation.status === 'cancelled') return 'bg-destructive/90 hover:bg-destructive border-destructive/20 text-destructive-foreground';
      if (reservation.status === 'pending_payment') return 'bg-gray-400/90 hover:bg-gray-500 border-gray-300/20 text-white';
      return hasNotes
        ? 'bg-blue-600/90 hover:bg-blue-700 border-blue-500/20 text-white'
        : 'bg-yellow-500/90 hover:bg-yellow-600 border-yellow-400/20 text-white';
    }
    return getStatusColor(reservation.status, hasNotes, isSeated);
  };

  // --- schedule columns ----------------------------------------------------
  //
  // With assigned tables it is one column per table, as it has always been. In capacity
  // mode the tables are one seat each and there may be a hundred of them, so a column
  // per table would be both unreadable and meaningless — the seats are an implementation
  // detail there. Reservations are packed into lanes per area instead: each booking
  // takes the first lane whose previous booking has already ended, which is the fewest
  // columns that still shows concurrent bookings side by side rather than stacked on top
  // of one another.
  type ScheduleColumn = {
    key: string;
    table?: Table;
    area?: string;
    reservationIds?: Set<number>;
  };

  const tableAreaById = new Map<number, string>((tables || []).map((t) => [t.id, t.area]));

  // The area a booking is actually in comes from the tables it holds; area_preference
  // may still say "auto", which is what the guest asked for and not where they ended up.
  const areaOfReservation = (r: Appointment): string => {
    const seated = (r.table_ids || []).find((id: number) => tableAreaById.has(id));
    if (seated !== undefined) return tableAreaById.get(seated)!;
    return r.area_preference && r.area_preference !== "auto" ? r.area_preference : "inside";
  };

  const buildAreaLanes = (): ScheduleColumn[] => {
    const columns: ScheduleColumn[] = [];
    getCapacityScheduleAreas(tables || []).forEach((area) => {
      const inArea = (reservations || [])
        .filter((r: Appointment) => areaOfReservation(r) === area)
        .map((r: Appointment) => ({ r, range: getReservationSlotRange(r) }))
        .filter((x) => x.range !== null);

      const lanes = packIntoLanes(
        inArea.map(({ r, range }) => ({
          id: r.id,
          startIndex: range!.startIndex,
          endIndex: range!.endIndex,
        }))
      );

      // An area with capacity but nothing booked still gets one lane, so it stays visible and
      // clickable on an empty day.
      if (lanes.length === 0) lanes.push(new Set<number>());

      lanes.forEach((ids, i) =>
        columns.push({ key: `${area}-${i}`, area, reservationIds: ids })
      );
    });
    return columns;
  };

  const isMobile = useIsMobile();

  const hasInsideTables = (tables || []).some((tb) => normalizeTableArea(tb.area) === "inside");
  const hasTerraceTables = (tables || []).some((tb) => normalizeTableArea(tb.area) === "terrace");
  const hasBothAreas = hasInsideTables && hasTerraceTables;

  const occupiedTableIdsInView = useMemo(() => {
    const ids = new Set<number>();
    (reservations || []).forEach((r: Appointment) => {
      (r.table_ids || []).forEach((id: number) => ids.add(id));
    });
    return ids;
  }, [reservations]);

  const rawScheduleColumns: ScheduleColumn[] = tablesEnabled
    ? orderedTables.map((table) => ({ key: `table-${table.id}`, table }))
    : buildAreaLanes();

  // Mobile-only column filters (desktop always shows the full untouched grid)
  const scheduleColumns: ScheduleColumn[] = isMobile
    ? rawScheduleColumns.filter((col) => {
        const colArea = col.table ? normalizeTableArea(col.table.area) : col.area;
        if (hasBothAreas && areaFilter !== "all" && colArea !== areaFilter) {
          return false;
        }
        if (tablesEnabled && occupiedOnly && col.table && !occupiedTableIdsInView.has(col.table.id)) {
          return false;
        }
        return true;
      })
    : rawScheduleColumns;

  // Widths follow the real column count. On mobile, guarantee touch-readable column widths (>= 74px).
  const baseColMinPx = getTableColumnMinWidthPx(scheduleColumns.length);
  const effectiveColMinPx = isMobile ? Math.max(baseColMinPx, 74) : baseColMinPx;
  const tableColumnMinWidth = `${effectiveColMinPx}px`;
  const wideScheduleMinWidth =
    isMobile || scheduleColumns.length > 15
      ? `${scheduleColumns.length * effectiveColMinPx + 48}px`
      : undefined;

  const gridTemplateColumns = `48px repeat(${scheduleColumns.length}, minmax(${tableColumnMinWidth}, 1fr))`;

  return (
    <div className="space-y-4">
      {isLoading ? (
        <div className="text-center py-8 text-muted-foreground">{tCommon("loading")}</div>
      ) : (tables || []).length === 0 ? (
        <div className="text-center py-8 text-muted-foreground">
          {t("tables.noTables")}
        </div>
      ) : (
        <>
        {/* Mobile-only quick schedule filters (Area · Booked only) */}
        {(hasBothAreas || tablesEnabled) && (
          <div className="md:hidden flex flex-wrap items-center gap-2 px-0.5">
            {hasBothAreas && (
              <div className="inline-flex items-center rounded-xl bg-muted/70 p-0.5 border border-border/60">
                {(
                  [
                    { id: "all", label: filterLabels.allAreas },
                    { id: "inside", label: t("reservations.areaInside") },
                    { id: "terrace", label: t("reservations.areaTerrace") },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setAreaFilter(opt.id)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-lg transition-colors ${
                      areaFilter === opt.id
                        ? "bg-primary text-primary-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}

            {tablesEnabled && (
              <button
                type="button"
                onClick={() => setOccupiedOnly((prev) => !prev)}
                className={`px-3 py-1.5 text-xs font-medium rounded-xl border transition-colors ${
                  occupiedOnly
                    ? "bg-primary/15 border-primary text-primary"
                    : "bg-card border-border/70 text-muted-foreground hover:text-foreground"
                }`}
              >
                {filterLabels.occupiedOnly}
                {occupiedOnly && ` (${scheduleColumns.length})`}
              </button>
            )}
          </div>
        )}

        <div className="flex gap-3 px-1 py-1 text-[11px] text-muted-foreground flex-wrap">
          <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-orange-500 inline-block" /><span className="w-2.5 h-2.5 rounded-sm bg-yellow-500 inline-block" />{tCommon("reservationStatus.confirmed")}</span>
          <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-blue-400 inline-block" /><span className="w-2.5 h-2.5 rounded-sm bg-blue-600 inline-block" />{tCommon("notes")}</span>
          <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-red-500 inline-block" /><span className="w-2.5 h-2.5 rounded-sm bg-red-700 inline-block" />{t("calendar.seated")}</span>
          <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-green-500 inline-block" /><span className="w-2.5 h-2.5 rounded-sm bg-emerald-600 inline-block" />{tCommon("reservationStatus.completed")}</span>
          {paymentEnabled && <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-gray-300 inline-block" /><span className="w-2.5 h-2.5 rounded-sm bg-gray-400 inline-block" />{tCommon("reservationStatus.pending_payment")}</span>}
        </div>
        {scheduleColumns.length === 0 ? (
          <div className="border border-border/50 rounded-xl bg-card py-12 px-4 text-center space-y-3">
            <p className="text-sm text-muted-foreground">{filterLabels.noFilteredTables}</p>
            <Button
              variant="outline"
              size="sm"
              className="rounded-xl"
              onClick={() => {
                setOccupiedOnly(false);
                setAreaFilter("all");
              }}
            >
              {filterLabels.resetFilters}
            </Button>
          </div>
        ) : (
        <div className="border border-border/50 rounded-lg overflow-hidden bg-card relative" style={{ height: isFullscreen ? 'calc(100vh - 120px)' : '70vh' }}>
          <div ref={scrollContainerRef} className="overflow-auto relative h-full">
            <div style={{ minWidth: wideScheduleMinWidth }}>
              {/* Header */}
              <div
                ref={headerRef}
                className="sticky top-0 z-20 bg-muted/95 backdrop-blur-sm grid border-b border-border/50"
                style={{ gridTemplateColumns }}
              >
                <div className="px-1 py-1.5 text-[10px] font-semibold border-r border-border/50 sticky left-0 bg-muted/95 backdrop-blur-sm z-30 text-center">
                  {tCommon("time")}
                </div>
                {scheduleColumns.map((column) => {
                  const table = column.table;
                  const isTerrace = (table ? table.area : column.area) === "terrace";
                  const isDisabledTable = table?.status === "unavailable";
                  const tableSymbol = isDisabledTable
                    ? (isTerrace ? "🚫☀" : "🚫T")
                    : (isTerrace ? "☀" : "T");

                  return (
                    <div
                      key={column.key}
                      className={`px-1 py-1.5 text-[10px] font-semibold text-center border-r ${
                        isDisabledTable
                          ? "border-rose-300/90 bg-rose-100/90 text-rose-900 dark:border-rose-800/60 dark:bg-rose-950/60 dark:text-rose-200"
                          : isTerrace
                          ? "border-amber-200/80 bg-amber-100/90 text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/50 dark:text-amber-200"
                          : "border-border/50 bg-muted/95"
                      }`}
                    >
                      <div>
                        {table
                          ? `${tableSymbol}${table.table_number}`
                          : isTerrace
                            ? t("reservations.areaTerrace")
                            : t("reservations.areaInside")}
                      </div>
                      <div className={`text-[9px] font-normal ${
                        isDisabledTable
                          ? "text-rose-700 dark:text-rose-300"
                          : isTerrace
                            ? "text-amber-700 dark:text-amber-400"
                            : "text-muted-foreground"
                      }`}>
                        {table ? `${table.capacity}p` : "\u00a0"}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Body — single source of truth: slotOffsets drives both grid lines and reservation cards */}
              <div
                className="grid relative"
                style={{ gridTemplateColumns, height: `${totalBodyHeight}px` }}
              >
                {/* Time column (sticky-left). Major slot labels centered vertically inside their row. */}
                <div
                  className="sticky left-0 z-[15] bg-muted/95 backdrop-blur-sm border-r border-border/50 relative"
                  style={{ height: `${totalBodyHeight}px` }}
                >
                  {timeSlots.map((time, i) =>
                    shouldShowTimeLabel(time) ? (
                      <div
                        key={time}
                        className="absolute left-0 right-0 px-1 text-[9px] font-medium flex items-center justify-center"
                        style={{ top: `${slotOffsets[i]}px`, height: `${slotOffsets[i + 1] - slotOffsets[i]}px` }}
                      >
                        {time}
                      </div>
                    ) : null
                  )}
                </div>

                {/* Per-table columns */}
                {scheduleColumns.map((column) => {
                  const table = column.table;
                  // A table column holds whatever is seated at that table; a lane holds
                  // the bookings the packing above assigned to it.
                  const tableReservations = table
                    ? (reservations || []).filter(
                        (r) => r.table_ids && Array.isArray(r.table_ids) && r.table_ids.includes(table.id)
                      )
                    : (reservations || []).filter((r) => column.reservationIds?.has(r.id));

                  const coveredSlots = new Set<number>();
                  tableReservations.forEach((r) => {
                    const range = getReservationSlotRange(r);
                    if (!range) return;
                    for (let i = range.startIndex; i < range.endIndex; i++) {
                      coveredSlots.add(i);
                    }
                  });

                  return (
                    <div
                      key={column.key}
                      className="relative border-r border-border/50"
                      style={{ height: `${totalBodyHeight}px` }}
                    >
                      {/* Empty-slot click targets */}
                      {onSlotClick && timeSlots.map((time, i) => {
                        if (coveredSlots.has(i)) return null;
                        return (
                          <div
                            key={time}
                            className="absolute left-0 right-0 cursor-pointer hover:bg-primary/10"
                            style={{
                              top: `${slotOffsets[i]}px`,
                              height: `${slotOffsets[i + 1] - slotOffsets[i]}px`,
                            }}
                            onClick={() => onSlotClick(time, table?.id)}
                          />
                        );
                      })}

                      {/* Reservations */}
                      {tableReservations.map((reservation) => {
                        const range = getReservationSlotRange(reservation);
                        if (!range) return null;
                        const top = slotOffsets[range.startIndex];
                        const height = slotOffsets[range.endIndex] - slotOffsets[range.startIndex];
                        const colorClass = getReservationColorClass(reservation);
                        const isMultiTable = reservation.table_ids && reservation.table_ids.length > 1;

                        return (
                          <div
                            key={reservation.id}
                            className={`absolute left-0 right-0 m-0.5 px-1.5 py-0.5 rounded-md text-[11px] sm:text-[10px] cursor-pointer transition-all z-10 flex flex-col justify-center shadow-sm ${colorClass}`}
                            style={{
                              top: `${top}px`,
                              height: `${Math.max(4, height - 4)}px`,
                            }}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleReservationClick(reservation);
                            }}
                          >
                            <div className="font-semibold truncate text-[11px] sm:text-[10px] leading-tight">
                              {reservation.client_name}
                            </div>
                            <div className="text-[10px] sm:text-[9px] opacity-90 tabular-nums">
                              {reservation.num_people}p
                              {tablesEnabled && isMultiTable && (
                                <span className="ml-1 font-medium">· {reservation.table_ids.length}T</span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}

                {/* Body-level horizontal grid lines spanning all columns.
                    Solid for major (:00, :30) boundaries, dashed for minor (:15, :45). */}
                {timeSlots.map((time, i) => {
                  if (i === 0) return null;
                  const isMajor = shouldShowTimeLabel(time);
                  return (
                    <div
                      key={`gridline-${time}`}
                      className={`absolute left-0 right-0 pointer-events-none ${
                        isMajor
                          ? "border-t border-border/50"
                          : "border-t border-dashed border-border/30"
                      }`}
                      style={{ top: `${slotOffsets[i]}px`, height: 0 }}
                    />
                  );
                })}

                {/* Body-level current time line */}
                {currentTimeTopPx !== null && (
                  <div
                    className="absolute left-0 right-0 border-t-2 border-red-500 z-40 pointer-events-none"
                    style={{ top: `${currentTimeTopPx}px`, height: 0 }}
                  />
                )}
              </div>
            </div>
          </div>
        </div>
        )}
        </>
      )}

      {(() => {
        const detailsBody = selectedReservation ? (
          <div className="space-y-4">
            <div className="flex gap-2 flex-wrap">
              {selectedReservation.status === 'completed' && (
                <Badge className="bg-emerald-600 text-white border-emerald-500 gap-1">
                  <CheckCircle2 className="h-3 w-3" />
                  {tCommon("reservationStatus.completed")}
                </Badge>
              )}
              {selectedReservation.seated_at && (
                <Badge variant="success" className="gap-1 tabular-nums">
                  <UtensilsCrossed className="h-3 w-3" />
                  {format(parseAsLocalTime(selectedReservation.seated_at), "HH:mm")}
                  {selectedReservation.delay_minutes ? (
                    <span className="ml-0.5">
                      ({selectedReservation.delay_minutes > 0 ? '+' : ''}{selectedReservation.delay_minutes}m)
                    </span>
                  ) : null}
                </Badge>
              )}
              {selectedReservation.left_at && (
                <Badge variant="secondary" className="gap-1 tabular-nums">
                  <LeaveIcon className="h-3 w-3" />
                  {format(parseAsLocalTime(selectedReservation.left_at), "HH:mm")} ({selectedReservation.duration_minutes}m)
                </Badge>
              )}
              {selectedReservation.no_show && (
                <Badge variant="destructive" className="gap-1">
                  <XCircle className="h-3 w-3" />
                  {tCommon("reservationStatus.no_show")}
                </Badge>
              )}
              {paymentEnabled && selectedReservation.status === 'pending_payment' && (
                <Badge className="bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-900/30 dark:text-amber-200 gap-1">
                  <CreditCard className="h-3 w-3" />
                  {tCommon("reservationStatus.pending_payment")}
                </Badge>
              )}
              {paymentEnabled && selectedPayment?.status === 'completed' && (
                <Badge className="bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-900/30 dark:text-emerald-200 gap-1 tabular-nums">
                  <CreditCard className="h-3 w-3" />
                  {t("payments.status.completed")} · {selectedPayment.amount} {selectedPayment.currency}
                </Badge>
              )}
              {paymentEnabled && selectedPayment?.status === 'refunded' && (
                <Badge className="bg-blue-100 text-blue-800 border-blue-300 dark:bg-blue-900/30 dark:text-blue-200 gap-1">
                  <CreditCard className="h-3 w-3" />
                  {t("payments.status.refunded")}
                </Badge>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-sm">
              <div className="rounded-xl bg-muted/50 p-3 flex items-center gap-2.5">
                <Clock className="h-4 w-4 text-primary shrink-0" />
                <div>
                  <p className="text-[11px] text-muted-foreground">{tCommon("time")}</p>
                  <p className="font-semibold tabular-nums">{format(parseAsLocalTime(selectedReservation.start_time), "HH:mm")}</p>
                </div>
              </div>
              <div className="rounded-xl bg-muted/50 p-3 flex items-center gap-2.5">
                <Users className="h-4 w-4 text-primary shrink-0" />
                <div>
                  <p className="text-[11px] text-muted-foreground">{t("reservations.guests")}</p>
                  <p className="font-semibold tabular-nums">{selectedReservation.num_people}</p>
                </div>
              </div>
              <div className="rounded-xl bg-muted/50 p-3 flex items-center gap-2.5 col-span-2">
                <Phone className="h-4 w-4 text-primary shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] text-muted-foreground">{tCommon("phone")}</p>
                  <CustomerIdentifier phone={selectedReservation.phone} bsuid={(selectedReservation as any).bsuid} showIcon={false} />
                </div>
              </div>
              <div className="rounded-xl bg-muted/50 p-3 flex items-center gap-2.5">
                <CalendarIcon className="h-4 w-4 text-primary shrink-0" />
                <div className="min-w-0">
                  <p className="text-[11px] text-muted-foreground">{tCommon("date")}</p>
                  <p className="font-medium truncate">{format(parseISO(selectedReservation.date), "d MMM yyyy", { locale: dateLocale })}</p>
                </div>
              </div>
              <div className="rounded-xl bg-muted/50 p-3 flex items-center gap-2.5">
                <UtensilsCrossed className="h-4 w-4 text-primary shrink-0" />
                <div className="min-w-0">
                  <p className="text-[11px] text-muted-foreground">{t("reservations.table")}</p>
                  <p className="font-medium truncate">
                    {selectedReservation.table_numbers
                      ? (() => {
                          const parts = String(selectedReservation.table_numbers).split('+');
                          const label = parts.length > 4
                            ? `${parts.length} ${t("reservations.tables").toLowerCase()}`
                            : `${t("reservations.table")} ${selectedReservation.table_numbers}`;
                          return `${label}${selectedReservation.table_capacity > 0 ? ` (${selectedReservation.table_capacity})` : ''}`;
                        })()
                      : 'N/A'}
                  </p>
                </div>
              </div>
            </div>

            {selectedReservation.notes && (
              <div className="p-3 bg-blue-50 dark:bg-blue-950/30 rounded-xl border border-blue-200 dark:border-blue-800/70">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-blue-700 dark:text-blue-300">
                  <FileText className="h-3.5 w-3.5" />
                  <span>{tCommon("notes")}</span>
                </div>
                <p className="mt-1 text-sm whitespace-pre-wrap">{selectedReservation.notes}</p>
              </div>
            )}

            {paymentEnabled && selectedReservation.status === 'pending_payment' && (
              <div className="flex gap-2 pt-2 border-t">
                <Button
                  className="flex-1 h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white"
                  onClick={() => markPaidMutation.mutate(selectedReservation.id)}
                  disabled={markPaidMutation.isPending}
                >
                  <CreditCard className="h-4 w-4 mr-2" />
                  {t("payments.markAsPaid")}
                </Button>
              </div>
            )}

            {!selectedReservation.no_show && (
              <div className="flex gap-2 flex-wrap pt-2 border-t">
                {selectedReservation.status !== 'completed' && !selectedReservation.seated_at && (
                  <Button onClick={handleSeated} variant="default" className="flex-1 h-11 rounded-xl">
                    <User className="h-4 w-4 mr-2" />
                    {t("calendar.seated")}
                  </Button>
                )}

                {selectedReservation.status !== 'completed' && selectedReservation.seated_at && !selectedReservation.left_at && (
                  <Button onClick={handleLeft} variant="default" className="flex-1 h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white">
                    <UserCheck className="h-4 w-4 mr-2" />
                    {t("calendar.left")}
                  </Button>
                )}

                {(!selectedReservation.seated_at || selectedReservation.status === 'completed') && (
                  <Button onClick={handleNoShow} variant="outline" className="flex-1 h-11 rounded-xl text-destructive border-destructive/40 hover:bg-destructive/10">
                    <XCircle className="h-4 w-4 mr-2" />
                    {tCommon("reservationStatus.no_show")}
                  </Button>
                )}
              </div>
            )}

            <div className="flex gap-2 justify-between pt-3 border-t">
              <Button variant="ghost" onClick={handleDeleteClick} className="h-10 rounded-xl text-destructive hover:bg-destructive/10">
                <Trash2 className="h-4 w-4 mr-1.5" />
                {tCommon("delete")}
              </Button>
              <div className="flex gap-2 ml-auto">
                <Button variant="outline" onClick={() => setDetailsDialogOpen(false)} className="h-10 rounded-xl">
                  {tCommon("close")}
                </Button>
                <Button onClick={handleEdit} className="h-10 rounded-xl">
                  <Pencil className="h-4 w-4 mr-1.5" />
                  {tCommon("edit")}
                </Button>
              </div>
            </div>
          </div>
        ) : null;

        const detailsSubtitle = selectedReservation
          ? `${selectedReservation.client_name} · ${format(parseISO(selectedReservation.date), "d MMMM yyyy", { locale: dateLocale })}`
          : t("reservations.details");

        if (isMobile) {
          return (
            <Drawer open={detailsDialogOpen} onOpenChange={setDetailsDialogOpen}>
              <DrawerContent className="pb-safe max-h-[90dvh]">
                <DrawerHeader className="text-left pb-2">
                  <DrawerTitle className="font-display">{selectedReservation?.client_name || t("reservations.details")}</DrawerTitle>
                  <DrawerDescription>{detailsSubtitle}</DrawerDescription>
                </DrawerHeader>
                <div className="px-4 pb-6 overflow-y-auto">{detailsBody}</div>
              </DrawerContent>
            </Drawer>
          );
        }

        return (
          <Dialog open={detailsDialogOpen} onOpenChange={setDetailsDialogOpen}>
            <DialogContent className="max-w-md rounded-2xl">
              <DialogHeader>
                <DialogTitle className="font-display">{selectedReservation?.client_name || t("reservations.details")}</DialogTitle>
                <DialogDescription>{detailsSubtitle}</DialogDescription>
              </DialogHeader>
              {detailsBody}
            </DialogContent>
          </Dialog>
        );
      })()}

      <DeleteReservationDialog
        open={deleteDialogOpen}
        appointmentId={selectedReservation?.id ?? null}
        appointmentName={selectedReservation?.client_name}
        appointmentDate={selectedReservation?.date}
        appointmentTime={selectedReservation?.start_time}
        paymentEnabled={paymentEnabled}
        onConfirm={handleDeleteConfirm}
        onCancel={handleDeleteCancel}
        isDeleting={deleteMutation.isPending}
      />
    </div>
  );
};

export default DayCalendar;
