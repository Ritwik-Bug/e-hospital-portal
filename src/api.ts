export type Patient = {
  id: number;
  fullName: string;
  email: string;
  role: string;
};

export type QueueEntry = {
  id: number;
  token: string;
  patientName: string;
  department: string;
  waitMinutes: number;
  status: string;
  isCurrentUser?: number;
};

export type MedicalRecord = {
  id: number;
  title: string;
  recordType: string;
  recordDate: string;
  doctor: string;
  summary: string | null;
};

export type Appointment = {
  id: number;
  department: string;
  appointmentDate: string;
  status: string;
};

export type QueueResponse = {
  currentToken: string;
  entries: QueueEntry[];
  updatedAt: string;
};

export type AdminOverview = {
  patients: number;
  appointments: number;
  activeQueue: number;
  records: number;
  recentAudit: Array<{
    id: number;
    action: string;
    entityType: string | null;
    entityId: number | null;
    details: string | null;
    createdAt: string;
  }>;
};

export type AdminAppointment = {
  id: number;
  patientName: string;
  patientEmail: string;
  department: string;
  appointmentDate: string;
  status: string;
  createdAt: string;
};

export type AdminQueueEntry = {
  id: number;
  token: string;
  patientName: string;
  department: string;
  waitMinutes: number;
  status: string;
};

export type Notification = {
  id: number;
  channel: string;
  subject: string;
  message: string;
  status: string;
  createdAt: string;
};

export type ApiError = Error & { status?: number };

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
  token = "",
): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set("Content-Type", "application/json");
  if (token) headers.set("Authorization", `Bearer ${token}`);

  const response = await fetch(`/api${path}`, { ...options, headers });
  const body = await response.json().catch(() => ({ error: "The server returned an invalid response." }));

  if (!response.ok) {
    const error = new Error(body.error || "Request failed.") as ApiError;
    error.status = response.status;
    throw error;
  }

  return body as T;
}
