import { Suspense, lazy, useEffect, useMemo, useState } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { format, isSameDay, addDays, subDays } from "date-fns";
import { useTranslation } from "react-i18next";
import { useLanguage } from "@/contexts/LanguageContext";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { useTheme } from "@/hooks/useTheme";
import {
  Calendar as CalendarIcon,
  Users,
  UtensilsCrossed,
  Plus,
  Clock,
  FileImage,
  BarChart3,
  UserCog,
  Settings,
  LogOut,
  Key,
  WifiOff,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  X,
  CreditCard,
  ClipboardList,
  MoreHorizontal,
  Moon,
  Sun,
  ChevronDown,
  PanelLeftClose,
  PanelLeftOpen,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Calendar as DayPickerCalendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import ChangePasswordDialog from "@/components/ChangePasswordDialog";
import RestaurantSelector from "@/components/RestaurantSelector";
import LanguageSelector from "@/components/LanguageSelector";
import { useAppointmentsQuery } from "@/hooks/useAppointmentsQuery";
import { useRestaurantConfig } from "@/hooks/useRestaurantConfig";
import { useAuth } from "@/contexts/AuthContext";
import { useRestaurant } from "@/contexts/RestaurantContext";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";

const DayCalendar = lazy(() => import("@/components/DayCalendar"));
const OpeningHoursCalendar = lazy(() => import("@/components/OpeningHoursCalendar"));
const WeeklyScheduleManager = lazy(() => import("@/components/WeeklyScheduleManager"));
const TablesList = lazy(() => import("@/components/TablesList"));
const ReservationsList = lazy(() => import("@/components/ReservationsList"));
const CustomersList = lazy(() => import("@/components/CustomersList"));
const MediaManager = lazy(() => import("@/components/MediaManager"));
const StatsView = lazy(() => import("@/components/StatsView"));
const UserManagement = lazy(() => import("@/components/UserManagement"));
const ClientConfigManager = lazy(() => import("@/components/ClientConfigManager"));
const PaymentsPage = lazy(() => import("@/components/PaymentsPage"));
const ReservationDialog = lazy(() => import("@/components/ReservationDialog"));

type NavId =
  | "horario"
  | "reservations"
  | "tables"
  | "customers"
  | "calendario"
  | "media"
  | "stats"
  | "payments"
  | "users"
  | "config";

interface NavItem {
  id: NavId;
  label: string;
  icon: LucideIcon;
}

const Index = () => {
  const [selectedDate, setSelectedDate] = useState(new Date());
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [reservationDialogOpen, setReservationDialogOpen] = useState(false);
  const [editingReservation, setEditingReservation] = useState<any>(null);
  const [activeTab, setActiveTab] = useState<NavId>("horario");
  const [moreDrawerOpen, setMoreDrawerOpen] = useState(false);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [scheduleFullscreen, setScheduleFullscreen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem("reserbot-sidebar-collapsed");
      if (saved === "true") return true;
      if (saved === "false") return false;
    } catch {
      // ignore storage errors
    }
    // On landscape iPads / compact desktops (1024-1279px), default to icon rail for maximum table grid space
    return typeof window !== "undefined" && window.innerWidth >= 1024 && window.innerWidth < 1280;
  });
  const [weeklyOpen, setWeeklyOpen] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.innerWidth >= 768 : true
  );
  const [prefilledTime, setPrefilledTime] = useState<string | null>(null);

  const toggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("reserbot-sidebar-collapsed", String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };
  const [prefilledTableId, setPrefilledTableId] = useState<number | null>(null);

  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const isOnline = useOnlineStatus();
  const { theme, toggleTheme } = useTheme();
  const { user, logout } = useAuth();
  const { selectedRestaurant, loading: restaurantLoading, canSwitchRestaurant } = useRestaurant();
  const { t, i18n } = useTranslation("dashboard");
  const { t: tCommon } = useTranslation("common");
  const { dateLocale } = useLanguage();

  const moreLabel = useMemo(() => {
    const lang = (i18n.language || "ca").slice(0, 2);
    if (lang === "es") return "Más";
    if (lang === "en") return "More";
    if (lang === "it") return "Altro";
    return "Més";
  }, [i18n.language]);

  const restaurantName = selectedRestaurant?.name || tCommon("loading");
  const isOwnerOrAdmin = user?.role === "owner" || user?.role === "superadmin";

  const { paymentEnabled } = useRestaurantConfig();
  const { data: allAppointments } = useAppointmentsQuery();

  // Primary daily-service navigation (shown in mobile bottom bar & top sidebar group)
  const primaryNav: NavItem[] = useMemo(
    () => [
      { id: "horario", label: t("tabs.schedule"), icon: Clock },
      { id: "reservations", label: t("tabs.reservations"), icon: ClipboardList },
      { id: "tables", label: t("tabs.tables"), icon: UtensilsCrossed },
      { id: "customers", label: t("tabs.customers"), icon: Users },
    ],
    [t],
  );

  // Secondary management navigation (shown in desktop sidebar & mobile "More" drawer)
  // Note: "layout" (TableLayoutView) is intentionally hidden per product decision without deleting its code.
  const managementNav: NavItem[] = useMemo(() => {
    const items: NavItem[] = [
      { id: "calendario", label: t("tabs.calendar"), icon: CalendarIcon },
      { id: "stats", label: t("tabs.stats"), icon: BarChart3 },
      { id: "media", label: t("tabs.media"), icon: FileImage },
    ];
    if (isOwnerOrAdmin) {
      if (paymentEnabled) {
        items.push({ id: "payments", label: t("tabs.payments"), icon: CreditCard });
      }
      items.push(
        { id: "users", label: t("tabs.users"), icon: UserCog },
        { id: "config", label: t("tabs.config"), icon: Settings },
      );
    }
    return items;
  }, [t, isOwnerOrAdmin, paymentEnabled]);

  const isManagementActive = managementNav.some((item) => item.id === activeTab);
  const currentNavLabel =
    [...primaryNav, ...managementNav].find((n) => n.id === activeTab)?.label || "";

  const lazyContentFallback = (
    <div className="space-y-4 py-4">
      <Skeleton className="h-10 w-56 rounded-xl" />
      <Skeleton className="h-[420px] w-full rounded-2xl" />
    </div>
  );

  const handleLogout = async () => {
    await logout();
  };

  const openNewReservation = (time: string | null = null, tableId: number | null = null) => {
    setEditingReservation(null);
    setPrefilledTime(time);
    setPrefilledTableId(tableId);
    setReservationDialogOpen(true);
  };

  const getInitials = (name: string) =>
    name
      .split(" ")
      .map((word) => word[0])
      .join("")
      .toUpperCase()
      .substring(0, 2);

  const getRoleLabel = (role: string | undefined) => {
    if (!role) return "";
    return tCommon(`roles.${role}`);
  };

  // Handle Stripe Connect onboarding redirect
  useEffect(() => {
    const stripe = searchParams.get("stripe");
    if (!stripe) return;
    if (stripe === "success") {
      setActiveTab("config");
      toast.success(t("payments.stripeConnect.connected"), {
        description: t("payments.stripeConnect.connectSuccess"),
      });
    } else if (stripe === "refresh") {
      setActiveTab("config");
      toast.info(t("payments.stripeConnect.onboardingIncomplete"), {
        description: t("payments.stripeConnect.continueOnboarding"),
      });
    }
    navigate("/", { replace: true });
  }, [navigate, searchParams, t]);

  const dayStats = useMemo(() => {
    const matching = (allAppointments || []).filter((apt: any) => {
      if (apt.status !== "confirmed" && apt.status !== "completed" && apt.status !== "pending_payment") {
        return false;
      }
      try {
        return isSameDay(new Date(apt.date), selectedDate);
      } catch {
        return false;
      }
    });
    const guests = matching.reduce((sum: number, apt: any) => sum + (Number(apt.num_people) || 0), 0);
    return { count: matching.length, guests };
  }, [allAppointments, selectedDate]);

  const isToday = isSameDay(selectedDate, new Date());

  if (restaurantLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="text-center space-y-3">
          <div className="animate-spin rounded-full h-10 w-10 border-2 border-primary border-t-transparent mx-auto" />
          <p className="text-sm text-muted-foreground">{tCommon("loading")}</p>
        </div>
      </div>
    );
  }

  const renderDateToolbar = (showFullscreen: boolean) => (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      {/* Date navigator + clickable popover calendar */}
      <div className="flex items-center justify-between sm:justify-start gap-2">
        <div className="inline-flex items-center rounded-xl border border-border bg-muted/40 p-1">
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 rounded-lg"
            onClick={() => setSelectedDate(subDays(selectedDate, 1))}
            aria-label="Previous day"
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>

          <Popover open={datePickerOpen} onOpenChange={setDatePickerOpen}>
            <PopoverTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 px-2.5 sm:px-3 font-display font-semibold capitalize text-sm gap-1.5 rounded-lg"
              >
                <CalendarIcon className="h-3.5 w-3.5 text-primary shrink-0" />
                <span className="truncate max-w-[160px] sm:max-w-none">
                  {format(selectedDate, "EEE, d MMM", { locale: dateLocale })}
                </span>
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0" align="start">
              <DayPickerCalendar
                mode="single"
                selected={selectedDate}
                onSelect={(d) => {
                  if (d) {
                    setSelectedDate(d);
                    setDatePickerOpen(false);
                  }
                }}
                locale={dateLocale}
                initialFocus
              />
            </PopoverContent>
          </Popover>

          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 rounded-lg"
            onClick={() => setSelectedDate(addDays(selectedDate, 1))}
            aria-label="Next day"
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>

        <Button
          variant={isToday ? "secondary" : "outline"}
          size="sm"
          className="h-9 rounded-xl px-3 text-xs font-medium"
          onClick={() => setSelectedDate(new Date())}
        >
          {t("calendar.today")}
        </Button>
      </div>

      {/* KPIs + Desktop actions */}
      <div className="flex items-center justify-between sm:justify-end gap-2.5">
        <div className="inline-flex items-center gap-2 rounded-xl bg-muted/60 px-3 py-1.5 text-xs font-medium tabular-nums">
          <span className="inline-flex items-center gap-1 text-foreground">
            <ClipboardList className="h-3.5 w-3.5 text-primary" />
            {dayStats.count}
          </span>
          <span className="text-border">·</span>
          <span className="inline-flex items-center gap-1 text-foreground">
            <Users className="h-3.5 w-3.5 text-primary" />
            {dayStats.guests} {t("tables.people")}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            size="sm"
            onClick={() => openNewReservation()}
            disabled={!isOnline}
            title={!isOnline ? t("offline.actionDisabled") : undefined}
            className="hidden sm:inline-flex h-9 rounded-xl shadow-sm"
          >
            <Plus className="h-4 w-4 mr-1.5" />
            {t("stats.newReservation")}
          </Button>
          {showFullscreen && (
            <Button
              variant="outline"
              size="icon"
              className="h-9 w-9 rounded-xl"
              onClick={() => setScheduleFullscreen(true)}
              title={t("layout.fullscreen")}
            >
              <Maximize2 className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-background flex flex-col lg:flex-row">
      {/* DESKTOP SIDEBAR (>= lg, collapsible to 68px icon rail) */}
      <aside
        className={`hidden lg:flex lg:flex-col lg:fixed lg:inset-y-0 bg-sidebar text-sidebar-foreground border-r border-sidebar-border z-30 transition-[width] duration-200 ${
          sidebarCollapsed ? "lg:w-[68px]" : "lg:w-64"
        }`}
      >
        {/* Brand */}
        <div
          className={`flex items-center h-16 border-b border-sidebar-border shrink-0 ${
            sidebarCollapsed ? "justify-center px-2" : "gap-2.5 px-4"
          }`}
        >
          <button
            type="button"
            onClick={sidebarCollapsed ? toggleSidebar : undefined}
            title={sidebarCollapsed ? restaurantName : undefined}
            className={`h-9 w-9 rounded-xl overflow-hidden bg-white/10 p-1 shrink-0 shadow-sm ${
              sidebarCollapsed ? "cursor-pointer hover:bg-white/15 transition-colors" : "cursor-default"
            }`}
          >
            <img src="/logo.svg" alt="ReserBot" className="h-full w-full object-contain" />
          </button>
          {!sidebarCollapsed && (
            <div className="min-w-0 flex-1">
              <h1 className="font-display text-base font-bold text-white truncate leading-tight">
                {restaurantName}
              </h1>
              <p className="text-[11px] text-sidebar-foreground/60 truncate">ReserBot</p>
            </div>
          )}
        </div>

        {/* Quick New Reservation CTA */}
        <div className={sidebarCollapsed ? "p-2.5 pb-1 shrink-0" : "p-4 pb-2 shrink-0"}>
          <Button
            onClick={() => openNewReservation()}
            disabled={!isOnline}
            title={sidebarCollapsed ? t("stats.newReservation") : undefined}
            aria-label={t("stats.newReservation")}
            className={`h-10 rounded-xl bg-gradient-to-r from-primary to-accent text-white hover:opacity-95 shadow-elegant font-medium ${
              sidebarCollapsed ? "w-full px-0 justify-center" : "w-full"
            }`}
          >
            <Plus className={sidebarCollapsed ? "h-5 w-5" : "h-4 w-4 mr-2"} />
            {!sidebarCollapsed && t("stats.newReservation")}
          </Button>
        </div>

        {/* Sidebar navigation */}
        <nav className={`flex-1 overflow-y-auto py-3 space-y-5 ${sidebarCollapsed ? "px-2" : "px-3"}`}>
          <div className="space-y-1">
            {primaryNav.map(({ id, label, icon: Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  title={sidebarCollapsed ? label : undefined}
                  aria-label={label}
                  className={`w-full flex items-center rounded-xl text-sm font-medium transition-all ${
                    sidebarCollapsed ? "justify-center h-10 px-0" : "gap-3 px-3 py-2.5"
                  } ${
                    active
                      ? "bg-sidebar-primary text-sidebar-primary-foreground shadow-sm"
                      : "text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {!sidebarCollapsed && <span className="truncate">{label}</span>}
                </button>
              );
            })}
          </div>

          <div className="pt-3 border-t border-sidebar-border space-y-1">
            {managementNav.map(({ id, label, icon: Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  title={sidebarCollapsed ? label : undefined}
                  aria-label={label}
                  className={`w-full flex items-center rounded-xl text-sm font-medium transition-all ${
                    sidebarCollapsed ? "justify-center h-10 px-0" : "gap-3 px-3 py-2.5"
                  } ${
                    active
                      ? "bg-sidebar-primary text-sidebar-primary-foreground shadow-sm"
                      : "text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {!sidebarCollapsed && <span className="truncate">{label}</span>}
                </button>
              );
            })}
          </div>
        </nav>

        {/* Sidebar footer user summary */}
        <div className={`border-t border-sidebar-border shrink-0 ${sidebarCollapsed ? "p-2" : "p-3"}`}>
          {sidebarCollapsed ? (
            <div className="flex flex-col items-center">
              <Button
                variant="ghost"
                size="icon"
                onClick={handleLogout}
                title={t("userMenu.logout")}
                className="h-10 w-10 rounded-xl text-sidebar-foreground/75 hover:text-white hover:bg-sidebar-accent"
              >
                <LogOut className="h-4 w-4" />
              </Button>
            </div>
          ) : (
            <div className="flex items-center gap-2.5 px-2 py-1.5 rounded-xl bg-sidebar-accent/60">
              <Avatar className="h-8 w-8 shrink-0">
                <AvatarFallback className="bg-primary text-primary-foreground text-xs font-semibold">
                  {user ? getInitials(user.full_name) : "U"}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-white truncate">{user?.full_name}</p>
                <p className="text-[11px] text-sidebar-foreground/60 truncate capitalize">
                  {getRoleLabel(user?.role)}
                </p>
              </div>
              <Button
                variant="ghost"
                size="icon"
                onClick={handleLogout}
                title={t("userMenu.logout")}
                className="h-8 w-8 rounded-lg text-sidebar-foreground/70 hover:text-white hover:bg-sidebar-accent"
              >
                <LogOut className="h-4 w-4" />
              </Button>
            </div>
          )}
        </div>
      </aside>

      {/* MAIN COLUMN */}
      <div
        className={`flex-1 flex flex-col min-w-0 transition-[padding] duration-200 ${
          sidebarCollapsed ? "lg:pl-[68px]" : "lg:pl-64"
        }`}
      >
        {/* Offline Banner */}
        {!isOnline && (
          <div className="bg-amber-500 text-white px-4 py-2 text-xs sm:text-sm font-medium text-center flex items-center justify-center gap-2">
            <WifiOff className="h-4 w-4 shrink-0" />
            <span>{t("offline.banner")}</span>
          </div>
        )}

        {/* Sticky Compact Top Header */}
        <header className="sticky top-0 z-20 h-14 sm:h-16 border-b border-border/70 bg-background/85 backdrop-blur-xl px-3 sm:px-6 flex items-center justify-between gap-2">
          {/* Left: Brand on mobile, Sidebar Toggle + Section Title on desktop */}
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <Button
              variant="outline"
              size="icon"
              onClick={toggleSidebar}
              aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              title={sidebarCollapsed ? "Expandir menú" : "Minimitzar menú"}
              className="hidden lg:inline-flex h-10 w-10 rounded-xl border-border/80 bg-card hover:bg-muted text-foreground shadow-xs shrink-0"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="h-5 w-5" />
              ) : (
                <PanelLeftClose className="h-5 w-5" />
              )}
            </Button>
            <div className="lg:hidden h-8 w-8 rounded-lg overflow-hidden bg-card border border-border/60 p-0.5 shrink-0">
              <img src="/logo.svg" alt="ReserBot" className="h-full w-full object-contain" />
            </div>
            <div className="min-w-0">
              {canSwitchRestaurant ? (
                <h2 className="lg:hidden font-display text-base font-bold truncate leading-tight">
                  {currentNavLabel}
                </h2>
              ) : (
                <>
                  <h2 className="lg:hidden font-display text-base font-bold truncate leading-tight">
                    {restaurantName}
                  </h2>
                  <p className="lg:hidden text-[11px] text-muted-foreground leading-none truncate">
                    {currentNavLabel}
                  </p>
                </>
              )}
              <h2 className="hidden lg:block font-display text-lg font-bold tracking-tight">
                {currentNavLabel}
              </h2>
            </div>
          </div>

          {/* Right: Compact controls */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <RestaurantSelector />
            <div className="hidden sm:block">
              <LanguageSelector />
            </div>
            <Button
              variant="ghost"
              size="icon"
              onClick={toggleTheme}
              className="h-9 w-9 rounded-xl"
              aria-label="Toggle theme"
            >
              {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" className="relative h-9 w-9 rounded-full p-0">
                  <Avatar className="h-8 w-8">
                    <AvatarFallback className="bg-primary text-primary-foreground text-xs font-semibold">
                      {user ? getInitials(user.full_name) : "U"}
                    </AvatarFallback>
                  </Avatar>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel>
                  <div className="flex flex-col space-y-1">
                    <p className="text-sm font-medium leading-none">{user?.full_name}</p>
                    <p className="text-xs leading-none text-muted-foreground">{user?.email}</p>
                    <p className="text-xs leading-none text-muted-foreground capitalize">
                      {t("header.role")}: {getRoleLabel(user?.role)}
                    </p>
                  </div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() => setChangePasswordOpen(true)}
                  className="cursor-pointer"
                >
                  <Key className="mr-2 h-4 w-4" />
                  <span>{t("userMenu.changePassword")}</span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={handleLogout}
                  className="text-destructive cursor-pointer"
                >
                  <LogOut className="mr-2 h-4 w-4" />
                  <span>{t("userMenu.logout")}</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        {/* Main Scrollable Content Area */}
        <main className="flex-1 p-3 sm:p-5 lg:p-6 pb-24 lg:pb-8 max-w-[1600px] w-full mx-auto">
          {/* SCHEDULE VIEW */}
          {activeTab === "horario" && (
            <Card className="border-border/60 shadow-card rounded-2xl overflow-hidden">
              <CardHeader className="p-3 sm:p-5 pb-3 border-b border-border/50 bg-card">
                {renderDateToolbar(true)}
              </CardHeader>
              <CardContent className="p-2 sm:p-4">
                <Suspense fallback={lazyContentFallback}>
                  <DayCalendar
                    selectedDate={selectedDate}
                    onDateChange={setSelectedDate}
                    onSlotClick={(time, tableId) => openNewReservation(time, tableId ?? null)}
                    onEdit={(reservation) => {
                      setEditingReservation(reservation);
                      setReservationDialogOpen(true);
                    }}
                  />
                </Suspense>
              </CardContent>
            </Card>
          )}

          {/* RESERVATIONS LIST VIEW */}
          {activeTab === "reservations" && (
            <Card className="border-border/60 shadow-card rounded-2xl overflow-hidden">
              <CardHeader className="p-3 sm:p-5 pb-3 border-b border-border/50">
                {renderDateToolbar(false)}
              </CardHeader>
              <CardContent className="p-3 sm:p-5">
                <Suspense fallback={lazyContentFallback}>
                  <ReservationsList
                    selectedDate={selectedDate}
                    onEdit={(reservation) => {
                      setEditingReservation(reservation);
                      setReservationDialogOpen(true);
                    }}
                  />
                </Suspense>
              </CardContent>
            </Card>
          )}

          {/* TABLES VIEW */}
          {activeTab === "tables" && (
            <Card className="border-border/60 shadow-card rounded-2xl">
              <CardHeader className="p-4 sm:p-6 pb-3">
                <CardTitle>{t("tablesTab.title")}</CardTitle>
                <CardDescription>{t("tablesTab.description")}</CardDescription>
              </CardHeader>
              <CardContent className="p-4 sm:p-6 pt-2">
                <Suspense fallback={lazyContentFallback}>
                  <TablesList />
                </Suspense>
              </CardContent>
            </Card>
          )}

          {/* CUSTOMERS VIEW */}
          {activeTab === "customers" && (
            <Card className="border-border/60 shadow-card rounded-2xl">
              <CardHeader className="p-4 sm:p-6 pb-3">
                <CardTitle>{t("customersTab.title")}</CardTitle>
                <CardDescription>{t("customersTab.description")}</CardDescription>
              </CardHeader>
              <CardContent className="p-4 sm:p-6 pt-2">
                <Suspense fallback={lazyContentFallback}>
                  <CustomersList />
                </Suspense>
              </CardContent>
            </Card>
          )}

          {/* CALENDAR / SCHEDULE CONFIG VIEW */}
          {activeTab === "calendario" && (
            <div className="space-y-4">
              <Suspense fallback={lazyContentFallback}>
                <Card className="border-border/60 shadow-card rounded-2xl overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setWeeklyOpen((prev) => !prev)}
                    aria-expanded={weeklyOpen}
                    className="w-full flex items-center justify-between gap-3 p-4 sm:px-6 sm:py-4 text-left hover:bg-muted/30 transition-colors"
                  >
                    <CardTitle className="font-display text-base sm:text-lg">
                      {t("calendarTab.weeklyConfig")}
                    </CardTitle>
                    <ChevronDown
                      className={`h-4 w-4 text-muted-foreground transition-transform duration-200 shrink-0 ${
                        weeklyOpen ? "rotate-180" : ""
                      }`}
                    />
                  </button>
                  {weeklyOpen && (
                    <CardContent className="px-4 pb-4 sm:px-6 sm:pb-6 pt-0">
                      <WeeklyScheduleManager />
                    </CardContent>
                  )}
                </Card>

                <Card className="border-border/60 shadow-card rounded-2xl">
                  <CardHeader className="p-4 sm:p-6 pb-2 sm:pb-3">
                    <CardTitle className="font-display text-base sm:text-lg">
                      {t("calendarTab.calendarExceptions")}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="p-3 sm:p-6 pt-1">
                    <OpeningHoursCalendar
                      onViewDay={(date) => {
                        setSelectedDate(date);
                        setActiveTab("horario");
                      }}
                    />
                  </CardContent>
                </Card>
              </Suspense>
            </div>
          )}

          {/* MEDIA VIEW */}
          {activeTab === "media" && (
            <Card className="border-border/60 shadow-card rounded-2xl">
              <CardContent className="p-4 sm:p-6">
                <Suspense fallback={lazyContentFallback}>
                  <MediaManager />
                </Suspense>
              </CardContent>
            </Card>
          )}

          {/* STATS VIEW */}
          {activeTab === "stats" && (
            <Card className="border-border/60 shadow-card rounded-2xl">
              <CardHeader className="p-4 sm:p-6 pb-3">
                <CardTitle>{t("statsTab.title")}</CardTitle>
                <CardDescription>{t("statsTab.description")}</CardDescription>
              </CardHeader>
              <CardContent className="p-4 sm:p-6 pt-2">
                <Suspense fallback={lazyContentFallback}>
                  <StatsView />
                </Suspense>
              </CardContent>
            </Card>
          )}

          {/* OWNER / SUPERADMIN VIEWS */}
          {isOwnerOrAdmin && activeTab === "payments" && paymentEnabled && (
            <Card className="border-border/60 shadow-card rounded-2xl">
              <CardHeader className="p-4 sm:p-6 pb-3">
                <CardTitle>{t("paymentsTab.title")}</CardTitle>
                <CardDescription>{t("paymentsTab.description")}</CardDescription>
              </CardHeader>
              <CardContent className="p-4 sm:p-6 pt-2">
                <Suspense fallback={lazyContentFallback}>
                  <PaymentsPage />
                </Suspense>
              </CardContent>
            </Card>
          )}

          {isOwnerOrAdmin && activeTab === "users" && (
            <Suspense fallback={lazyContentFallback}>
              <UserManagement />
            </Suspense>
          )}

          {isOwnerOrAdmin && activeTab === "config" && (
            <Suspense fallback={lazyContentFallback}>
              <ClientConfigManager />
            </Suspense>
          )}
        </main>
      </div>

      {/* MOBILE FLOATING ACTION BUTTON (+) for 1-tap New Reservation */}
      {(activeTab === "horario" || activeTab === "reservations") && (
        <Button
          onClick={() => openNewReservation()}
          disabled={!isOnline}
          aria-label={t("stats.newReservation")}
          className="sm:hidden fixed right-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-30 h-14 w-14 rounded-2xl bg-gradient-to-br from-primary to-accent text-white shadow-xl shadow-primary/35 p-0 active:scale-95 transition-transform"
        >
          <Plus className="h-6 w-6" />
        </Button>
      )}

      {/* MOBILE BOTTOM NAVIGATION BAR (< lg) */}
      <nav
        aria-label="Primary navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 border-t border-border/80 bg-card/95 backdrop-blur-xl pb-safe shadow-[0_-4px_20px_-6px_rgba(0,0,0,0.12)]"
      >
        <div className="grid grid-cols-5 h-16 px-1">
          {primaryNav.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`flex flex-col items-center justify-center gap-1 rounded-xl transition-colors ${
                  active ? "text-primary" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <span
                  className={`flex items-center justify-center h-7 w-11 rounded-full transition-colors ${
                    active ? "bg-primary/15" : ""
                  }`}
                >
                  <Icon className="h-[18px] w-[18px]" />
                </span>
                <span className="text-[10px] font-medium truncate max-w-[64px] leading-none">
                  {label}
                </span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setMoreDrawerOpen(true)}
            className={`flex flex-col items-center justify-center gap-1 rounded-xl transition-colors ${
              isManagementActive ? "text-primary" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <span
              className={`flex items-center justify-center h-7 w-11 rounded-full transition-colors ${
                isManagementActive ? "bg-primary/15" : ""
              }`}
            >
              <MoreHorizontal className="h-[18px] w-[18px]" />
            </span>
            <span className="text-[10px] font-medium leading-none">{moreLabel}</span>
          </button>
        </div>
      </nav>

      {/* MOBILE "MORE" DRAWER (vaul) */}
      <Drawer open={moreDrawerOpen} onOpenChange={setMoreDrawerOpen}>
        <DrawerContent className="pb-safe">
          <DrawerHeader className="pb-2 text-left">
            <DrawerTitle className="font-display">{restaurantName}</DrawerTitle>
          </DrawerHeader>
          <div className="px-4 pb-6 space-y-4">
            <div className="grid grid-cols-2 gap-2.5">
              {managementNav.map(({ id, label, icon: Icon }) => {
                const active = activeTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setActiveTab(id);
                      setMoreDrawerOpen(false);
                    }}
                    className={`flex items-center gap-3 rounded-xl border p-3.5 text-left text-sm font-medium transition-all ${
                      active
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border bg-card text-foreground hover:border-primary/40"
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{label}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between gap-3 pt-3 border-t border-border">
              <LanguageSelector />
              <Button variant="outline" size="sm" onClick={toggleTheme} className="gap-2 rounded-xl">
                {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                {theme === "dark" ? "Light" : "Dark"}
              </Button>
            </div>
          </div>
        </DrawerContent>
      </Drawer>

      {/* DIALOGS */}
      <ChangePasswordDialog open={changePasswordOpen} onOpenChange={setChangePasswordOpen} />

      {reservationDialogOpen && (
        <Suspense fallback={null}>
          <ReservationDialog
            open={reservationDialogOpen}
            onOpenChange={(open) => {
              setReservationDialogOpen(open);
              if (!open) {
                setEditingReservation(null);
                setPrefilledTime(null);
                setPrefilledTableId(null);
              }
            }}
            reservation={editingReservation}
            defaultTime={prefilledTime}
            defaultTableId={prefilledTableId}
            defaultDate={selectedDate}
          />
        </Suspense>
      )}

      {/* Fullscreen Schedule Overlay */}
      {scheduleFullscreen && (
        <div className="fixed inset-0 z-50 bg-background flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 p-3 border-b border-border bg-card">
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-display font-bold capitalize truncate">
                {format(selectedDate, "EEEE, d MMMM yyyy", { locale: dateLocale })}
              </h2>
              <p className="text-xs text-muted-foreground hidden sm:block">
                {t("scheduleTab.fullscreenHint")}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                variant="outline"
                size="icon"
                className="h-8 w-8 rounded-lg"
                onClick={() => setSelectedDate(subDays(selectedDate, 1))}
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <Button
                variant={isToday ? "default" : "outline"}
                size="sm"
                className="h-8 rounded-lg"
                onClick={() => setSelectedDate(new Date())}
              >
                {t("calendar.today")}
              </Button>
              <Button
                variant="outline"
                size="icon"
                className="h-8 w-8 rounded-lg"
                onClick={() => setSelectedDate(addDays(selectedDate, 1))}
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
              <Button
                size="sm"
                className="h-8 rounded-lg"
                onClick={() => openNewReservation()}
                disabled={!isOnline}
              >
                <Plus className="h-4 w-4 sm:mr-1" />
                <span className="hidden sm:inline">{t("stats.newReservation")}</span>
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 rounded-lg"
                onClick={() => setScheduleFullscreen(false)}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          </div>

          <div className="flex-1 overflow-hidden p-2 sm:p-3">
            <Suspense fallback={lazyContentFallback}>
              <DayCalendar
                selectedDate={selectedDate}
                onDateChange={setSelectedDate}
                isFullscreen
                onSlotClick={(time, tableId) => openNewReservation(time, tableId ?? null)}
                onEdit={(reservation) => {
                  setEditingReservation(reservation);
                  setReservationDialogOpen(true);
                }}
              />
            </Suspense>
          </div>
        </div>
      )}
    </div>
  );
};

export default Index;
