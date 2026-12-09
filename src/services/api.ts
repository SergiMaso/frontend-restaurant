// API Service per connectar amb el backend
// Includes X-Restaurant-ID header for multi-tenant support

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5001';

// Helper to get restaurant ID header
function getRestaurantHeaders(): HeadersInit {
  const restaurantId = localStorage.getItem('selectedRestaurantId');
  const headers: HeadersInit = {};
  if (restaurantId) {
    headers['X-Restaurant-ID'] = restaurantId;
  }
  return headers;
}

async function getResponseErrorMessage(response: Response, fallback: string): Promise<string> {
  const rawBody = await response.text();

  if (!rawBody) {
    return response.status === 401 ? 'La sessió ha caducat. Torna a iniciar sessió.' : fallback;
  }

  try {
    const parsed = JSON.parse(rawBody);
    if (parsed && typeof parsed === 'object') {
      if (typeof parsed.error === 'string' && parsed.error.trim()) {
        return parsed.error;
      }
      if (typeof parsed.message === 'string' && parsed.message.trim()) {
        return parsed.message;
      }
    }
  } catch {
    // Fall back to handling plain-text or HTML responses below.
  }

  if (response.status === 401) {
    return 'La sessió ha caducat. Torna a iniciar sessió.';
  }

  const trimmedBody = rawBody.trim();
  return trimmedBody.startsWith('<') ? fallback : trimmedBody;
}

export interface Appointment {
  id: number;
  phone: string;
  client_name: string;
  date: string;
  start_time: string;
  end_time: string;
  num_people: number;
  status: string;
  table_number: number;
  table_numbers?: string;
  table_capacity: number;
  table_id?: number;
  table_ids?: number[];
  area_preference?: "auto" | "inside" | "terrace";
  manual_override?: boolean;
  notes?: string | null;
  created_at?: string;
  language?: string;
  /**
   * The CUSTOMER's current language, joined in by GET /api/appointments.
   * Distinct from `language` above, which is stored on the booking and can be
   * older than the customer's. ReservationDialog falls back to this when the
   * booking has no language of its own.
   */
  customer_language?: string;
  no_show?: boolean;
  seated_at?: string | null;
  left_at?: string | null;
  delay_minutes?: number | null;
  duration_minutes?: number | null;
}

export interface Table {
  id: number;
  table_number: number;
  capacity: number;
  status: string;
  pairing: number[];
  area?: "inside" | "terrace";
}

export interface CreateTableData {
  table_number: number;
  capacity: number;
  status?: string;
  pairing?: number[];
  area?: "inside" | "terrace";
}

export interface UpdateTableData {
  table_number?: number;
  capacity?: number;
  status?: string;
  pairing?: number[] | null;
  area?: "inside" | "terrace";
}

export interface CreateAppointmentData {
  phone: string;
  client_name: string;
  date: string;
  time: string;
  num_people: number;
  duration_hours?: number;
  area_preference?: "auto" | "inside" | "terrace";
  table_id?: number;
  table_ids?: number[];
  language?: string;
  notes?: string | null;
  /** Staff ticked "ask for a deposit". Overrides the day's rules and min_people. */
  send_payment_link?: boolean;
  /** Per person. Pre-filled from the day's rules, then whatever staff types. */
  deposit_amount_per_person?: number;
}

export interface UpdateAppointmentData {
  date?: string;
  time?: string;
  num_people?: number;
  table_id?: number;
  table_ids?: number[];
  area_preference?: "auto" | "inside" | "terrace";
}

/** Summary payload returned by POST/PUT /api/appointments (not a full Appointment record). */
export interface AppointmentMutationResult {
  appointment_id: number;
  table_ids: number[];
  manual_override: boolean;
  message?: string;
  /** Present when a deposit was requested and created. */
  requires_payment?: boolean;
  checkout_url?: string;
  payment_short_url?: string;
  payment_amount?: number;
  payment_currency?: string;
  payment_expiry_minutes?: number;
  /** False when the link exists but the WhatsApp message did not go out. */
  payment_link_sent?: boolean;
  /**
   * The booking WAS created; only the deposit failed. Comes back with a 201, not an
   * error status, so staff are never left thinking the reservation did not save.
   */
  payment_error?: string;
}

export interface PaymentTerms {
  /** False when the restaurant has no Stripe set up — hide the deposit controls. */
  payments_available: boolean;
  /** True when the day's own rules would charge this party automatically. */
  would_apply?: boolean;
  amount_per_person?: number | null;
  min_people?: number;
  currency?: string;
  /** The rules could not be resolved; the dialog opens but cannot suggest a figure. */
  terms_unavailable?: boolean;
}

/** What the day's rules would charge, for pre-filling the deposit box. */
export interface DaySittings {
  mode: string;
  slots: string[];
}

export async function getTimeSlots(date: string): Promise<DaySittings> {
  const params = new URLSearchParams({ date });
  const response = await fetch(`${API_URL}/api/time-slots?${params}`, {
    headers: { ...getRestaurantHeaders() },
    credentials: 'include',
  });
  if (!response.ok) {
    // Never block the dialog: the caller falls back to the list it builds itself.
    return { mode: 'interval', slots: [] };
  }
  return response.json();
}

export interface SlotCapacity {
  applies: boolean;
  bookable?: boolean;
  sittings?: string[];
  snapped_from?: string | null;
  unavailable?: boolean;
  overflow?: boolean;
  over_by?: number | null;
  would_exceed?: boolean;
  assigned?: string | null;
  how?: string;
  cap?: number | null;
  taken?: number;
  remaining?: number | null;
}

export async function getSlotCapacity(
  date: string, time: string, numPeople: number, excludeAppointmentId?: number,
  walkIn?: boolean, durationMinutes?: number,
): Promise<SlotCapacity> {
  const params = new URLSearchParams({ date, time, num_people: String(numPeople) });
  // The length this booking will actually be saved with. The save honours it, so a
  // preview using the restaurant's default disagrees for any booking that sets its own.
  if (durationMinutes && durationMinutes > 0) {
    params.set('duration_minutes', String(durationMinutes));
  }
  // A walk-in is moved onto a real sitting when it is saved, so the answer has to be
  // about that sitting rather than about the clock time nobody will store.
  if (walkIn) params.set('walk_in', 'true');
  // Editing: the booking must not be counted against itself.
  if (excludeAppointmentId) {
    params.set('exclude_appointment_id', String(excludeAppointmentId));
  }
  const response = await fetch(`${API_URL}/api/slot-capacity?${params}`, {
    headers: { ...getRestaurantHeaders() },
    credentials: 'include',
  });
  if (!response.ok) {
    // Never block the dialog over this: staff may exceed the cap deliberately, so a
    // failure to warn must not become a failure to book.
    return { applies: false };
  }
  return response.json();
}

export async function getPaymentTerms(
  date: string, time: string, numPeople: number,
): Promise<PaymentTerms> {
  const params = new URLSearchParams({ date, time, num_people: String(numPeople) });
  const response = await fetch(`${API_URL}/api/payment-terms?${params}`, {
    headers: { ...getRestaurantHeaders() },
    credentials: 'include',
  });
  if (!response.ok) {
    // Never block the dialog over this: it only supplies a suggested figure.
    return { payments_available: false };
  }
  return response.json();
}

export interface Customer {
  phone: string;
  bsuid?: string | null;
  name: string;
  language: string;
  visit_count: number;
  last_visit: string;
  has_reservation_today?: boolean;
  no_show_count?: number;
}

export interface Conversation {
  id: number;
  role: string;
  content: string;
  created_at: string;
  channel?: string;  // 'whatsapp' | 'telegram' | 'voice'
}

// ========================================
// APPOINTMENTS
// ========================================

export async function getAppointments(): Promise<Appointment[]> {
  const response = await fetch(`${API_URL}/api/appointments`, {
    credentials: 'include',
    headers: getRestaurantHeaders(),
  });
  if (!response.ok) {
    throw new Error(await getResponseErrorMessage(response, 'Error obtenint reserves'));
  }
  return response.json();
}

export async function getAppointment(id: number): Promise<Appointment> {
  const response = await fetch(`${API_URL}/api/appointments/${id}`, {
    credentials: 'include',
    headers: getRestaurantHeaders(),
  });
  if (!response.ok) {
    throw new Error(await getResponseErrorMessage(response, 'Error obtenint reserva'));
  }
  return response.json();
}

export async function createAppointment(data: CreateAppointmentData): Promise<AppointmentMutationResult> {
  const response = await fetch(`${API_URL}/api/appointments`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getRestaurantHeaders(),
    },
    credentials: 'include',
    body: JSON.stringify(data),
  });

  if (!response.ok) {
    throw new Error(await getResponseErrorMessage(response, 'Error creant reserva'));
  }

  return response.json();
}

export async function updateAppointment(id: number, data: UpdateAppointmentData): Promise<AppointmentMutationResult> {
  const response = await fetch(`${API_URL}/api/appointments/${id}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      ...getRestaurantHeaders(),
    },
    credentials: 'include',
    body: JSON.stringify(data),
  });
  
  if (!response.ok) {
    throw new Error(await getResponseErrorMessage(response, 'Error actualitzant reserva'));
  }
  
  return response.json();
}

export async function deleteAppointment(id: number, refund = false): Promise<void> {
  const response = await fetch(`${API_URL}/api/appointments/${id}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...getRestaurantHeaders(),
    },
    body: JSON.stringify({ refund }),
  });

  if (!response.ok) {
    throw new Error(await getResponseErrorMessage(response, 'Error cancel·lant reserva'));
  }
}

// ========================================
// TABLES
// ========================================

export async function getTables(): Promise<Table[]> {
  const response = await fetch(`${API_URL}/api/tables`, {
    credentials: 'include',
    headers: getRestaurantHeaders(),
  });
  if (!response.ok) {
    throw new Error('Error obtenint taules');
  }
  return response.json();
}

export async function createTable(data: CreateTableData): Promise<Table> {
  const response = await fetch(`${API_URL}/api/tables`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getRestaurantHeaders(),
    },
    credentials: 'include',
    body: JSON.stringify(data),
  });
  
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Error creant taula');
  }
  
  return response.json();
}

export async function updateTable(tableId: number, data: UpdateTableData): Promise<Table> {
  const response = await fetch(`${API_URL}/api/tables/${tableId}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      ...getRestaurantHeaders(),
    },
    credentials: 'include',
    body: JSON.stringify(data),
  });
  
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Error actualitzant taula');
  }
  
  return response.json();
}

export async function updateTableStatus(tableId: number, status: string): Promise<void> {
  const response = await fetch(`${API_URL}/api/tables/${tableId}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      ...getRestaurantHeaders(),
    },
    credentials: 'include',
    body: JSON.stringify({ status }),
  });
  
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Error actualitzant status');
  }
}

export async function deleteTable(tableId: number): Promise<void> {
  const response = await fetch(`${API_URL}/api/tables/${tableId}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: getRestaurantHeaders(),
  });
  
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Error eliminant taula');
  }
}

/**
 * A refusal from the capacity generator.
 *
 * `code` matters to the caller: a refusal because bookings still hold the current tables
 * needs a different message from a plain validation error — the user has something to do
 * about the first and nothing to do about the second.
 */
/** A future booking that no longer fits, named so the restaurant can call them. */
export interface HomelessBooking {
  id: number;
  date: string;
  time: string;
  num_people: number;
  client_name: string;
  area: string;
}

export class CapacityTablesError extends Error {
  code?: string;
  count?: number;
  /** Set only for code 'would_not_fit': who could not be placed. */
  homeless?: HomelessBooking[];
  total?: number;

  constructor(message: string, code?: string, count?: number,
              homeless?: HomelessBooking[], total?: number) {
    super(message);
    this.name = 'CapacityTablesError';
    this.code = code;
    this.count = count;
    this.homeless = homeless;
    this.total = total;
  }
}

export interface CapacityTablesResult {
  success: boolean;
  created: Record<string, number>;
  removed: number;
  /** Future bookings moved onto the new seats. */
  reseated: number;
  /** True when nothing was written — the answer came from a rolled-back run. */
  dry_run: boolean;
}

/**
 * Replace every table with one-seat rows generated from a per-area capacity.
 *
 * Only valid while tables_enabled is false; the backend enforces that as well, because
 * this deletes the restaurant's whole table plan and a stale tab must not be able to
 * wipe one that is still in use.
 *
 * With `reseat` the future bookings are moved onto the new seats rather than blocking
 * the change; with `dryRun` the same work is done and rolled back, so the dashboard can
 * show what would happen. Both run the identical backend path — a preview that took a
 * different route could disagree with the apply.
 */
export async function generateCapacityTables(
  capacities: { inside?: number; terrace?: number },
  options: { reseat?: boolean; dryRun?: boolean } = {}
): Promise<CapacityTablesResult> {
  const response = await fetch(`${API_URL}/api/tables/capacity`, {
    method: 'POST',
    credentials: 'include',
    headers: { ...getRestaurantHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...capacities,
      reseat: options.reseat ?? false,
      dry_run: options.dryRun ?? false,
    }),
  });

  const body = await response.json();
  if (!response.ok) {
    throw new CapacityTablesError(body.error || 'Error generant taules', body.code,
                                  body.count, body.homeless, body.total);
  }
  return body;
}

/**
 * Download future bookings as a CSV file.
 *
 * Fetched rather than linked because the API is a different origin from the dashboard in
 * development, and a plain <a href> would not carry the session cookie.
 */
export async function exportFutureAppointments(): Promise<void> {
  const response = await fetch(`${API_URL}/api/appointments/export`, {
    credentials: 'include',
    headers: getRestaurantHeaders(),
  });

  if (!response.ok) {
    let message = 'Error exportant reserves';
    try {
      message = (await response.json()).error || message;
    } catch {
      // A 403 from the decorator has a JSON body; other failures may not.
    }
    throw new Error(message);
  }

  const disposition = response.headers.get('Content-Disposition') || '';
  const named = /filename="?([^"]+)"?/.exec(disposition);
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = named ? named[1] : 'reserves-futures.csv';
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

// ========================================
// CUSTOMERS
// ========================================

export async function getCustomers(): Promise<Customer[]> {
  const response = await fetch(`${API_URL}/api/customers`, {
    credentials: 'include',
    headers: getRestaurantHeaders(),
  });
  if (!response.ok) {
    throw new Error('Error obtenint clients');
  }
  return response.json();
}

export async function getConversations(phone: string): Promise<Conversation[]> {
  const response = await fetch(`${API_URL}/api/conversations/${encodeURIComponent(phone)}`, {
    credentials: 'include',
    headers: getRestaurantHeaders(),
  });
  if (!response.ok) {
    throw new Error('Error obtenint converses');
  }
  return response.json();
}

// ========================================
// OPENING HOURS
// ========================================

export interface OpeningHours {
  date: string;
  status: 'closed' | 'lunch_only' | 'dinner_only' | 'full_day';
  /** true when this date was edited on its own, false when it simply follows its
      weekday. The backend has always sent it for every day in a range; nothing read it,
      so an overridden day looked identical to an inherited one. */
  is_custom?: boolean;
  /** The bookable sitting times for this date, per service, when the restaurant is in
      fixed mode — {} otherwise, where the window itself is the answer. Resolved by the
      backend through the same cascade the booking path enforces, so the calendar cannot
      drift from what a booking will actually accept. */
  slot_times?: { lunch?: string[]; dinner?: string[] };
  /** Which mode produced slot_times. An empty map means "the window is the answer" in
      interval mode and "the sittings could not be resolved" in fixed mode — opposite
      meanings the map alone cannot express, and showing the window for the second
      advertises hours the booking path will refuse. 'unknown' when even the mode could
      not be read, where the caller keeps the pre-existing behaviour. */
  slot_mode?: 'fixed' | 'interval' | 'unknown';
  lunch_start?: string | null;
  lunch_end?: string | null;
  dinner_start?: string | null;
  dinner_end?: string | null;
  notes?: string | null;
  /** null = this date inherits its weekday. The backend returns these; without them
      declared here the date dialog cannot show what it is currently overriding. */
  slot_config?: SlotConfig | null;
  payment_config?: PaymentConfig | null;
}

export interface SetOpeningHoursData {
  date: string;
  status: 'closed' | 'lunch_only' | 'dinner_only' | 'full_day';
  lunch_start?: string;
  lunch_end?: string;
  dinner_start?: string;
  dinner_end?: string;
  notes?: string;
  /** Send null to clear the override and inherit the weekday again. */
  slot_config?: SlotConfig | null;
  payment_config?: PaymentConfig | null;
}

export async function getOpeningHours(date: string): Promise<OpeningHours> {
  const response = await fetch(`${API_URL}/api/opening-hours?date=${date}`, {
    credentials: 'include',
    headers: getRestaurantHeaders(),
  });
  if (!response.ok) {
    throw new Error('Error obtenint horaris');
  }
  return response.json();
}

export async function getOpeningHoursRange(fromDate: string, toDate: string): Promise<OpeningHours[]> {
  const response = await fetch(`${API_URL}/api/opening-hours?from=${fromDate}&to=${toDate}`, {
    credentials: 'include',
    headers: getRestaurantHeaders(),
  });
  if (!response.ok) {
    throw new Error('Error obtenint horaris');
  }
  return response.json();
}

export async function setOpeningHours(data: SetOpeningHoursData): Promise<OpeningHours> {
  const response = await fetch(`${API_URL}/api/opening-hours`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getRestaurantHeaders(),
    },
    credentials: 'include',
    body: JSON.stringify(data),
  });
  
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Error guardant horaris');
  }
  
  return response.json();
}

export async function updateOpeningHours(date: string, data: Partial<SetOpeningHoursData>): Promise<OpeningHours> {
  const response = await fetch(`${API_URL}/api/opening-hours/${date}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      ...getRestaurantHeaders(),
    },
    credentials: 'include',
    body: JSON.stringify(data),
  });
  
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Error actualitzant horaris');
  }
  
  return response.json();
}

// ========================================
// WEEKLY DEFAULTS
// ========================================

/**
 * Per-day overrides. NULL means INHERIT — a level that has not been customised follows
 * the one above automatically, which is why clearing a value is how you reset it.
 *
 * slot_config keys ARE the slots that exist for that service; a null cap means the slot
 * exists with no people limit. Defining a service takes ownership of its whole list, so
 * slots added globally afterwards do not appear there — the reset control is the way back.
 */
export interface SlotConfig {
  lunch?: Record<string, number | null>;
  dinner?: Record<string, number | null>;
}

export interface ServicePaymentConfig {
  required?: boolean;
  /** Per person. Omit to inherit the amount from the level above. */
  amount?: number;
  min_people?: number;
}

export interface PaymentConfig {
  lunch?: ServicePaymentConfig;
  dinner?: ServicePaymentConfig;
}

export interface WeeklyDefault {
  day_of_week: number;
  day_name: string;
  status: 'closed' | 'lunch_only' | 'dinner_only' | 'full_day';
  lunch_start?: string | null;
  lunch_end?: string | null;
  dinner_start?: string | null;
  dinner_end?: string | null;
  /** null = inherits the global config. Distinct from {} , which would be an override. */
  slot_config?: SlotConfig | null;
  payment_config?: PaymentConfig | null;
  /** The weekday's bookable sittings, resolved server-side through the same cascade
      minus the date level. Empty in interval mode, where the window is the answer. */
  slot_times?: { lunch?: string[]; dinner?: string[] };
  /** Which mode produced them. An empty list means opposite things in each, and showing
      the window for the fixed one advertises hours a booking is refused at. */
  slot_mode?: 'fixed' | 'interval' | 'unknown';
}

export interface UpdateWeeklyDefaultData {
  status: 'closed' | 'lunch_only' | 'dinner_only' | 'full_day';
  lunch_start?: string;
  lunch_end?: string;
  dinner_start?: string;
  dinner_end?: string;
  /** Send null to clear the override and inherit global again. */
  slot_config?: SlotConfig | null;
  payment_config?: PaymentConfig | null;
}

export async function getWeeklyDefaults(): Promise<WeeklyDefault[]> {
  const response = await fetch(`${API_URL}/api/weekly-defaults`, {
    credentials: 'include',
    headers: getRestaurantHeaders(),
  });
  if (!response.ok) {
    throw new Error('Error obtenint configuració setmanal');
  }
  return response.json();
}

/**
 * What PUT /api/weekly-defaults/:day returns (utils/weekly_defaults.py:305).
 *
 * Not a WeeklyDefault — it is a report on the write. `days_updated` counts the
 * future non-custom dates the new hours propagated to, `days_custom` the ones
 * deliberately left alone. The declared type said WeeklyDefault, so reading
 * days_updated (which the dialog shows in its confirmation) was a type error,
 * and the fields that do come back were undocumented.
 */
export interface WeeklyDefaultUpdateResult {
  success: boolean;
  days_updated: number;
  days_custom: number;
  message: string;
}

export async function updateWeeklyDefault(dayOfWeek: number, data: UpdateWeeklyDefaultData): Promise<WeeklyDefaultUpdateResult> {
  const response = await fetch(`${API_URL}/api/weekly-defaults/${dayOfWeek}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      ...getRestaurantHeaders(),
    },
    credentials: 'include',
    body: JSON.stringify(data),
  });
  
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Error actualitzant configuració setmanal');
  }
  
  return response.json();
}

// ==========================================
// CLIENT CONFIGURATION
// ==========================================

export interface ClientConfig {
  key: string;
  value: string;
  value_type: string;
  category: string;
  description: string;
  updated_at: string;
}

export async function getClientConfigs(): Promise<ClientConfig[]> {
  const response = await fetch(`${API_URL}/api/config`, {
    credentials: 'include',
    headers: getRestaurantHeaders(),
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Error obtenint configuració');
  }

  return response.json();
}

export async function updateClientConfig(key: string, value: string): Promise<ClientConfig> {
  const response = await fetch(`${API_URL}/api/config/${key}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      ...getRestaurantHeaders(),
    },
    credentials: 'include',
    body: JSON.stringify({ value }),
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Error actualitzant configuració');
  }

  return response.json();
}

// ==========================================
// STATS
// ==========================================

export interface GlobalStats {
  total_reservations: number;
  total_customers: number;
  reservations_today: number;
  reservations_this_week: number;
  avg_party_size: number;
  no_show_rate: number;
}

export async function getGlobalStats(): Promise<GlobalStats> {
  const response = await fetch(`${API_URL}/api/stats/global`, {
    credentials: 'include',
    headers: getRestaurantHeaders(),
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Error obtenint estadístiques');
  }

  return response.json();
}

// ==========================================
// CUSTOMER MANAGEMENT
// ==========================================

export interface UpdateCustomerData {
  name?: string;
  language?: string;
}

export async function updateCustomer(phone: string, data: UpdateCustomerData): Promise<Customer> {
  const response = await fetch(`${API_URL}/api/customers/${encodeURIComponent(phone)}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      ...getRestaurantHeaders(),
    },
    credentials: 'include',
    body: JSON.stringify(data),
  });

  if (!response.ok) {
    const error = await response.json();
    const err = new Error(error.error || 'Error actualitzant client') as Error & { status?: number };
    err.status = response.status;
    throw err;
  }

  return response.json();
}

export async function deleteCustomer(phone: string): Promise<void> {
  const response = await fetch(`${API_URL}/api/customers/${encodeURIComponent(phone)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: getRestaurantHeaders(),
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Error eliminant client');
  }
}

// ==========================================
// APPOINTMENT ACTIONS
// ==========================================

export async function markAppointmentSeated(appointmentId: number): Promise<{ message: string; appointment_id: number; delay_minutes: number }> {
  const response = await fetch(`${API_URL}/api/appointments/${appointmentId}/seated`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getRestaurantHeaders(),
    },
    credentials: 'include',
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Error marcant reserva com assegut');
  }

  return response.json();
}

export async function markAppointmentLeft(appointmentId: number): Promise<{ message: string; appointment_id: number; duration_minutes: number }> {
  const response = await fetch(`${API_URL}/api/appointments/${appointmentId}/left`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getRestaurantHeaders(),
    },
    credentials: 'include',
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Error marcant reserva com sortit');
  }

  return response.json();
}

export async function markAppointmentNoShow(appointmentId: number): Promise<{ message: string; appointment_id: number }> {
  const response = await fetch(`${API_URL}/api/appointments/${appointmentId}/no-show`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getRestaurantHeaders(),
    },
    credentials: 'include',
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Error marcant reserva com no-show');
  }

  return response.json();
}

// ==========================================
// MESSAGING
// ==========================================

export interface SendMessageData {
  phone: string;
  message: string;
}

export async function sendMessage(data: SendMessageData): Promise<{ message: string }> {
  const response = await fetch(`${API_URL}/api/send-message`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getRestaurantHeaders(),
    },
    credentials: 'include',
    body: JSON.stringify(data),
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Error enviant missatge');
  }

  return response.json();
}

// ==========================================
// BROADCAST
// ==========================================

export interface BroadcastData {
  message: string;
  filter?: {
    language?: string;
    min_visits?: number;
    has_reservation_today?: boolean;
  };
}

export async function previewBroadcast(data: BroadcastData): Promise<{ recipients: Customer[]; count: number }> {
  const response = await fetch(`${API_URL}/api/broadcast/preview`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getRestaurantHeaders(),
    },
    credentials: 'include',
    body: JSON.stringify(data),
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Error obtenint preview de broadcast');
  }

  return response.json();
}

export async function sendBroadcast(data: BroadcastData): Promise<{ sent: number; failed: number }> {
  const response = await fetch(`${API_URL}/api/broadcast`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getRestaurantHeaders(),
    },
    credentials: 'include',
    body: JSON.stringify(data),
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Error enviant broadcast');
  }

  return response.json();
}

// ==========================================
// MEDIA
// ==========================================

export interface Media {
  id: number;
  type: 'menu' | 'image' | 'document';
  filename: string;
  cloudinary_url: string;
  cloudinary_public_id: string;
  description?: string;
  active: boolean;
  created_at: string;
}

export async function getMedia(): Promise<Media[]> {
  const response = await fetch(`${API_URL}/api/media`, {
    credentials: 'include',
    headers: getRestaurantHeaders(),
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Error obtenint media');
  }

  return response.json();
}

export async function uploadMedia(formData: FormData): Promise<Media> {
  // For FormData, we need to add the header differently
  const restaurantId = localStorage.getItem('selectedRestaurantId');
  const headers: HeadersInit = {};
  if (restaurantId) {
    headers['X-Restaurant-ID'] = restaurantId;
  }

  const response = await fetch(`${API_URL}/api/media`, {
    method: 'POST',
    credentials: 'include',
    headers,
    body: formData,
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Error pujant media');
  }

  return response.json();
}

export async function deleteMedia(mediaId: number): Promise<void> {
  const response = await fetch(`${API_URL}/api/media/${mediaId}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: getRestaurantHeaders(),
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Error eliminant media');
  }
}

// ==========================================
// PAYMENTS
// ==========================================

export interface PaymentRecord {
  id: number;
  appointment_id: number;
  amount: number;
  currency: string;
  status: 'pending' | 'completed' | 'refunded' | 'failed' | 'expired';
  refund_id: string | null;
  refund_eligible: boolean;
  created_at: string;
  updated_at: string;
  appointment: {
    date: string;
    start_time: string;
    num_people: number;
    status: string;
    phone: string;
    customer_name: string | null;
  };
}

export interface PaymentsResponse {
  payments: PaymentRecord[];
  total: number;
  page: number;
  per_page: number;
  pages: number;
}

export async function getPayments(page = 1, status?: string, search?: string): Promise<PaymentsResponse> {
  const params = new URLSearchParams({ page: String(page), per_page: '25' });
  if (status) params.set('status', status);
  if (search) params.set('search', search);
  const response = await fetch(`${API_URL}/api/payments?${params}`, {
    credentials: 'include',
    headers: getRestaurantHeaders(),
  });
  if (!response.ok) {
    throw new Error(await getResponseErrorMessage(response, 'Error loading payments'));
  }
  return response.json();
}

export async function markAppointmentPaid(appointmentId: number): Promise<{ message: string; appointment_id: number }> {
  const response = await fetch(`${API_URL}/api/appointments/${appointmentId}/mark-paid`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...getRestaurantHeaders(),
    },
  });
  if (!response.ok) {
    throw new Error(await getResponseErrorMessage(response, 'Error marking as paid'));
  }
  return response.json();
}

export async function refundAppointmentPayment(appointmentId: number): Promise<{ refund_id: string }> {
  const response = await fetch(`${API_URL}/api/appointments/${appointmentId}/refund`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...getRestaurantHeaders(),
    },
  });
  if (!response.ok) {
    throw new Error(await getResponseErrorMessage(response, 'Error issuing refund'));
  }
  return response.json();
}

export async function getAppointmentPayment(appointmentId: number): Promise<PaymentRecord | null> {
  const response = await fetch(`${API_URL}/api/appointments/${appointmentId}/payment`, {
    credentials: 'include',
    headers: getRestaurantHeaders(),
  });
  if (response.status === 404) return null;
  if (!response.ok) {
    throw new Error(await getResponseErrorMessage(response, 'Error loading payment'));
  }
  return response.json();
}

// ==========================================
// STRIPE CONNECT
// ==========================================

export async function createStripeConnectAccount(data: { restaurant_name: string; email: string }): Promise<{ onboarding_url: string }> {
  const response = await fetch(`${API_URL}/api/stripe/connect`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...getRestaurantHeaders(),
    },
    body: JSON.stringify(data),
  });
  if (!response.ok) {
    throw new Error(await getResponseErrorMessage(response, 'Error creating Stripe account'));
  }
  return response.json();
}

export async function getStripeConnectStatus(): Promise<{ connected: boolean; details_submitted: boolean; account_id: string | null }> {
  const response = await fetch(`${API_URL}/api/stripe/connect/status`, {
    credentials: 'include',
    headers: getRestaurantHeaders(),
  });
  if (!response.ok) {
    throw new Error(await getResponseErrorMessage(response, 'Error checking Stripe status'));
  }
  return response.json();
}

export async function toggleMediaActive(mediaId: number, active: boolean): Promise<Media> {
  const response = await fetch(`${API_URL}/api/media/${mediaId}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      ...getRestaurantHeaders(),
    },
    credentials: 'include',
    body: JSON.stringify({ active }),
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Error actualitzant media');
  }

  return response.json();
}

export interface VoiceCallCost {
  call_sid: string;
  started_at: string;
  status: string;
  complete: boolean;
  reconciled: boolean;
  known_subtotals: Record<string, string>;
  entries: { id: string; provider: string; kind: string; quantity: unknown; amount: string | null; currency: string; status: string }[];
}

export async function getVoiceCallCosts(): Promise<VoiceCallCost[]> {
  const response = await fetch(`${API_URL}/api/voice/calls/costs`, {
    credentials: 'include', headers: getRestaurantHeaders(),
  });
  if (!response.ok) throw new Error(await getResponseErrorMessage(response, 'Could not load call costs'));
  return response.json();
}

export async function reconcileVoiceCallCost(callSid: string): Promise<VoiceCallCost> {
  const response = await fetch(`${API_URL}/api/voice/calls/${encodeURIComponent(callSid)}/cost/reconcile`, {
    method: 'POST', credentials: 'include', headers: getRestaurantHeaders(),
  });
  if (!response.ok) throw new Error(await getResponseErrorMessage(response, 'Could not reconcile call costs'));
  return response.json();
}
