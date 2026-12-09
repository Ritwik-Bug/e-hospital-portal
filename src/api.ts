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
  fileName?: string | null;
  mimeType?: string | null;
};

export type Appointment = {
  id: number;
  department: string;
  appointmentDate: string;
  status: string;
};

export type PatientPrescription = {
  id: number;
  doctorName: string;
  medication: string;
  dosage: string;
  instructions: string | null;
  status: string;
  createdAt: string;
};

export type PatientVisitNote = {
  id: number;
  doctorName: string;
  diagnosis: string;
  note: string;
  followUpDate: string | null;
  createdAt: string;
};

export type PatientNotification = {
  id: number;
  subject: string;
  message: string;
  status: string;
  createdAt: string;
};

export type PatientDashboardData = {
  profile: {
    id: number;
    fullName: string;
    email: string;
    role: string;
    emailVerified: number;
    createdAt: string;
  };
  appointments: Appointment[];
  prescriptions: PatientPrescription[];
  visitNotes: PatientVisitNote[];
  records: MedicalRecord[];
  notifications: PatientNotification[];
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

export type AnalyticsData = {
  appointmentsByStatus: Array<{ status: string; count: number }>;
  appointmentsByDepartment: Array<{ department: string; count: number }>;
  recentAppointments: Array<{ date: string; count: number }>;
  patientRegistrations: Array<{ date: string; count: number }>;
  queue: { total: number; averageWait: number | null; completed: number };
  clinical: { prescriptions: number; visitNotes: number; records: number };
};

export type DoctorSchedule = {
  id: number;
  doctorName: string;
  department: string;
  scheduleDate: string;
  startTime: string;
  endTime: string;
  status: string;
};

export type VisitNote = {
  id: number;
  patientName: string;
  patientEmail: string;
  doctorName: string;
  appointmentId: number | null;
  diagnosis: string;
  note: string;
  followUpDate: string | null;
  createdAt: string;
};

export type Prescription = {
  id: number;
  patientName: string;
  patientEmail: string;
  doctorName: string;
  medication: string;
  dosage: string;
  instructions: string | null;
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

export async function apiUpload<T>(
  path: string,
  formData: FormData,
  token: string,
): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: formData,
  });
  const body = await response.json().catch(() => ({ error: "The server returned an invalid response." }));

  if (!response.ok) {
    const error = new Error(body.error || "Upload failed.") as ApiError;
    error.status = response.status;
    throw error;
  }

  return body as T;
}
