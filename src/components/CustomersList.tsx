import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Users, PhoneCall, Calendar, MessageCircle, X, Search, Send, Edit, UtensilsCrossed, AlertCircle, MessageSquare } from "lucide-react";
import { CustomerIdentifier } from "@/components/CustomerIdentifier";
import { getCustomers, getConversations, sendMessage, type Conversation } from "@/services/api";
import { format, parseISO } from "date-fns";
import { useState, useMemo, useEffect, useRef } from "react";
import { toast } from "sonner";
import BroadcastManager from "@/components/BroadcastManager";
import EditCustomerDialog from "@/components/EditCustomerDialog";
import { useLanguage } from "@/contexts/LanguageContext";
import { useAppointmentsQuery } from "@/hooks/useAppointmentsQuery";
import { useTenantKey } from "@/hooks/useTenantKey";

const CustomersList = () => {
  const { t } = useTranslation("dashboard");
  const { t: tCommon } = useTranslation("common");
  const { dateLocale } = useLanguage();
  const queryClient = useQueryClient();
  const [selectedCustomer, setSelectedCustomer] = useState<string | null>(null);
  const [conversationsDialogOpen, setConversationsDialogOpen] = useState(false);
  const [broadcastDialogOpen, setBroadcastDialogOpen] = useState(false);
  const [editCustomerDialogOpen, setEditCustomerDialogOpen] = useState(false);
  const [customerToEdit, setCustomerToEdit] = useState<any>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [messageText, setMessageText] = useState("");
  const [sendingMessage, setSendingMessage] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const customersKey = useTenantKey(["customers"]);
  const conversationsKey = useTenantKey(["conversations", selectedCustomer]);

  const { data: customers, isLoading } = useQuery({
    queryKey: customersKey,
    queryFn: getCustomers,
  });

  const { data: allAppointments } = useAppointmentsQuery();

  // Calculate real visit counts from appointments (only past visits with actual completion)
  const realVisitCounts = useMemo(() => {
    if (!allAppointments) return new Map<string, number>();

    const today = new Date();
    today.setHours(23, 59, 59, 999);

    const counts = new Map<string, number>();

    allAppointments.forEach((apt: any) => {
      if (!apt.phone || apt.status === 'cancelled' || apt.no_show) return;

      const aptDate = parseISO(apt.date);
      if (aptDate > today) return; // Skip future appointments

      // Only count if left_at exists (customer finished their visit)
      if (apt.left_at) {
        counts.set(apt.phone, (counts.get(apt.phone) || 0) + 1);
      }
    });

    return counts;
  }, [allAppointments]);

  const { data: conversations, isLoading: conversationsLoading } = useQuery({
    queryKey: conversationsKey,
    queryFn: () => getConversations(selectedCustomer!),
    enabled: !!selectedCustomer && conversationsDialogOpen,
  });

  // Scroll automàtic cap a baix quan es carreguen les converses
  useEffect(() => {
    if (conversations && conversations.length > 0 && conversationsDialogOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [conversations, conversationsDialogOpen]);

  // Filtrar clients per telèfon o nom
  const filteredCustomers = useMemo(() => {
    if (!customers) return [];
    if (!searchQuery.trim()) return customers;

    const query = searchQuery.toLowerCase().trim();
    return customers.filter(
      (customer) =>
        customer.phone.includes(query) ||
        customer.name.toLowerCase().includes(query)
    );
  }, [customers, searchQuery]);

  // Comptar clients amb reserva avui
  const customersWithReservationToday = useMemo(() => {
    return filteredCustomers?.filter(c => c.has_reservation_today).length || 0;
  }, [filteredCustomers]);

  const handleViewConversations = (phone: string) => {
    setSelectedCustomer(phone);
    setConversationsDialogOpen(true);
  };

  const handleCloseDialog = () => {
    setConversationsDialogOpen(false);
    setSelectedCustomer(null);
    setMessageText("");
  };

  const handleSendMessage = async () => {
    if (!messageText.trim() || !selectedCustomer) return;

    setSendingMessage(true);
    try {
      await sendMessage({
        phone: selectedCustomer,
        message: messageText,
      });

      // Netejar l'input
      setMessageText("");

      // Refrescar converses
      queryClient.invalidateQueries({ queryKey: conversationsKey });

      // Fer scroll cap a baix després d'enviar
      setTimeout(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
      }, 100);

      toast.success(t("customers.messageSent"));
    } catch (error) {
      toast.error(t("customers.messageError"));
      console.error("Error sending message:", error);
    } finally {
      setSendingMessage(false);
    }
  };

  const handleEditCustomer = (customer: any) => {
    setCustomerToEdit(customer);
    setEditCustomerDialogOpen(true);
  };

  const getLanguageLabel = (lang: string) => {
    const languages: { [key: string]: string } = {
      'ca': '🌍 Català',
      'es': '🇪🇸 Español',
      'en': '🇬🇧 English',
      'fr': '🇫🇷 Français',
      'de': '🇩🇪 Deutsch',
      'it': '🇮🇹 Italiano',
      'pt': '🇵🇹 Português',
      'ru': '🇷🇺 Русский',
      'zh': '🇨🇳 中文',
      'ja': '🇯🇵 日本語',
      'ko': '🇰🇷 한국어',
      'ar': '🇸🇦 العربية',
    };
    
    return languages[lang] || `🌍 ${lang.toUpperCase()}`;
  };

  if (isLoading) {
    return <div className="text-center py-8 text-muted-foreground">{tCommon("loading")}</div>;
  }

  return (
    <div className="space-y-4">
      {/* Header amb botó de Broadcast */}
      <div className="flex items-center justify-between gap-4 flex-wrap">
        {/* Buscador */}
        <div className="relative flex-1 min-w-[250px]">
          <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            type="text"
            placeholder={t("customers.searchPlaceholder")}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-10"
          />
        </div>

        {/* Botó Missatge Difús */}
        <Button
          onClick={() => setBroadcastDialogOpen(true)}
          className="flex items-center gap-2"
        >
          <Send className="h-4 w-4" />
          {t("customers.broadcast")}
        </Button>
      </div>

      {/* Badge informatiu: clients amb reserva avui */}
      {customersWithReservationToday > 0 && (
        <div className="bg-green-50 dark:bg-green-950/20 border border-green-200 dark:border-green-800 rounded-lg p-3 flex items-center gap-2">
          <UtensilsCrossed className="h-5 w-5 text-green-600 dark:text-green-400" />
          <p className="text-sm font-medium text-green-700 dark:text-green-300">
            {t("customers.reservationToday", { count: customersWithReservationToday })}
          </p>
        </div>
      )}

      {/* Llista de clients */}
      {filteredCustomers?.map((customer) => (
        <div
          key={customer.phone}
          className={`p-4 rounded-2xl border bg-card hover:shadow-elegant transition-all duration-200 space-y-3 ${
            customer.has_reservation_today
              ? 'border-emerald-500/60 dark:border-emerald-600/60 shadow-sm'
              : 'border-border/70'
          }`}
        >
          {/* Capçalera: nom + telèfon a l'esquerra, comptador de visites a la dreta */}
          <div className="flex items-start justify-between gap-2.5">
            <div className="min-w-0 flex-1 space-y-1">
              <h3 className="font-display font-bold text-base sm:text-lg leading-tight truncate">
                {customer.name}
              </h3>
              <div className="text-xs sm:text-sm text-muted-foreground">
                <CustomerIdentifier phone={customer.phone} bsuid={customer.bsuid} />
              </div>
            </div>
            <Badge
              variant="outline"
              className="shrink-0 whitespace-nowrap flex items-center gap-1 tabular-nums text-xs"
            >
              <Users className="h-3 w-3 shrink-0" />
              {t("customers.visits", { count: realVisitCounts.get(customer.phone) || 0 })}
            </Badge>
          </div>

          {/* Badges (idioma, reserva avui, no-shows) i última visita */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="secondary" className="text-xs">
                {getLanguageLabel(customer.language)}
              </Badge>
              {customer.has_reservation_today && (
                <Badge
                  variant="outline"
                  className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 text-xs flex items-center gap-1"
                >
                  <UtensilsCrossed className="h-3 w-3 shrink-0" />
                  {t("customers.hasReservationToday")}
                </Badge>
              )}
              {customer.no_show_count > 0 && (
                <Badge
                  variant="outline"
                  className="bg-destructive/15 text-destructive border-destructive/30 text-xs flex items-center gap-1 tabular-nums"
                >
                  <AlertCircle className="h-3 w-3 shrink-0" />
                  {customer.no_show_count} no-show{customer.no_show_count > 1 ? 's' : ''}
                </Badge>
              )}
            </div>

            <div className="flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
              <Calendar className="h-3.5 w-3.5 shrink-0" />
              <span>
                {t("customers.lastVisit")}: {format(new Date(customer.last_visit), "d MMM yyyy", { locale: dateLocale })}
              </span>
            </div>
          </div>

          {/* Botons d'acció: xat ample + botó compacte d'editar */}
          <div className="flex items-center gap-2 pt-0.5">
            <Button
              variant="outline"
              size="sm"
              className="flex-1 h-10 rounded-xl"
              onClick={() => handleViewConversations(customer.phone)}
            >
              <MessageCircle className="h-4 w-4 mr-2 shrink-0" />
              <span className="truncate">{t("customers.viewConversations")}</span>
            </Button>
            <Button
              variant="outline"
              size="icon"
              className="h-10 w-10 sm:w-auto sm:px-3.5 rounded-xl shrink-0"
              onClick={() => handleEditCustomer(customer)}
              title={t("customers.edit")}
              aria-label={t("customers.edit")}
            >
              <Edit className="h-4 w-4 shrink-0" />
              <span className="hidden sm:inline ml-2 text-sm">{t("customers.edit")}</span>
            </Button>
          </div>
        </div>
      ))}

      {filteredCustomers?.length === 0 && searchQuery && (
        <div className="text-center py-12 text-muted-foreground">
          <p>{t("customers.noResultsFor", { query: searchQuery })}</p>
        </div>
      )}

      {filteredCustomers?.length === 0 && !searchQuery && (
        <div className="text-center py-12 text-muted-foreground">
          <p>{t("customers.noCustomers")}</p>
        </div>
      )}

      {/* Diàleg de converses estil WhatsApp (pantalla completa en mòbil, modal en desktop) */}
      {conversationsDialogOpen && (
        <div
          className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-0 sm:p-4"
          onClick={handleCloseDialog}
        >
          <div
            className="bg-card sm:border sm:border-border sm:rounded-2xl w-full sm:max-w-2xl h-[100dvh] sm:h-[640px] sm:max-h-[88vh] flex flex-col shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between px-4 py-3.5 border-b border-border bg-card shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="h-10 w-10 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
                  <MessageCircle className="h-5 w-5 text-primary" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-display text-base font-bold truncate">
                    {customers?.find(c => c.phone === selectedCustomer)?.name}
                  </h3>
                  <p className="text-xs text-muted-foreground truncate">{selectedCustomer}</p>
                </div>
              </div>
              <Button variant="ghost" size="icon" className="rounded-full shrink-0" onClick={handleCloseDialog}>
                <X className="h-5 w-5" />
              </Button>
            </div>

            {/* Missatges (client a l'esquerra, restaurant/bot a la dreta estil WhatsApp) */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-muted/20">
              {conversationsLoading ? (
                <div className="text-center py-8 text-muted-foreground">{tCommon("loading")}</div>
              ) : conversations && conversations.length > 0 ? (
                conversations.map((conv) => {
                  const isClient = conv.role === 'user';
                  return (
                    <div
                      key={conv.id}
                      className={`flex ${isClient ? 'justify-start' : 'justify-end'}`}
                    >
                      <div
                        className={`max-w-[82%] sm:max-w-[74%] rounded-2xl px-3.5 py-2.5 shadow-xs ${
                          isClient
                            ? 'bg-card border border-border/80 text-foreground rounded-bl-md'
                            : 'bg-primary text-primary-foreground rounded-br-md'
                        }`}
                      >
                        <p className="text-sm whitespace-pre-wrap break-words leading-relaxed">{conv.content}</p>
                        <p className="text-[11px] mt-1 opacity-75 flex items-center gap-1 tabular-nums">
                          {conv.channel === 'voice' ? (
                            <PhoneCall className="h-3 w-3" />
                          ) : (
                            <MessageSquare className="h-3 w-3" />
                          )}
                          {format(new Date(conv.created_at), "HH:mm · d MMM", { locale: dateLocale })}
                        </p>
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="text-center py-8 text-muted-foreground">
                  {t("customers.noConversations")}
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Input per enviar missatge */}
            <div className="p-3 sm:p-4 pb-safe border-t border-border bg-card shrink-0">
              <div className="flex gap-2">
                <Input
                  value={messageText}
                  onChange={(e) => setMessageText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSendMessage();
                    }
                  }}
                  placeholder={t("customers.writeMessage")}
                  disabled={sendingMessage}
                  className="flex-1 h-10 rounded-xl"
                />
                <Button
                  onClick={handleSendMessage}
                  disabled={sendingMessage || !messageText.trim()}
                  size="icon"
                  className="h-10 w-10 rounded-xl shrink-0"
                >
                  <Send className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Diàleg de Broadcast */}
      <Dialog open={broadcastDialogOpen} onOpenChange={setBroadcastDialogOpen}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Send className="h-5 w-5" />
              {t("customers.sendBroadcast")}
            </DialogTitle>
          </DialogHeader>
          <BroadcastManager />
        </DialogContent>
      </Dialog>

      {/* Diàleg d'Editar Client */}
      <EditCustomerDialog
        open={editCustomerDialogOpen}
        onOpenChange={setEditCustomerDialogOpen}
        customer={customerToEdit}
      />
    </div>
  );
};

export default CustomersList;
